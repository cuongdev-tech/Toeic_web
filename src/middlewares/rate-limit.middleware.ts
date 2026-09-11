import { Request, Response, NextFunction } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 5000;

function sweepExpired(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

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
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    if (buckets.size > MAX_BUCKETS) sweepExpired(now);
    const key = keyOf(req);
    const current = buckets.get(key);

    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (current.count >= max) {
      const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({ success: false, message: message || 'Quá nhiều lần thử. Vui lòng thử lại sau.' });
      return;
    }

    current.count += 1;
    next();
  };
}

/** Xóa bucket của limiter IP+path khi thao tác thành công (user hợp lệ không bị khóa oan). */
export function clearRateLimit(req: Request): void {
  buckets.delete(`${clientKey(req)}:${req.path}`);
  // Xóa kèm bucket per-email của chính email vừa đăng nhập thành công (không đụng bucket email khác).
  const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
  if (email) buckets.delete(`login-email:${email}`);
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
