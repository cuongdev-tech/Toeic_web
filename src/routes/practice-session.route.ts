import { Router } from 'express';
import { PracticeSessionController } from '../controllers/practice-session.controller';
import { verifyToken } from '../middlewares/auth.middleware';
import { practiceSessionLimit } from '../middlewares/rate-limit.middleware';

const router = Router();

router.use(verifyToken);

// [POST] /api/v1/practice-sessions - Ghi 1 phiên luyện nhẹ (streak mở rộng + analytics).
// Rate-limit riêng: endpoint cộng streak + XP, không limit là farm được bằng spam.
router.post('/', practiceSessionLimit, PracticeSessionController.create);

export default router;
