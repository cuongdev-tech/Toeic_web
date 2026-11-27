import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import nodemailer from 'nodemailer';
import { prisma } from '../config/prisma';
import { isAdmin, verifyToken } from '../middlewares/auth.middleware';
import { changePasswordLimit, resetPasswordLimit } from '../middlewares/rate-limit.middleware';
import { hashToken, verifyPassword } from '../utils/auth-tokens';
import { createTotpSecret, findTotpStep, sealTotp, unsealTotp } from '../utils/totp';

const router = Router();

router.post('/email/confirm', resetPasswordLimit, async (req, res) => {
  const token = req.body?.token;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ success: false, message: 'Liên kết không hợp lệ hoặc đã hết hạn.' });
  }
  const tokenHash = hashToken(token);
  const now = new Date();
  const confirmed = await prisma.$transaction(async tx => {
    const pending = await tx.emailVerification.findUnique({ where: { tokenHash } });
    if (!pending || !(await tx.emailVerification.deleteMany({ where: { tokenHash, expiresAt: { gt: now } } })).count) return false;
    await tx.user.update({ where: { id: pending.userId }, data: { emailVerifiedAt: now } });
    return true;
  });
  if (!confirmed) return res.status(400).json({ success: false, message: 'Liên kết không hợp lệ hoặc đã hết hạn.' });
  return res.json({ success: true, message: 'Email đã được xác minh.' });
});

router.use(verifyToken);

router.get('/', async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: req.user!.id }, select: { email: true, emailVerifiedAt: true, role: true, totpSecret: true },
  });
  res.json({ success: true, data: {
    email: user.email, emailVerifiedAt: user.emailVerifiedAt, admin: user.role === 'ADMIN', mfa: !!user.totpSecret,
  } });
});

router.get('/sessions', async (req, res) => {
  const sessions = await prisma.refreshToken.findMany({
    where: { userId: req.user!.id, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' }, take: 100,
    select: { id: true, jti: true, ip: true, userAgent: true, createdAt: true, expiresAt: true },
  });
  res.json({ success: true, data: sessions.map(({ jti, ...session }) => ({ ...session, current: jti === req.user!.jti })) });
});

router.delete('/sessions/:id', async (req, res) => {
  const result = await prisma.refreshToken.updateMany({
    where: { id: String(req.params.id), userId: req.user!.id, revokedAt: null }, data: { revokedAt: new Date() },
  });
  if (!result.count) return res.status(404).json({ success: false, message: 'Phiên đã thay đổi. Hãy tải lại danh sách.' });
  return res.json({ success: true });
});

router.post('/email/send', changePasswordLimit, async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { email: true, emailVerifiedAt: true } });
  if (user.emailVerifiedAt) return res.json({ success: true, message: 'Email đã được xác minh.' });
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, SMTP_FROM, FRONTEND_URL } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD) {
    return res.status(503).json({ success: false, message: 'Máy chủ chưa cấu hình dịch vụ gửi email.' });
  }
  const token = randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const userId = req.user!.id;
  const link = new URL('/verify-email', FRONTEND_URL?.split(',')[0]?.trim() || 'http://localhost:5173');
  link.hash = token;
  const now = new Date();
  const record = { tokenHash, createdAt: now, expiresAt: new Date(now.getTime() + 30 * 60_000) };
  await prisma.emailVerification.upsert({ where: { userId }, create: { userId, ...record }, update: record });
  try {
    const transport = nodemailer.createTransport({
      host: SMTP_HOST, port: Number(SMTP_PORT || 587), secure: SMTP_SECURE === 'true',
      auth: { user: SMTP_USER, pass: SMTP_PASSWORD }, connectionTimeout: 8000,
    });
    await transport.sendMail({
      from: SMTP_FROM || SMTP_USER, to: user.email, subject: 'Xác minh email TOEIC',
      text: `Mở liên kết trong vòng 30 phút để xác minh email: ${link.href}`,
    });
  } catch {
    await prisma.emailVerification.deleteMany({ where: { userId, tokenHash } });
    return res.status(503).json({ success: false, message: 'Không thể gửi email lúc này. Hãy thử lại sau.' });
  }
  return res.json({ success: true, message: 'Đã gửi liên kết xác minh qua email.' });
});

router.post('/mfa/setup', isAdmin, changePasswordLimit, async (req, res) => {
  const id = req.user!.id;
  const user = await prisma.user.findUniqueOrThrow({ where: { id }, select: { password: true } });
  if (typeof req.body?.password !== 'string' || !await verifyPassword(req.body.password, user.password)) {
    return res.status(400).json({ success: false, message: 'Mật khẩu hiện tại không đúng.' });
  }
  const secret = createTotpSecret();
  const pending = await prisma.user.updateMany({
    where: { id, role: 'ADMIN', totpSecret: null, password: user.password },
    data: { totpPendingSecret: sealTotp(secret), totpPendingUntil: new Date(Date.now() + 10 * 60_000) },
  });
  if (!pending.count) return res.status(409).json({ success: false, message: 'Trạng thái tài khoản đã thay đổi.' });
  res.set('Cache-Control', 'no-store');
  return res.json({ success: true, data: { secret } });
});

router.post('/mfa/confirm', isAdmin, changePasswordLimit, async (req, res) => {
  const { id, jti } = req.user!;
  const user = await prisma.user.findUniqueOrThrow({
    where: { id }, select: { totpPendingSecret: true, totpPendingUntil: true },
  });
  const now = new Date();
  const secret = user.totpPendingSecret;
  const step = secret && user.totpPendingUntil && user.totpPendingUntil > now
    ? findTotpStep(unsealTotp(secret), req.body?.code) : null;
  if (!secret || step === null) return res.status(400).json({ success: false, message: 'Mã xác thực hoặc yêu cầu thiết lập đã hết hiệu lực.' });
  const enabled = await prisma.$transaction(async tx => {
    const changed = await tx.user.updateMany({
      where: { id, role: 'ADMIN', totpSecret: null, totpPendingSecret: secret, totpPendingUntil: { gt: now } },
      data: { totpSecret: secret, totpPendingSecret: null, totpPendingUntil: null, totpLastStep: step },
    });
    if (changed.count) await tx.refreshToken.updateMany({
      where: { userId: id, revokedAt: null, ...(jti ? { jti: { not: jti } } : {}) }, data: { revokedAt: now },
    });
    return changed.count === 1;
  });
  if (!enabled) return res.status(409).json({ success: false, message: 'Yêu cầu thiết lập đã thay đổi.' });
  return res.json({ success: true, message: 'Đã bật xác thực hai bước.' });
});

router.post('/mfa/disable', isAdmin, changePasswordLimit, async (req, res) => {
  const { id } = req.user!;
  const user = await prisma.user.findUniqueOrThrow({ where: { id }, select: { password: true, totpSecret: true } });
  const password = req.body?.password;
  const secret = user.totpSecret;
  if (!secret || typeof password !== 'string' || !await verifyPassword(password, user.password)) {
    return res.status(400).json({ success: false, message: 'Không xác minh được thông tin tài khoản.' });
  }
  const step = findTotpStep(unsealTotp(secret), req.body?.code);
  const disabled = step !== null && (await prisma.user.updateMany({
    where: { id, password: user.password, totpSecret: secret, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
    data: { totpSecret: null, totpLastStep: null },
  })).count === 1;
  if (!disabled) return res.status(400).json({ success: false, message: 'Mã xác thực sai, đã dùng hoặc hết hạn.' });
  return res.json({ success: true, message: 'Đã tắt xác thực hai bước.' });
});

export default router;
