import { createHash } from 'node:crypto';
import { prisma } from '../config/prisma';
import { Request, Response, NextFunction } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 5000;
const sharedStore = process.env.RATE_LIMIT_STORE === 'postgres';
const bucketKey = (key: string) => createHash('sha256').update(key).digest('hex');

function sweepExpired(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  // Vẫn quá tải sau sweep (key rác như email random): trục xuất cũ nhất (Map giữ thứ tự
  // insert) để RAM không phình vô hạn, mỗi request không O(n) mãi.
  while (buckets.size > MAX_BUCKETS) {
    const oldest = buckets.keys().next();
    if (oldest.done) break;
    buckets.delete(oldest.value);
  }
}

// Dọn bucket hết hạn định kỳ để không đợi đến khi vượt 5000 mới sweep.
setInterval(() => {
  if (!sharedStore) {
    sweepExpired(Date.now());
    return;
  }
  void prisma.rateLimitBucket.deleteMany({ where: { resetAt: { lte: new Date() } } })
    .catch((error) => console.error('[Rate limit cleanup]', error));
}, 5 * 60 * 1000).unref();

interface LimitOptions {
  windowMs: number;
  max: number;
  /** Khóa bucket. Mặc định theo IP + path. Endpoint nhạy cảm nên key thêm theo email để xoay IP không bypass được. */
  keyOf?: (req: Request) => string;
  message?: string;
}

function clientKey(req: Request): string {
  // req.ip chịu ảnh hưởng X-Forwarded-For (trust proxy) nên có thể bị spoof;
  // các endpoint nhạy cảm (forgot/reset) dùng thêm limiter theo email phía dưới.
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function createRateLimit(options: LimitOptions) {
  const { windowMs, max, message } = options;
  const keyOf = options.keyOf ?? ((req: Request) => `${clientKey(req)}:${req.path}`);
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const now = Date.now();
    const key = keyOf(req);
    let bucket: Bucket;
    if (sharedStore) {
      try {
        const [row] = await prisma.$queryRaw<{ count: number; resetAt: Date }[]>`
          INSERT INTO "rate_limit_buckets" ("key", "count", "resetAt")
          VALUES (${bucketKey(key)}, 1, ${new Date(now + windowMs)})
          ON CONFLICT ("key") DO UPDATE SET
            "count" = CASE WHEN "rate_limit_buckets"."resetAt" <= ${new Date(now)}
              THEN 1 ELSE LEAST("rate_limit_buckets"."count" + 1, ${max + 1}) END,
            "resetAt" = CASE WHEN "rate_limit_buckets"."resetAt" <= ${new Date(now)}
              THEN EXCLUDED."resetAt" ELSE "rate_limit_buckets"."resetAt" END
          RETURNING "count", "resetAt"
        `;
        bucket = { count: row.count, resetAt: row.resetAt.getTime() };
      } catch (error) {
        console.error('[Rate limit]', error);
        res.status(503).json({ success: false, message: 'Không thể xử lý yêu cầu lúc này.' });
        return;
      }
    } else {
      if (buckets.size > MAX_BUCKETS) sweepExpired(now);
      const current = buckets.get(key);
      bucket = !current || current.resetAt <= now
        ? { count: 1, resetAt: now + windowMs }
        : { ...current, count: Math.min(current.count + 1, max + 1) };
      buckets.set(key, bucket);
    }
    if (bucket.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      res.status(429).json({ success: false, message: message || 'Quá nhiều lần thử. Vui lòng thử lại sau.' });
      return;
    }
    next();
  };
}

export async function clearRateLimit(req: Request, options?: { keepIp?: boolean }): Promise<void> {
  const keys = options?.keepIp ? [] : [`${clientKey(req)}:${req.path}`];
  const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
  if (email) keys.push(`login-email:${email}`);
  if (sharedStore) {
    await prisma.rateLimitBucket.deleteMany({ where: { key: { in: keys.map(bucketKey) } } })
      .catch((error) => console.error('[Rate limit reset]', error));
  } else {
    keys.forEach((key) => buckets.delete(key));
  }
}

const MIN15 = 15 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

