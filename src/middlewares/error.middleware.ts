import { Request, Response, NextFunction } from 'express';

// Không bao giờ lộ chi tiết DB/schema ra client: chỉ cho phép message an toàn, còn lại map về mã chung.
function sanitizeMessage(err: any, fallback: string): string {
  const raw = typeof err?.message === 'string' ? err.message : '';
  if (/P\d{4}/.test(raw)) return fallback; // Prisma P2002/P2025/... chứa tên bảng/cột (mã nằm giữa chuỗi)
  if (/prisma|postgres|relation "|column "|constraint/i.test(raw)) return fallback;
  if (raw.length > 300) return fallback;
  return raw || fallback;
}

export const errorHandler = (err: any, req: Request, res: Response, next: NextFunction): void => {
  if (res.headersSent) {
    next(err);
    return;
  }
  console.error(JSON.stringify({
    event: 'request_error',
    requestId: res.getHeader('X-Request-Id'),
    method: req.method,
    code: typeof err?.code === 'string' ? err.code : undefined,
    name: typeof err?.name === 'string' ? err.name : 'Error',
  }));
  
  if (process.env.NODE_ENV === 'development') {
    console.error(err.stack);
  }

  // Multer: file quá lớn hoặc sai định dạng -> trả 400 với message rõ ràng
  if (err?.code === 'LIMIT_FILE_SIZE') {
    res.status(400).json({ success: false, status: 'error', message: 'File vượt quá dung lượng cho phép.' });
    return;
  }
  // Sai tên field upload (chỉ nhận audio/image, file Excel đúng field) không phải lỗi dung lượng.
  if (err?.code === 'LIMIT_UNEXPECTED_FILE') {
    res.status(400).json({ success: false, status: 'error', message: 'Sai tên field file. Audio/ảnh chỉ nhận field audio hoặc image.' });
    return;
  }
  if (err?.message?.startsWith('Định dạng file không hỗ trợ')) {
    res.status(400).json({ success: false, status: 'error', message: 'Định dạng file không hỗ trợ.' });
    return;
  }
  // JSON body hỏng (chỉ SyntaxError của body-parser: status 400 + có body, không nuốt SyntaxError nghiệp vụ)
  if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && (err as any).status === 400 && 'body' in err)) {
    res.status(400).json({ success: false, status: 'error', message: 'Dữ liệu gửi lên không hợp lệ!' });
    return;
  }
  // Payload vượt limit 1mb
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ success: false, status: 'error', message: 'Dữ liệu gửi lên quá lớn!' });
    return;
  }

  let statusCode = Number(err.statusCode || err.status || 500);
  if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) statusCode = 500;
  // Lỗi 4xx thì trả message đã sanitize để FE hiển thị; lỗi 5xx che giấu ở production
  const message = statusCode < 500
    ? sanitizeMessage(err, 'Yêu cầu không hợp lệ!')
    : (process.env.NODE_ENV === 'development' ? sanitizeMessage(err, 'Lỗi hệ thống nội bộ!') : 'Lỗi hệ thống nội bộ!');

  res.status(statusCode).json({
    success: false,
    status: 'error',
    message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};
