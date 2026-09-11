import { Router } from 'express';
import { register, login, refreshAccessToken, requestPasswordReset, resetPassword, getProfile, updateProfile, changePassword } from '../controllers/auth.controller';
import { verifyToken } from '../middlewares/auth.middleware';
import { authRateLimit, changePasswordLimit, forgotPasswordEmailLimit, refreshRateLimit, resetPasswordLimit } from '../middlewares/rate-limit.middleware';

const router = Router();

router.post('/register', authRateLimit, register);
router.post('/login', authRateLimit, login);
router.post('/refresh', refreshRateLimit, refreshAccessToken);
router.post('/forgot-password', authRateLimit, forgotPasswordEmailLimit, requestPasswordReset);
router.post('/reset-password', resetPasswordLimit, resetPassword);
router.get('/profile', verifyToken, getProfile);
router.patch('/profile', verifyToken, updateProfile);
router.patch('/password', verifyToken, changePasswordLimit, changePassword);

export default router;
