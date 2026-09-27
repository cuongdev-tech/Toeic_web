import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';
import { normalizeOption, parseQueryTags } from '../utils/exam-validation';
import { buildPracticeGradeResults } from '../utils/practice-grade';
import { shouldIncludeTranscript, validateListeningMode } from '../utils/listening';

/** Số câu tối đa mỗi lần chấm luyện tập (= limit tối đa của GET /practice). */
const MAX_GRADE_PER_REQUEST = 20;

export class TestController {
  // 1. Lấy danh sách đề thi (search + lọc đã thi + sort + phân trang + thống kê cá nhân)
  // Query: ?search=&page=1&limit=12&attempted=all|yes|no&sort=newest|title|duration_asc|duration_desc
  static async getAllTests(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.id;
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const attempted = typeof req.query.attempted === 'string' ? req.query.attempted : 'all';
      const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));

      const where: any = { status: 'PUBLISHED' };
      if (search) {
        where.OR = [
          { title: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
        ];
      }

      // Lọc theo trạng thái đã thi (dựa trên lượt SUBMITTED của chính user).
      if (userId && (attempted === 'yes' || attempted === 'no')) {
        const attemptedIds = await prisma.testAttempt.findMany({
          where: { userId, status: 'SUBMITTED' },
          select: { testId: true },
          distinct: ['testId'],
        }).then((rows) => rows.map((row) => row.testId));
        if (attempted === 'yes') {
          if (!attemptedIds.length) {
            res.status(200).json({ status: 'success', success: true, data: { tests: [], pagination: { page, limit, total: 0, totalPages: 0 } } });
            return;
          }
          where.id = { in: attemptedIds };
        } else if (attemptedIds.length) {
          where.id = { notIn: attemptedIds };
        }
      }

      const orderBy: any =
        sort === 'title' ? { title: 'asc' }
        : sort === 'duration_asc' ? { duration: 'asc' }
        : sort === 'duration_desc' ? { duration: 'desc' }
        : { createdAt: 'desc' };

      const total = await prisma.test.count({ where });
      const totalPages = Math.ceil(total / limit);
      const safePage = totalPages ? Math.min(page, totalPages) : 1;

      const tests = await prisma.test.findMany({
        where,
        select: {
          id: true, title: true, description: true, duration: true, createdAt: true, format: true,
          _count: { select: { questions: true } },
        },
        orderBy,
        skip: (safePage - 1) * limit,
        take: limit,
      });

      // Thống kê cá nhân cho các đề ở trang hiện tại (2 query, không N+1).
      const statsByTest = new Map<string, { submittedCount: number; bestScore: number; hasInProgress: boolean }>();
      if (userId && tests.length) {
        const ids = tests.map((t) => t.id);
        const [submitted, inProgress] = await Promise.all([
          prisma.testAttempt.findMany({
            where: { userId, testId: { in: ids }, status: 'SUBMITTED' },
            select: { testId: true, totalScore: true },
          }),
          prisma.testAttempt.findMany({
            where: { userId, testId: { in: ids }, status: 'IN_PROGRESS' },
            select: { testId: true },
            distinct: ['testId'],
          }),
        ]);
        for (const row of submitted) {
          const entry = statsByTest.get(row.testId) ?? { submittedCount: 0, bestScore: 0, hasInProgress: false };
          entry.submittedCount += 1;
          if (typeof row.totalScore === 'number') entry.bestScore = Math.max(entry.bestScore, row.totalScore);
          statsByTest.set(row.testId, entry);
        }
        for (const row of inProgress) {
          const entry = statsByTest.get(row.testId) ?? { submittedCount: 0, bestScore: 0, hasInProgress: false };
          entry.hasInProgress = true;
          statsByTest.set(row.testId, entry);
        }
      }

      res.status(200).json({
        status: 'success',
        success: true,
        data: {
          tests: tests.map((t) => ({
            id: t.id,
            title: t.title,
            description: t.description,
            duration: t.duration,
            format: t.format,
            questionCount: t._count.questions,
            ...(statsByTest.get(t.id) ?? { submittedCount: 0, bestScore: 0, hasInProgress: false }),
          })),
          pagination: { page: safePage, limit, total, totalPages },
        },
      });
    } catch (error) { 
      next(error); 
    }
  }

  // 2. Lấy chi tiết đề thi & Câu hỏi
  static async getTestById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // Đã thêm ép kiểu (as string) triệt để tránh lỗi TypeScript
      const testId = req.params.id as string;

      // findFirst vì cần lọc (id + status); findUnique chỉ nhận unique field sẽ crash 500.
      // group.select loại transcript: transcript karaoke chỉ mở sau khi nộp (review), phòng thi chỉ cần audio/passage/ảnh.
      const test = await prisma.test.findFirst({
        where: { id: testId, status: 'PUBLISHED' },
        include: {
          questions: {
            orderBy: { orderIndex: 'asc' },
            include: {
              question: {
                select: {
                  id: true,
                  questionText: true,
                  options: true,
                  partNumber: true,
                  groupId: true,
                  // Tuyệt đối KHÔNG select correctAnswer
                  group: { select: { audioUrl: true, imageUrl: true, passageText: true } }
                }
              }
            }
          }
        }
      });

      if (!test) { 
        res.status(404).json({ status: 'error', message: 'Không tìm thấy đề thi.' }); 
        return; 
      }

      // Format lại data cho Frontend dễ dùng
      const formattedTest = {
        id: test.id,
        title: test.title,
        description: test.description,
        duration: test.duration,
        format: test.format,
        questions: test.questions.map((tq: any) => tq.question)
      };

      res.status(200).json({ status: 'success', success: true, data: { test: formattedTest } });
    } catch (error) { 
      next(error); 
    }
  }

  // 3. Bộ câu luyện theo Part cho học viên (chế độ luyện nhanh, chấm qua POST /practice/grade).
  // Random bằng SQL để không load cả kho lên RAM.
  // KHÔNG trả correctAnswer/explanation ở đây: đáp án chỉ lộ sau khi học viên
  // nộp đáp án từng câu qua endpoint grade (rate-limit riêng), cào kho chậm gấp ~20 lần
  // so với bulk-dump. Phòng thi (/tests/:id, TestRoom) cũng KHÔNG trả transcript.
  // Query: ?part=1..7 (bắt buộc)&limit=10 (1-20)&difficulty=EASY|MEDIUM|HARD&listeningMode=choice|cloze|dictation|full&tags=Grammar,Inference
  // Phase 1 (Luyện Nghe): Part Nghe (1-4) được kèm transcript để FE render karaoke,
  // A-B repeat, cloze/dictation. Phòng thi (/tests/:id, TestRoom) vẫn KHÔNG trả transcript.
  // Phase 3 (Chủ điểm): ?tags= lọc câu có giao với tags (toán tử &&), kết hợp được với difficulty.
  static async getPracticeSet(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const part = Number(req.query.part);
      if (!Number.isInteger(part) || part < 1 || part > 7) {
        res.status(400).json({ status: 'error', success: false, message: 'part phải là số nguyên từ 1 đến 7.' });
        return;
      }
      const limitRaw = Number(req.query.limit);
      const limit = Number.isFinite(limitRaw) ? Math.min(20, Math.max(1, Math.floor(limitRaw))) : 10;
      const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty.toUpperCase() : '';
      if (difficulty && !['EASY', 'MEDIUM', 'HARD'].includes(difficulty)) {
        res.status(400).json({ status: 'error', success: false, message: 'difficulty không hợp lệ.' });
        return;
      }
      const parsedMode = validateListeningMode(req.query.listeningMode, part);
      if (!parsedMode.ok) {
        res.status(400).json({ status: 'error', success: false, message: parsedMode.message });
        return;
      }
      const tags = parseQueryTags(req.query.tags);

      // Random bằng SQL (không load cả kho lên RAM). tags dùng toán tử overlap && của Postgres.
      let idRows: Array<{ id: string }>;
      if (difficulty && tags.length) {
        idRows = await prisma.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "questions"
            WHERE "partNumber" = ${part} AND "difficulty" = ${difficulty}::"Difficulty" AND "tags" && ${tags}::text[]
            ORDER BY RANDOM() LIMIT ${limit};`;
      } else if (difficulty) {
        idRows = await prisma.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "questions"
            WHERE "partNumber" = ${part} AND "difficulty" = ${difficulty}::"Difficulty"
            ORDER BY RANDOM() LIMIT ${limit};`;
      } else if (tags.length) {
        idRows = await prisma.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "questions"
            WHERE "partNumber" = ${part} AND "tags" && ${tags}::text[]
            ORDER BY RANDOM() LIMIT ${limit};`;
      } else {
        idRows = await prisma.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "questions"
            WHERE "partNumber" = ${part}
            ORDER BY RANDOM() LIMIT ${limit};`;
      }

      if (!idRows.length) {
        const tagSuffix = tags.length ? ` chủ điểm ${tags.join(', ')}` : '';
        res.status(404).json({ status: 'error', success: false, message: `Kho chưa có câu hỏi Part ${part}${tagSuffix}${difficulty ? ` độ khó ${difficulty}` : ''}. Thử bỏ bớt bộ lọc.` });
        return;
      }

      const questions = await prisma.question.findMany({
        where: { id: { in: idRows.map((row) => row.id) } },
        select: {
          id: true, questionText: true, options: true,
          partNumber: true, difficulty: true, tags: true, groupId: true,
          group: {
            select: shouldIncludeTranscript(part)
              ? { audioUrl: true, imageUrl: true, passageText: true, transcript: true }
              : { audioUrl: true, imageUrl: true, passageText: true },
          },
        },
      });
      // Giữ đúng thứ tự random của SQL (findMany không bảo toàn thứ tự IN).
      const order = new Map(idRows.map((row, index) => [row.id, index]));
      questions.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));

      res.status(200).json({
        status: 'success',
        success: true,
        data: { partNumber: part, listeningMode: parsedMode.mode, tags, questions },
      });
    } catch (error) {
      next(error);
    }
  }

  // 4. Chấm đáp án luyện tập (FE gọi mỗi khi học viên trả lời 1 câu để biết
  // đúng/sai + giải thích ngay). Chỉ trả kết quả cho câu đã nộp, không dump kho.
  // Body: { answers: [{ questionId, selectedOption: "A"|"B"|"C"|"D"|null }] } (1-20 câu).
  static async gradePracticeSet(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const raw = (req.body as { answers?: unknown })?.answers;
      if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_GRADE_PER_REQUEST) {
        res.status(400).json({ status: 'error', success: false, message: `answers phải là mảng 1-${MAX_GRADE_PER_REQUEST} phần tử.` });
        return;
      }
      const inputs: Array<{ questionId: string; selectedOption: string | null }> = [];
      const seen = new Set<string>();
      for (const item of raw) {
        if (!item || typeof item !== 'object') {
          res.status(400).json({ status: 'error', success: false, message: 'Mỗi đáp án phải là {questionId, selectedOption}.' });
          return;
        }
        const { questionId, selectedOption } = item as { questionId?: unknown; selectedOption?: unknown };
        if (typeof questionId !== 'string' || !questionId || seen.has(questionId)) {
          res.status(400).json({ status: 'error', success: false, message: 'Mỗi đáp án cần questionId hợp lệ, không trùng.' });
          return;
        }
        seen.add(questionId);
        if (selectedOption === null || selectedOption === undefined || selectedOption === '') {
          inputs.push({ questionId, selectedOption: null });
          continue;
        }
        const letter = normalizeOption(selectedOption);
        if (!letter) {
          res.status(400).json({ status: 'error', success: false, message: 'selectedOption chỉ nhận A, B, C, D.' });
          return;
        }
        inputs.push({ questionId, selectedOption: letter });
      }

      const found = await prisma.question.findMany({
        where: { id: { in: inputs.map((a) => a.questionId) } },
        select: { id: true, correctAnswer: true, explanation: true },
      });
      const results = buildPracticeGradeResults(found, inputs);
      res.status(200).json({
        status: 'success',
        success: true,
        // skipped: câu lạ (đề bị sửa giữa buổi) bị bỏ qua để client không lệch đếm.
        data: { results, skipped: inputs.length - results.length },
      });
    } catch (error) {
      next(error);
    }
  }
}