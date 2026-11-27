import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { prisma } from '../config/prisma';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72; // bcrypt truncate ở 72 byte + chống CPU-DoS với chuỗi khổng lồ
export const EMAIL_MAX_LENGTH = 254;
export const FULLNAME_MAX_LENGTH = 100;
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

import bcrypt from 'bcrypt';

// Hash hợp lệ được tạo 1 lần để dummy-compare khi email không tồn tại
// (chống user-enumeration qua timing: tốn thời gian tương đương cả 2 nhánh).
let dummyHash: string | null = null;
async function getDummyHash(): Promise<string> {
  if (!dummyHash) dummyHash = await bcrypt.hash('dummy-password-for-timing', 10);
  return dummyHash;
}

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('Thiếu biến môi trường JWT_SECRET.');
  }
  return secret;
}

/** Trả về message lỗi nếu mật khẩu không đạt chính sách, ngược lại null. */
export function validatePassword(password: unknown): string | null {
  if (typeof password !== 'string') return 'Mật khẩu không hợp lệ.';
  if (password.length < PASSWORD_MIN_LENGTH) return 'Mật khẩu phải có ít nhất 8 ký tự.';
  if (password.length > PASSWORD_MAX_LENGTH || Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_LENGTH) {
    return 'Mật khẩu quá dài (tối đa 72 ký tự).';
  }
  return null;
}

export function normalizeEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.toLowerCase().trim() : '';
}

export function isValidEmail(email: string): boolean {
  return email.length > 0 && email.length <= EMAIL_MAX_LENGTH && /^\S+@\S+\.\S+$/.test(email);
}

export function signAccessToken(userId: string, role: string, jti?: string): string {
  // Access ngắn 15 phút + refresh rotation: token trộm sau đổi/khóa pass chỉ sống tối đa 15 phút.
  // FE tự refresh khi 401 nên user thật không bị văng.
  // jti identifies the session. The nonce distinguishes tokens issued within the same second.
  return jwt.sign({ id: userId, role, tokenType: 'access', jti, nonce: crypto.randomUUID() }, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: '15m',
  });
}

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

/** Cấp refresh token mới: JWT chứa jti + hàng DB để revoke/xoay vòng được. */
export async function issueRefreshToken(userId: string, ip?: string, userAgent?: string, expected?: { password: string; totpSecret: string | null }) {
  const jti = crypto.randomUUID();
  const raw = jwt.sign({ id: userId, tokenType: 'refresh', jti }, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: '7d',
  });
  await prisma.$transaction(async tx => {
    if (expected) {
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
      const user = await tx.user.findUnique({
        where: { id: userId }, select: { password: true, totpSecret: true, isActive: true },
      });
      if (!user?.isActive || user.password !== expected.password || user.totpSecret !== expected.totpSecret) {
        throw Object.assign(new Error('Thông tin bảo mật vừa thay đổi. Hãy đăng nhập lại.'), { statusCode: 409 });
      }
    }
    await tx.refreshToken.create({
      data: { jti, userId, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        ip: ip?.slice(0, 45), userAgent: userAgent?.slice(0, 255) },
    });
  });
  return { raw, jti };
}

/** Vô hiệu toàn bộ refresh session của user (đổi/reset mật khẩu, khóa tài khoản). */
export async function revokeAllRefreshTokens(userId: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/**
 * Xoay vòng refresh token: refresh cũ chỉ dùng được đúng 1 lần.
 * Token bị trộm dùng lại sau khi nạn nhân đã rotate sẽ không còn hiệu lực.
 * Đổi hash nguyên tử, giữ jti ổn định để có thể quản lý phiên qua nhiều lượt refresh.
 */
export async function rotateRefreshToken(
  raw: string,
  ip?: string,
  userAgent?: string,
): Promise<{ accessToken: string; refreshToken: string; userId: string; role: string }> {
  let decoded: { id: string; tokenType?: string; jti?: string };
  try {
    decoded = jwt.verify(raw, getJwtSecret(), { algorithms: ['HS256'] }) as typeof decoded;
  } catch {
    throw Object.assign(new Error('Refresh token đã hết hạn.'), { statusCode: 401 });
  }
  if (decoded.tokenType !== 'refresh' || typeof decoded.jti !== 'string' || !decoded.jti) {
    throw Object.assign(new Error('Refresh token không hợp lệ.'), { statusCode: 401 });
  }
  const now = new Date();
  const { jti } = decoded;
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: decoded.id }, select: { id: true, role: true, isActive: true } });
    if (!user || !user.isActive) {
      throw Object.assign(new Error('Tài khoản không hoạt động.'), { statusCode: 403 });
    }
    const refreshToken = jwt.sign({
      id: user.id, tokenType: 'refresh', jti, nonce: crypto.randomUUID(),
    }, getJwtSecret(), { algorithm: 'HS256', expiresIn: '7d' });
    const rotated = await tx.refreshToken.updateMany({
      where: {
        jti,
        userId: decoded.id,
        revokedAt: null,
        expiresAt: { gt: now },
        tokenHash: hashToken(raw),
      },
      data: { tokenHash: hashToken(refreshToken), expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
        ip: ip?.slice(0, 45), userAgent: userAgent?.slice(0, 255) },
    });
    if (rotated.count === 0) {
      throw Object.assign(new Error('Refresh token đã hết hạn.'), { statusCode: 401 });
    }
    return { accessToken: signAccessToken(user.id, user.role, jti), refreshToken, userId: user.id, role: user.role };
  });
}

/** So mật khẩu, luôn tốn thời gian tương đương dù email có tồn tại hay không. */
export async function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  if (!hash) {
    await bcrypt.compare(password, await getDummyHash()).catch(() => false);
    return false;
  }
  return bcrypt.compare(password, hash);
}
