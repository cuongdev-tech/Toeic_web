import { Router } from 'express';
import { register, login, refreshAccessToken, logout, requestPasswordReset, resetPassword, getProfile, updateProfile, changePassword } from '../controllers/auth.controller';
import { verifyToken } from '../middlewares/auth.middleware';
import { authRateLimit, changePasswordLimit, forgotPasswordEmailLimit, loginEmailLimit, refreshRateLimit, resetPasswordLimit } from '../middlewares/rate-limit.middleware';

const router = Router();

router.post('/register', authRateLimit, register);
router.post('/login', authRateLimit, loginEmailLimit, login);
router.post('/refresh', refreshRateLimit, refreshAccessToken);
router.post('/logout', refreshRateLimit, logout);
router.post('/forgot-password', authRateLimit, forgotPasswordEmailLimit, requestPasswordReset);
router.post('/reset-password', resetPasswordLimit, resetPassword);
router.get('/profile', verifyToken, getProfile);
router.patch('/profile', verifyToken, updateProfile);
router.patch('/password', verifyToken, changePasswordLimit, changePassword);

export default router;
