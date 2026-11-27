import { randomUUID } from 'node:crypto';
import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { Prisma } from '../generated/prisma/client';
import { prisma } from '../config/prisma';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import {
  EMAIL_MAX_LENGTH,
  FULLNAME_MAX_LENGTH,
  hashToken,
  isValidEmail,
  issueRefreshToken,
  normalizeEmail,
  rotateRefreshToken,
  signAccessToken,
  validatePassword,
  verifyPassword,
} from '../utils/auth-tokens';
import { clearRateLimit } from '../middlewares/rate-limit.middleware';
import { parseExamDate } from '../utils/exam-plan';
import { findTotpStep, unsealTotp } from '../utils/totp';

function publicUser(user: { id: string; email: string; fullName: string; role: string; targetScore: number; mustChangePassword: boolean }) {
  return { id: user.id, email: user.email, fullName: user.fullName, role: user.role, targetScore: user.targetScore, mustChangePassword: user.mustChangePassword };
}

const PROFILE_SELECT = { id: true, email: true, fullName: true, role: true, contentRole: true, targetScore: true, examDate: true, leaderboardVisible: true, mustChangePassword: true, createdAt: true } as const;

export const getProfile = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) { res.status(401).json({ success: false, message: 'Unauthorized' }); return; }
    const user = await prisma.user.findUnique({ where: { id: userId }, select: PROFILE_SELECT });
    if (!user) { res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' }); return; }
    res.json({ success: true, data: { user } });
  } catch {
    res.status(500).json({ success: false, message: 'Không thể tải hồ sơ lúc này.' });
  }
};

export const updateProfile = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) { res.status(401).json({ success: false, message: 'Unauthorized' }); return; }
    const data: { fullName?: string; targetScore?: number; examDate?: Date | null; leaderboardVisible?: boolean } = {};
    if (req.body.fullName !== undefined) {
      const fullName = typeof req.body.fullName === 'string' ? req.body.fullName.trim() : '';
      if (fullName.length < 2 || fullName.length > FULLNAME_MAX_LENGTH) { res.status(400).json({ success: false, message: 'Họ tên không hợp lệ.' }); return; }
      data.fullName = fullName;
    }
    if (req.body.targetScore !== undefined) {
      const targetScore = Number(req.body.targetScore);
      if (!Number.isInteger(targetScore) || targetScore < 10 || targetScore > 990) {
        res.status(400).json({ success: false, message: 'Mục tiêu phải là số nguyên từ 10 đến 990.' }); return;
      }
      data.targetScore = targetScore;
    }
    if (req.body.examDate !== undefined) {
      const parsed = parseExamDate(req.body.examDate);
      if (!parsed.ok) {
        res.status(400).json({ success: false, message: parsed.message }); return;
      }
      data.examDate = parsed.date;
    }
    if (req.body.leaderboardVisible !== undefined) {
      if (typeof req.body.leaderboardVisible !== 'boolean') {
        res.status(400).json({ success: false, message: 'Thiết lập bảng xếp hạng không hợp lệ.' });
        return;
      }
      data.leaderboardVisible = req.body.leaderboardVisible;
    }
    if (!Object.keys(data).length) { res.status(400).json({ success: false, message: 'Không có gì để cập nhật.' }); return; }
    const user = await prisma.$transaction(async (tx) => {
      if (data.targetScore !== undefined || data.examDate !== undefined) {
        await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
      }
      const previous = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { targetScore: true, examDate: true } });
      const updated = await tx.user.update({ where: { id: userId }, data, select: PROFILE_SELECT });
      if (previous.targetScore !== updated.targetScore || previous.examDate?.getTime() !== updated.examDate?.getTime()) {
        await tx.studyRecord.create({ data: {
          userId, kind: 'GOAL', key: randomUUID(),
          value: { targetScore: updated.targetScore, examDate: updated.examDate?.toISOString() ?? null },
        } });
      }
      return updated;
    });
    res.json({ success: true, message: 'Cập nhật hồ sơ thành công.', data: { user } });
  } catch (error: any) {
    if (error?.code === 'P2025') {
      res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
      return;
    }
    res.status(500).json({ success: false, message: 'Không thể cập nhật hồ sơ lúc này.' });
  }
};

