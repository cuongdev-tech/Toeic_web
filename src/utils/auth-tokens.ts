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

export function signAccessToken(userId: string, role: string): string {
  return jwt.sign({ id: userId, role, tokenType: 'access' }, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: '1h',
  });
}

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

/** Cấp refresh token mới: JWT chứa jti + hàng DB để revoke/xoay vòng được. */
export async function issueRefreshToken(userId: string, ip?: string, userAgent?: string): Promise<string> {
  const jti = crypto.randomUUID();
  const raw = jwt.sign({ id: userId, tokenType: 'refresh', jti }, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: '7d',
  });
  await prisma.refreshToken.create({
    data: {
      jti,
      userId,
      tokenHash: hashToken(raw),
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      ip: ip?.slice(0, 45),
      userAgent: userAgent?.slice(0, 255),
    },
  });
  return raw;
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
 */
export async function rotateRefreshToken(
  raw: string,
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
  const stored = await prisma.refreshToken.findUnique({ where: { jti: decoded.jti } });
  if (
    !stored ||
    stored.revokedAt ||
    stored.expiresAt <= new Date() ||
    stored.tokenHash !== hashToken(raw) ||
    stored.userId !== decoded.id
  ) {
    throw Object.assign(new Error('Refresh token đã hết hạn.'), { statusCode: 401 });
  }
  const user = await prisma.user.findUnique({ where: { id: stored.userId }, select: { id: true, role: true, isActive: true } });
  if (!user || !user.isActive) {
    throw Object.assign(new Error('Tài khoản không hoạt động.'), { statusCode: 403 });
  }
  await prisma.refreshToken.update({ where: { jti: decoded.jti }, data: { revokedAt: new Date() } });
  const refreshToken = await issueRefreshToken(user.id);
  return { accessToken: signAccessToken(user.id, user.role), refreshToken, userId: user.id, role: user.role };
}

/** So mật khẩu, luôn tốn thời gian tương đương dù email có tồn tại hay không. */
export async function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  if (!hash) {
    await bcrypt.compare(password, await getDummyHash()).catch(() => false);
    return false;
  }
  return bcrypt.compare(password, hash);
}
