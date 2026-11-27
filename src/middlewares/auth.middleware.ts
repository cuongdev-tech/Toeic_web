import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../config/prisma';

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('Thiếu biến môi trường JWT_SECRET. App cấu hình sai, từ chối xác thực thay vì verify với secret rỗng.');
  }
  return secret;
}

function authenticate(allowPasswordChange: boolean) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // 1. Lấy token từ header (Thường có dạng "Bearer eyJhbGci...")
      const authHeader = req.headers.authorization;
      if (!authHeader) {
        res.status(401).json({ success: false, message: 'Không tìm thấy token xác thực!' });
        return;
      }

      const parts = authHeader.split(' ');
      if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1]) {
        res.status(401).json({ success: false, message: 'Định dạng token không hợp lệ!' });
        return;
      }

      const token = parts[1];

      // 2. Giải mã token: khóa thuật toán HS256 + fail-fast khi thiếu secret.
      // Strict tokenType: token không có tokenType='access' đều bị từ chối (chặn legacy/refresh lọt).
      const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] }) as { id: string; role: string; tokenType?: string; jti?: string };

      // 3. Chặn refresh token / token lạ dùng làm access token (strict)
      if (decoded.tokenType !== 'access') {
        res.status(401).json({ success: false, message: 'Token không hợp lệ hoặc đã hết hạn!' });
        return;
      }

      // 3. Gắn thông tin user (id, role) vào request để các API sau có thể sử dụng
      // Role luôn đọc lại từ DB để chống tự sửa JWT.
      let user;
      try {
        user = await prisma.user.findUnique({ where: { id: decoded.id }, select: { id: true, role: true, isActive: true, mustChangePassword: true, totpSecret: true } });
        if ((!decoded.jti && user?.totpSecret) || (decoded.jti && !(await prisma.refreshToken.count({
          where: { jti: decoded.jti, userId: decoded.id, revokedAt: null, expiresAt: { gt: new Date() } },
        })))) {
          res.status(401).json({ success: false, message: 'Phiên đăng nhập đã kết thúc.' });
          return;
        }
      } catch {
        res.status(503).json({ success: false, message: 'Không thể xác thực lúc này, vui lòng thử lại!' });
        return;
      }
      if (!user || !user.isActive) {
        res.status(403).json({ success: false, message: 'Tài khoản đã bị khóa hoặc không tồn tại.' });
        return;
      }
      if (user.mustChangePassword && !allowPasswordChange) {
        res.status(403).json({ success: false, code: 'PASSWORD_CHANGE_REQUIRED', message: 'Bạn phải đổi mật khẩu trước khi tiếp tục.' });
        return;
      }
      req.user = { ...decoded, role: user.role };

      // 4. Cho phép đi tiếp vào Controller
      next();
    } catch (error: any) {
      // Lỗi cấu hình (thiếu JWT_SECRET) là 500, không phải 401 để khỏi che root-cause.
      if (error?.message?.includes('JWT_SECRET')) {
        res.status(500).json({ success: false, message: 'Lỗi cấu hình máy chủ!' });
        return;
      }
      res.status(401).json({ success: false, message: 'Token không hợp lệ hoặc đã hết hạn!' });
    }
  };
}

export const verifyToken = authenticate(false);
export const verifyTokenForPasswordChange = authenticate(true);

// Chốt chặn 2: Phân quyền dành riêng cho Admin (Dùng khi thêm/sửa/xóa đề thi)
export const isAdmin = (req: Request, res: Response, next: NextFunction): void => {
  if (req.user && req.user.role === 'ADMIN') {
    next();
  } else {
    res.status(403).json({ success: false, message: 'Truy cập bị từ chối. Yêu cầu quyền Admin!' });
  }
};