export const exportProfileData = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!.id;
  try {
    const [profile, vocabulary, attempts, practiceSessions, mistakeReviews, studyRecords, contentReports] = await prisma.$transaction([
      prisma.user.findUniqueOrThrow({ where: { id: userId }, select: PROFILE_SELECT }),
      prisma.vocabulary.findMany({ where: { userId } }),
      prisma.testAttempt.findMany({
        where: { userId }, omit: { examSnapshot: true }, include: { answers: true, test: { select: { title: true } } },
      }),
      prisma.practiceSession.findMany({ where: { userId } }),
      prisma.mistakeReview.findMany({ where: { userId } }),
      prisma.studyRecord.findMany({ where: { userId } }),
      prisma.contentReport.findMany({ where: { userId } }),
    ]);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: { profile, vocabulary, attempts, practiceSessions, mistakeReviews, studyRecords, contentReports } });
  } catch (error) {
    console.error('[Profile export]', error);
    res.status(500).json({ success: false, message: 'Không thể xuất dữ liệu lúc này.' });
  }
};

export const requestProfileDeletion = async (req: Request, res: Response): Promise<void> => {
  if (req.body?.confirm !== true) {
    res.status(400).json({ success: false, message: 'Cần xác nhận yêu cầu xóa dữ liệu.' });
    return;
  }
  const userId = req.user!.id;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
      const recent = await tx.auditLog.findFirst({
        where: {
          actorId: userId, action: 'PROFILE_DELETION_REQUESTED',
          createdAt: { gte: new Date(Date.now() - 7 * 86400_000) },
        },
        select: { id: true },
      });
      if (!recent) {
        await tx.auditLog.create({
          data: { actorId: userId, action: 'PROFILE_DELETION_REQUESTED', entity: 'User', entityId: userId },
        });
      }
    });
    res.status(202).json({ success: true, message: 'Đã ghi nhận yêu cầu để quản trị viên xử lý.' });
  } catch (error) {
    console.error('[Deletion request]', error);
    res.status(500).json({ success: false, message: 'Chưa gửi được yêu cầu xóa dữ liệu.' });
  }
};

export const changePassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    const { currentPassword, newPassword } = req.body;
    if (!userId) { res.status(401).json({ success: false, message: 'Unauthorized' }); return; }
    const policyError = validatePassword(newPassword);
    if (policyError) { res.status(400).json({ success: false, message: policyError === 'Mật khẩu không hợp lệ.' ? 'Mật khẩu mới phải có ít nhất 8 ký tự.' : policyError }); return; }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || typeof currentPassword !== 'string' || !(await bcrypt.compare(currentPassword, user.password))) {
      res.status(400).json({ success: false, message: 'Mật khẩu hiện tại không đúng.' });
      return;
    }
    if (await bcrypt.compare(newPassword, user.password)) {
      res.status(400).json({ success: false, message: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
      return;
    }
    const hashed = await bcrypt.hash(newPassword, 10);
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { password: hashed, mustChangePassword: false } }),
      prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null, ...(req.user?.jti ? { jti: { not: req.user.jti } } : {}) },
        data: { revokedAt: new Date() },
      }),
    ]);
    await clearRateLimit(req);
    res.json({ success: true, message: 'Đổi mật khẩu thành công. Các thiết bị khác đã bị đăng xuất.' });
  } catch {
    res.status(500).json({ success: false, message: 'Không thể đổi mật khẩu lúc này.' });
  }
};

// [POST] /api/auth/register
export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    const email = normalizeEmail(req.body.email);
    const { password } = req.body;
    const fullName = typeof req.body.fullName === 'string' ? req.body.fullName.trim() : '';

    if (!isValidEmail(email)) {
      res.status(400).json({ success: false, message: 'Email không hợp lệ.' });
      return;
    }
    if (email.length > EMAIL_MAX_LENGTH) {
      res.status(400).json({ success: false, message: 'Email quá dài.' });
      return;
    }
    const policyError = validatePassword(password);
    if (policyError) {
      res.status(400).json({ success: false, message: policyError === 'Mật khẩu không hợp lệ.' ? 'Mật khẩu phải có ít nhất 8 ký tự.' : policyError });
      return;
    }
    if (fullName.length < 2 || fullName.length > FULLNAME_MAX_LENGTH) {
      res.status(400).json({ success: false, message: 'Họ tên không hợp lệ.' });
      return;
    }

    // 1. Kiểm tra email đã tồn tại chưa (vẫn bắt P2002 bên dưới để chống race 2 request song song)
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      res.status(409).json({ success: false, message: 'Email này đã được sử dụng!' });
      return;
    }

    // 2. Mã hóa mật khẩu
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // 3. Lưu vào Database
    const newUser = await prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        fullName,
      },
    });

    const { raw: refreshToken, jti } = await issueRefreshToken(newUser.id, req.ip, req.headers['user-agent']);
    const token = signAccessToken(newUser.id, newUser.role, jti);
    await clearRateLimit(req);

    const user = publicUser({ ...newUser, mustChangePassword: false });
    res.status(201).json({
      success: true,
      message: 'Đăng ký thành công!',
      token,
      refreshToken,
      user,
      data: { token, refreshToken, user },
    });
  } catch (error: any) {
    // Race 2 request cùng email: request thua dính P2002 -> 409 thay vì 500
    if (error?.code === 'P2002') {
      res.status(409).json({ success: false, message: 'Email này đã được sử dụng!' });
      return;
    }
    console.error(error);
    res.status(500).json({ success: false, message: 'Lỗi server khi đăng ký!' });
  }
};

