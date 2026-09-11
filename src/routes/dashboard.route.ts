import { Router } from 'express';
import { DashboardController } from '../controllers/dashboard.controller';
import { verifyToken } from '../middlewares/auth.middleware';

const router = Router();

// Dashboard học viên. Số liệu Admin nằm ở AdminController.getAdminStats
// (GET /api/admin/dashboard/stats) — không đặt route '/' ở đây để tránh
// chồng lấn /admin/dashboard + /admin gây fallthrough giòn.
router.get('/student', verifyToken, DashboardController.getStudentDashboard);

export default router;