// Đăng ký / đăng nhập: 10 lần / 15 phút / IP+path, reset khi thành công.
export const authRateLimit = createRateLimit({
  windowMs: MIN15,
  max: 10,
  message: 'Quá nhiều lần thử. Vui lòng thử lại sau 15 phút.',
});

// Đăng nhập theo từng email: xoay IP/NAT không bypass được brute-force 1 tài khoản.
// clearRateLimit chỉ xóa đúng bucket email vừa login thành công nên không reset chéo.
export const loginEmailLimit = createRateLimit({
  windowMs: MIN15,
  max: 10,
  keyOf: (req: Request) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
    return `login-email:${email || clientKey(req)}`;
  },
  message: 'Tài khoản này thử đăng nhập quá nhiều. Vui lòng thử lại sau 15 phút.',
});

// Quên mật khẩu: chống bomb mail nạn nhân + dò email theo từng địa chỉ.
export const forgotPasswordEmailLimit = createRateLimit({
  windowMs: HOUR,
  max: 5,
  keyOf: (req: Request) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
    return `forgot-email:${email || clientKey(req)}`;
  },
  message: 'Bạn đã yêu cầu quá nhiều lần. Vui lòng thử lại sau 1 giờ.',
});

// Reset mật khẩu bằng token: token 256-bit nên brute-force bất khả thi, limit này chỉ chống spam.
export const resetPasswordLimit = createRateLimit({
  windowMs: HOUR,
  max: 20,
  message: 'Quá nhiều lần thử. Vui lòng thử lại sau 1 giờ.',
});

// Refresh token: xoay vòng ở controller, limit này chặn spam/mass-replay.
export const refreshRateLimit = createRateLimit({
  windowMs: MIN15,
  max: 60,
  message: 'Quá nhiều lần làm mới phiên. Vui lòng thử lại sau.',
});

// Đổi mật khẩu (đã login): làm chậm dò currentPassword bằng token trộm được.
export const changePasswordLimit = createRateLimit({
  windowMs: MIN15,
  max: 10,
  message: 'Quá nhiều lần thử. Vui lòng thử lại sau 15 phút.',
});

// Endpoint admin nặng (dashboard stats): mỗi admin 100 lần / 15 phút.
export const adminHeavyLimit = createRateLimit({
  windowMs: MIN15,
  max: 100,
  keyOf: (req: Request) => `admin:${req.user?.id || clientKey(req)}:${req.path}`,
  message: 'Bạn thao tác quá nhanh. Vui lòng thử lại sau.',
});

// Bộ câu luyện: mỗi user 30 lượt / 15 phút (chống cào kho đáp án hàng loạt).
export const practiceRateLimit = createRateLimit({
  windowMs: MIN15,
  max: 30,
  keyOf: (req: Request) => `practice:${req.user?.id || clientKey(req)}`,
  message: 'Bạn luyện quá nhanh. Nghỉ một chút rồi tiếp tục nhé.',
});

// Chấm luyện tập: mỗi đáp án 1 request (không còn đáp án bulk trong GET).
// 300/15 phút đủ cho nhiều bộ 20 câu; cào kho qua endpoint này chậm gấp ~20 lần
// vì phải biết questionId trước (lấy từ GET đã bị limit) rồi chấm từng câu.
export const practiceGradeLimit = createRateLimit({
  windowMs: MIN15,
  max: 300,
  keyOf: (req: Request) => `practice-grade:${req.user?.id || clientKey(req)}`,
  message: 'Bạn chấm quá nhanh. Nghỉ một chút rồi tiếp tục nhé.',
});

// Ghi phiên luyện (cộng streak + XP): không limit là farm được XP/streak bằng spam.
// 120/15 phút/user dư cho cả Quiz/Match/Nối từ (mỗi màn result ghi đúng 1 lần).
export const practiceSessionLimit = createRateLimit({
  windowMs: MIN15,
  max: 120,
  keyOf: (req: Request) => `practice-session:${req.user?.id || clientKey(req)}`,
  message: 'Bạn ghi nhận quá nhanh. Nghỉ một chút rồi tiếp tục nhé.',
});