// [POST] /api/auth/login
export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const email = normalizeEmail(req.body.email);
    const { password } = req.body;

    if (!email || typeof password !== 'string') {
      res.status(400).json({ success: false, message: 'Email và mật khẩu là bắt buộc.' });
      return;
    }

    // 1. Tìm user trong DB (không tiết lộ email có tồn tại hay không)
    const user = await prisma.user.findUnique({ where: { email } });

    // 2. So sánh mật khẩu (dummy-compare khi user null để 2 nhánh tốn thời gian tương đương)
    const isMatch = await verifyPassword(password, user ? user.password : null);
    if (!user || !isMatch) {
      res.status(401).json({ success: false, message: 'Email hoặc mật khẩu không đúng.' });
      return;
    }

    // 3. Tài khoản bị khóa thì chặn ngay tại login (đừng để login ok rồi API sau mới 403)
    if (!user.isActive) {
      res.status(403).json({ success: false, message: 'Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.' });
      return;
    }

    // 4. Tạo vé thông hành (JWT Token)
    if (user.totpSecret) {
      const step = findTotpStep(unsealTotp(user.totpSecret), req.body.otp);
      const accepted = step !== null && (await prisma.user.updateMany({
        where: { id: user.id, totpSecret: user.totpSecret, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
        data: { totpLastStep: step },
      })).count === 1;
      if (!accepted) {
        res.status(403).json({
          success: false, code: 'OTP_REQUIRED',
          message: req.body.otp ? 'Mã xác thực sai, đã dùng hoặc hết hạn.' : 'Nhập mã từ ứng dụng xác thực.',
        });
        return;
      }
    }
    const { raw: refreshToken, jti } = await issueRefreshToken(user.id, req.ip, req.headers['user-agent'], user);
    const token = signAccessToken(user.id, user.role, jti);
    // Giữ counter IP (chống xen kẽ login đúng để reset brute-force), chỉ xóa bucket email này.
    await clearRateLimit(req, { keepIp: true });

    const publicInfo = publicUser(user);
    res.status(200).json({
      success: true,
      message: 'Đăng nhập thành công!',
      token,
      refreshToken,
      user: publicInfo,
      data: { token, refreshToken, user: publicInfo },
    });
  } catch (error) {
    if (error instanceof Error && 'statusCode' in error && error.statusCode === 409) {
      res.status(409).json({ success: false, message: error.message });
      return;
    }
    console.error(error);
    res.status(500).json({ success: false, message: 'Lỗi server khi đăng nhập!' });
  }
};

export const refreshAccessToken = async (req: Request, res: Response): Promise<void> => {
  try {
    const { refreshToken } = req.body;
    if (typeof refreshToken !== 'string' || !refreshToken) {
      res.status(400).json({ success: false, message: 'Thiếu refresh token.' });
      return;
    }
    const rotated = await rotateRefreshToken(refreshToken, req.ip, req.headers['user-agent']);
    await clearRateLimit(req);
    res.json({ success: true, token: rotated.accessToken, refreshToken: rotated.refreshToken, data: { token: rotated.accessToken, refreshToken: rotated.refreshToken } });
  } catch (error: any) {
    const status = error?.statusCode === 403 ? 403 : 401;
    const message = typeof error?.message === 'string' && (status === 403 || error?.statusCode === 401)
      ? error.message
      : 'Refresh token đã hết hạn.';
    res.status(status).json({ success: false, message });
  }
};

