import { Router } from 'express';
import { verifyToken } from '../middlewares/auth.middleware';
import { practiceGradeLimit, practiceRateLimit } from '../middlewares/rate-limit.middleware';
import { TestController } from '../controllers/test.controller';
import { prepareMiniTest } from '../controllers/mini-test.controller';

const router = Router();

// Áp dụng middleware kiểm tra token cho tất cả các route bên dưới
router.use(verifyToken);

// [GET] /api/v1/tests - Lấy danh sách toàn bộ đề thi
router.get('/', TestController.getAllTests);

// [GET] /api/v1/tests/practice - Bộ câu luyện theo Part (đặt TRƯỚC /:id để khỏi bị nuốt)
router.get('/practice', practiceRateLimit, TestController.getPracticeSet);
router.post('/practice/mini', practiceRateLimit, prepareMiniTest);

// [POST] /api/v1/tests/practice/grade - Chấm đáp án luyện tập từng câu
// (đáp án + giải thích chỉ lộ sau khi nộp, không còn trong GET /practice)
router.post('/practice/grade', practiceGradeLimit, TestController.gradePracticeSet);

// [GET] /api/v1/tests/:id - Lấy chi tiết một đề thi cụ thể
router.get('/:id/readiness', TestController.getReadiness);
router.get('/:id', TestController.getTestById);

export default router;