/**
 * [POST] /api/auth/logout — thu hồi refresh token hiện tại trên server.
 * Chỉ revoke đúng token gửi lên (thiết bị khác vẫn ở lại). Luôn trả ok để client dọn phiên.
 */
export const logout = async (req: Request, res: Response): Promise<void> => {
  try {
    const { refreshToken } = req.body;
    if (typeof refreshToken === 'string' && refreshToken) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(refreshToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  } catch (error) {
    console.error(error);
  }
  res.json({ success: true, message: 'Đăng xuất thành công.' });
};

export const requestPasswordReset = async (req: Request, res: Response): Promise<void> => {
  const email = normalizeEmail(req.body.email);
  const genericMessage = 'Nếu email tồn tại, hướng dẫn đặt lại mật khẩu đã được gửi.';
  try {
    const user = email && isValidEmail(email) ? await prisma.user.findUnique({ where: { email } }) : null;
    if (user) {
      // Chống bomb mail / DoS token của nạn nhân: không xóa token cũ,
      // nếu trong 1 giờ qua đã tạo >= 3 token còn hiệu lực thì im lặng bỏ qua (vẫn trả generic).
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      const recentCount = await prisma.passwordResetToken.count({
        where: { userId: user.id, createdAt: { gte: oneHourAgo }, usedAt: null, expiresAt: { gt: new Date() } },
      });
      if (recentCount < 3) {
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        await prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 30 * 60 * 1000) } });
        if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD) {
          try {
            const frontendUrl = (process.env.FRONTEND_URL?.split(',')[0]?.trim() || 'http://localhost:5173').replace(/\/$/, '');
            const resetUrl = `${frontendUrl}/forgot-password?token=${rawToken}`;
            const transporter = nodemailer.createTransport({
              host: process.env.SMTP_HOST,
              port: Number(process.env.SMTP_PORT || 587),
              secure: process.env.SMTP_SECURE === 'true',
              auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
            });
            await transporter.sendMail({
              from: process.env.SMTP_FROM || process.env.SMTP_USER,
              to: email,
              subject: 'TOEIC Master - Đặt lại mật khẩu',
              text: `Mở liên kết sau để đặt lại mật khẩu: ${resetUrl}. Liên kết có hiệu lực trong 30 phút.`,
              html: `<p>Bạn vừa yêu cầu đặt lại mật khẩu TOEIC Master.</p><p><a href="${resetUrl}">Đặt lại mật khẩu</a></p><p>Liên kết có hiệu lực trong 30 phút.</p>`,
            });
          } catch (mailError) {
            // Gửi mail lỗi vẫn trả generic để không lộ email có tồn tại hay không
            console.error('[requestPasswordReset] Gửi mail thất bại:', mailError);
          }
        }
        // Không bao giờ trả resetToken raw hay console.log token (chống chiếm tài khoản ở môi trường non-prod)
      }
    }
    res.status(200).json({ success: true, message: genericMessage });
  } catch (error) {
    console.error(error);
    res.status(200).json({ success: true, message: genericMessage });
  }
};

export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  const { token, newPassword } = req.body;
  const policyError = validatePassword(newPassword);
  if (typeof token !== 'string' || !token || policyError) {
    res.status(400).json({ success: false, message: 'Token hoặc mật khẩu mới không hợp lệ.' });
    return;
  }
  try {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const reset = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!reset || reset.usedAt || reset.expiresAt <= new Date()) {
      res.status(400).json({ success: false, message: 'Token đã hết hạn hoặc không hợp lệ.' });
      return;
    }
    const hashed = await bcrypt.hash(newPassword, 10);
    const changed = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${reset.userId} FOR UPDATE`;
      const now = new Date();
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: reset.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (!consumed.count) return false;
      await tx.user.update({ where: { id: reset.userId }, data: { password: hashed, mustChangePassword: false } });
      await tx.passwordResetToken.updateMany({ where: { userId: reset.userId, usedAt: null }, data: { usedAt: now } });
      await tx.refreshToken.updateMany({ where: { userId: reset.userId, revokedAt: null }, data: { revokedAt: now } });
      return true;
    });
    if (!changed) {
      res.status(400).json({ success: false, message: 'Token đã hết hạn hoặc không hợp lệ.' });
      return;
    }
    res.json({ success: true, message: 'Đặt lại mật khẩu thành công.' });
  } catch {
    res.status(500).json({ success: false, message: 'Không thể đặt lại mật khẩu lúc này.' });
  }
};
