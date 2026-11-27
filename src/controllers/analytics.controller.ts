import { readQuestionHistory } from '../utils/question-history';
import { normalizeOption } from '../utils/exam-validation';
import { Request, Response } from 'express';
import { prisma } from '../config/prisma'; 
import { AttemptStatus, Prisma } from '../generated/prisma/client';
import { blendAccuracy } from '../utils/blended-accuracy';
import { computeStreak, toVnDayNumber } from '../utils/streak';

export const AnalyticsController = {
  // 1. Thống kê tổng quan (Điểm cao nhất, trung bình, tổng bài thi)
  getOverview: async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
      }

      const format = req.query.format;
      if (format !== undefined && format !== 'all' && format !== 'STANDARD' && format !== 'CUSTOM') {
        return res.status(400).json({ success: false, message: 'Định dạng đề không hợp lệ.' });
      }
      const where: Prisma.TestAttemptWhereInput = { userId, status: AttemptStatus.SUBMITTED };
      if (format === 'STANDARD' || format === 'CUSTOM') {
        where.OR = [
          { examSnapshot: { path: ['format'], equals: format } },
          { examSnapshot: { equals: Prisma.DbNull }, test: { format } },
        ];
      }
      const attempts = await prisma.testAttempt.findMany({
        where,
        select: { totalScore: true, submittedAt: true },
        orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
      });

      const totalTestsTaken = attempts.length;

      if (totalTestsTaken === 0) {
        return res.status(200).json({
          success: true,
          message: 'Chưa có lịch sử làm bài.',
          data: { totalTestsTaken: 0, highestScore: 0, averageScore: 0, scoreHistory: [] }
        });
      }

      // Điểm null (đề không có câu) bị loại khỏi trung bình/cao nhất thay vì kéo về 0 — khớp dashboard.
      const scores = attempts.flatMap((attempt) => (typeof attempt.totalScore === 'number' ? [attempt.totalScore] : []));
      const highestScore = scores.length ? Math.max(...scores) : 0;
      const totalScore = scores.reduce((acc: number, cur: number) => acc + cur, 0);
      const averageScore = scores.length ? Math.round(totalScore / scores.length) : 0;

      // Lịch sử điểm số theo thời gian (dùng vẽ biểu đồ đường xu hướng)
      const scoreHistory = attempts
        .filter((attempt) => attempt.submittedAt && typeof attempt.totalScore === 'number')
        .map((attempt) => ({
          date: attempt.submittedAt as Date,
          score: attempt.totalScore as number,
        }));

      return res.status(200).json({
        success: true,
        message: 'Lấy dữ liệu tổng quan thành công',
        data: {
          totalTestsTaken,
          highestScore,
          averageScore,
          scoreHistory,
        },
      });
    } catch (error: any) {
      console.error('[Analytics Overview Error]:', error);
      return res.status(500).json({ success: false, message: 'Không thể tải tổng quan lúc này.' });
    }
  },

  // 2. Phân tích điểm yếu (giữ nguyên logic hiện tại của bạn)
  getWeaknesses: async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
      }

      const [userAnswers, sessions] = await Promise.all([
        prisma.attemptAnswer.findMany({
          where: {
            attempt: {
              userId: userId,
              status: AttemptStatus.SUBMITTED,
            },
            isCorrect: { not: null }, 
          },
          include: {
            question: {
              select: {
                partNumber: true,
                tags: true,
              },
            },
          },
        }),
        // Phiên luyện có Part (PRACTICE/LISTENING) để cộng accuracy (trọng số 0.3).
        prisma.practiceSession.findMany({
          where: { userId, verified: true },
          select: { partNumber: true, total: true, correct: true },
        }),
      ]);

      if (userAnswers.length === 0 && sessions.length === 0) {
        return res.status(200).json({
          success: true,
          message: 'Chưa có đủ dữ liệu để phân tích.',
          data: null,
        });
      }

      const partStats: Record<number, { correct: number; total: number }> = {};
      const tagStats: Record<string, { correct: number; total: number }> = {};
      // Phiên luyện gom theo Part (QUIZ/MATCH partNumber null thì không gán Part nào,
      // nhưng vẫn tính vào totalPracticed ở response).
      const sessByPart: Record<number, { correct: number; total: number }> = {};
      for (const s of sessions) {
        if (s.partNumber === null) continue;
        const e = sessByPart[s.partNumber] ?? { correct: 0, total: 0 };
        e.correct += s.correct;
        e.total += s.total;
        sessByPart[s.partNumber] = e;
      }

      userAnswers.forEach((ans) => {
        const isCorrect = ans.isCorrect === true;
        const part = ans.question.partNumber;
        const tags = ans.question.tags || [];

        if (!partStats[part]) partStats[part] = { correct: 0, total: 0 };
        partStats[part].total += 1;
        if (isCorrect) partStats[part].correct += 1;

        tags.forEach((tag: string) => {
          if (!tagStats[tag]) tagStats[tag] = { correct: 0, total: 0 };
          tagStats[tag].total += 1;
          if (isCorrect) tagStats[tag].correct += 1;
        });
      });

      const formatForChart = (
        statsMap: Record<string | number, { correct: number; total: number }>,
        prefix = ''
      ) => {
        return Object.entries(statsMap).map(([key, data]) => {
          const percentage = data.total > 0 ? Math.round((data.correct / data.total) * 100) : 0;
          return {
            subject: prefix ? `${prefix} ${key}` : key,
            score: percentage,
            fullMark: 100,
            rawCorrect: data.correct,
            rawTotal: data.total,
          };
        });
      };

      const radarDataByPart = Object.entries(partStats).map(([key, data]) => {
        // Cộng accuracy phiên luyện cùng Part (trọng số SESSION_WEIGHT),
        // rawCorrect/rawTotal giữ nguyên số đề thi thật để UI minh bạch.
        const sess = sessByPart[Number(key)] ?? { correct: 0, total: 0 };
        const blended = blendAccuracy(data.correct, data.total, sess.correct, sess.total);
        return {
          subject: `Part ${key}`,
          score: blended.percentage,
          fullMark: 100,
          rawCorrect: data.correct,
          rawTotal: data.total,
          practiceTotal: sess.total,
        };
      });
      const radarDataByTag = formatForChart(tagStats);

      return res.status(200).json({
        success: true,
        message: 'Lấy dữ liệu phân tích thành công',
        data: {
          radarChartByPart: radarDataByPart,
          radarChartByTag: radarDataByTag,
          totalQuestionsAttempted: userAnswers.length,
          totalPracticed: sessions.reduce((sum, s) => sum + s.total, 0),
        },
      });

    } catch (error: any) {
      console.error('[Analytics Error]:', error);
      return res.status(500).json({
        success: false,
        message: 'Lỗi server khi phân tích điểm yếu.',
      });
    }
  },

  // 3. Sổ tay câu sai: gom các câu từng trả lời sai qua mọi lượt đã nộp.
  // resolved = lần gặp gần nhất trả lời ĐÚNG (tự tính từ lịch sử, không cần bảng phụ).
  // Gồm cả câu bỏ trống (blank lúc nộp chấm isCorrect=false nên vẫn lọt vào sổ).
  // Query: ?status=all|unresolved|resolved&part=1..7&search=&limit=100&offset=0
  getMistakes: async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
      }

      const status = typeof req.query.status === 'string' ? req.query.status : 'unresolved';
      const part = Number(req.query.part) || 0;
      const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 200) : '';
      const limit = Math.min(200, Math.max(1, Math.floor(Number(req.query.limit) || 100)));
      const offset = Math.min(10000, Math.max(0, Math.floor(Number(req.query.offset) || 0)));

      const history = (await readQuestionHistory(userId, part, search)).filter((row) => row.wrongCount > 0);
      const unresolved = history.filter((row) => !row.resolved).length;
      const summary = { total: history.length, unresolved, resolved: history.length - unresolved };
      const annotations = await prisma.studyRecord.findMany({
        where: { userId, kind: 'MISTAKE_NOTE' }, select: { key: true, value: true },
      });
      const annotationsByQuestion = new Map(annotations.map(({ key, value }) => [key, value as { note?: string; reason?: string; pinned?: boolean } | null]));
      const sorted = history
        .filter((row) => status === 'pinned' ? annotationsByQuestion.get(row.questionId)?.pinned === true : status === 'all' || row.resolved === (status === 'resolved'))
        .sort((a, b) => Number(a.resolved) - Number(b.resolved) ||
          (!a.resolved ? b.wrongCount - a.wrongCount : 0) ||
          (b.lastAt?.getTime() ?? 0) - (a.lastAt?.getTime() ?? 0));
      const page = sorted.slice(offset, offset + limit);
      const questions = await prisma.question.findMany({
        where: { id: { in: page.map((row) => row.questionId) } },
        select: { id: true, questionText: true, options: true, correctAnswer: true, explanation: true, tags: true, difficulty: true },
      });
      const reviews = await prisma.mistakeReview.findMany({
        where: { userId, questionId: { in: page.map(({ questionId }) => questionId) } },
        select: { questionId: true, reviewCount: true, correctCount: true },
      });
      const reviewTotals = new Map(reviews.map(({ questionId, reviewCount, correctCount }) => [questionId, { reviewCount, correctCount }]));
      const byId = new Map(questions.map((question) => [question.id, question]));
      const paged = page.flatMap((row) => {
        const question = byId.get(row.questionId);
        return question ? [{ ...question, ...row, annotation: annotationsByQuestion.get(row.questionId), ...reviewTotals.get(row.questionId) }] : [];
      });

      return res.status(200).json({
        success: true,
        data: {
          mistakes: paged,
          summary,
          pagination: {
            limit,
            offset,
            hasMore: offset + limit < sorted.length,
            nextOffset: offset + limit < sorted.length ? offset + limit : null,
          },
        },
      });
    } catch (error: any) {
      console.error('[Mistakes Error]:', error);
      return res.status(500).json({ success: false, message: 'Lỗi server khi tải sổ tay câu sai.' });
    }
  },

  // 4. Huy hiệu thành tích: tính toàn bộ từ dữ liệu sẵn có (không cần bảng mới).
  // icon là key để FE map sang lucide, progress/target để vẽ thanh tiến độ.
  reviewMistakes: async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const rows: unknown = req.body?.answers;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn từ 1 đến 100 đáp án.' });
    }
    const selections = new Map<string, string>();
    for (const row of rows) {
      const option = normalizeOption(row?.selectedOption);
      if (typeof row?.questionId !== 'string' || !option || selections.has(row.questionId)) {
        return res.status(400).json({ success: false, message: 'Đáp án luyện lại không hợp lệ.' });
      }
      selections.set(row.questionId, option);
    }

    try {
      const questions = await prisma.question.findMany({
        where: {
          id: { in: [...selections.keys()] },
          answers: { some: { isCorrect: false, attempt: { userId, status: AttemptStatus.SUBMITTED } } },
        },
        select: { id: true, correctAnswer: true },
      });
      if (questions.length !== selections.size) {
        return res.status(403).json({ success: false, message: 'Có câu hỏi không thuộc sổ câu sai của bạn.' });
      }
      const now = Date.now();
      const reviews = questions.map(({ id, correctAnswer }) => {
        const selectedOption = selections.get(id)!;
        const isCorrect = selectedOption === correctAnswer;
        return { questionId: id, selectedOption, isCorrect, nextReviewAt: new Date(now + (isCorrect ? 3 * 86400 : 600) * 1000) };
      });
      await prisma.$transaction(reviews.map((review) => prisma.mistakeReview.upsert({
        where: { userId_questionId: { userId, questionId: review.questionId } },
        create: { userId, ...review, correctCount: Number(review.isCorrect) },
        update: { selectedOption: review.selectedOption, isCorrect: review.isCorrect, nextReviewAt: review.nextReviewAt, reviewCount: { increment: 1 }, correctCount: { increment: Number(review.isCorrect) } },
      })));
      return res.json({ success: true, data: { reviews } });
    } catch (error) {
      console.error('[Mistake Reviews]', error);
      return res.status(500).json({ success: false, message: 'Không lưu được kết quả ôn.' });
    }
  },

  getAchievements: async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id as string;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
      }

      const [attempts, answers, sessionDates] = await Promise.all([
        prisma.testAttempt.findMany({
          where: { userId, status: AttemptStatus.SUBMITTED },
          select: { totalScore: true, submittedAt: true, skillAnalytics: true },
          orderBy: { submittedAt: 'desc' },
        }),
        readQuestionHistory(userId),
        prisma.practiceSession.findMany({ where: { userId }, select: { createdAt: true } }),
      ]);

      const scores = attempts
        .filter((a) => typeof a.totalScore === 'number')
        .map((a) => a.totalScore as number);
      const best = scores.length ? Math.max(...scores) : 0;
      const now = new Date();
      // Chỉ lượt có submittedAt mới streak (loại submittedAt null để khỏi tạo streak giả bằng now).
      // Gộp ngày có phiên luyện (streak mở rộng, cùng ngày chỉ tính 1).
      const { longestStreak } = computeStreak(
        attempts
          .filter((a) => a.submittedAt)
          .map((a) => ({ startedAt: a.submittedAt as Date, submittedAt: a.submittedAt, status: 'SUBMITTED' as const })),
        now,
        sessionDates.map((s) => toVnDayNumber(new Date(s.createdAt))),
      );

      const resolvedMistakes = answers.filter((answer) => answer.wrongCount > 0 && answer.latestCorrect).length;

      const hasPerfect = attempts.some((a) => {
        const analytics = a.skillAnalytics as Record<string, { correct: number; total: number }> | null;
        if (!analytics || typeof analytics !== 'object') return false;
        const parts = Object.values(analytics);
        return parts.length > 0 && parts.every((p) => p.total > 0 && p.correct === p.total);
      });
      const isNightOwl = attempts.some((a) => {
        if (!a.submittedAt) return false;
        // Giờ VN (UTC+7), không dùng giờ local server (UTC) kẻo lệch badge quanh nửa đêm.
        const h = new Date(new Date(a.submittedAt).getTime() + 7 * 60 * 60 * 1000).getUTCHours();
        return h >= 22 || h < 5;
      });

      const defs = [
        { id: 'first-blood', name: 'Khởi động', description: 'Nộp bài thi đầu tiên', category: 'Khởi đầu', icon: 'flag', target: 1, progress: attempts.length },
        { id: 'regular-10', name: 'Đều đặn', description: 'Hoàn thành 10 bài thi', category: 'Khởi đầu', icon: 'calendar', target: 10, progress: attempts.length },
        { id: 'marathon-50', name: 'Marathon 50', description: 'Hoàn thành 50 bài thi', category: 'Khởi đầu', icon: 'medal', target: 50, progress: attempts.length },
        { id: 'score-600', name: 'Vượt 600', description: 'Điểm cao nhất từ 600 trở lên', category: 'Điểm số', icon: 'star', target: 600, progress: best },
        { id: 'score-750', name: 'Chạm 750', description: 'Điểm cao nhất từ 750 trở lên', category: 'Điểm số', icon: 'crown', target: 750, progress: best },
        { id: 'score-900', name: 'Gần tuyệt đối', description: 'Điểm cao nhất từ 900 trở lên', category: 'Điểm số', icon: 'gem', target: 900, progress: best },
        { id: 'streak-7', name: 'Tuần rực lửa', description: 'Học liên tục 7 ngày', category: 'Kiên trì', icon: 'flame', target: 7, progress: longestStreak },
        { id: 'streak-30', name: 'Tháng không nghỉ', description: 'Học liên tục 30 ngày', category: 'Kiên trì', icon: 'zap', target: 30, progress: longestStreak },
        { id: 'fixer-5', name: 'Thợ sửa lỗi', description: 'Làm vững lại 5 câu từng sai', category: 'Câu sai', icon: 'wrench', target: 5, progress: resolvedMistakes },
        { id: 'fixer-20', name: 'Bậc thầy sửa lỗi', description: 'Làm vững lại 20 câu từng sai', category: 'Câu sai', icon: 'shield', target: 20, progress: resolvedMistakes },
        { id: 'perfectionist', name: 'Bài thi hoàn hảo', description: 'Đúng 100% một bài thi', category: 'Thử thách', icon: 'target', target: 1, progress: hasPerfect ? 1 : 0 },
        { id: 'night-owl', name: 'Cú đêm', description: 'Nộp bài sau 22h', category: 'Thử thách', icon: 'moon', target: 1, progress: isNightOwl ? 1 : 0 },
      ];

      // Giữ progress thật (không Math.min) để FE thấy số thật; FE tự cap thanh tiến độ bằng min().
      const achievements = defs.map((d) => ({ ...d, unlocked: d.progress >= d.target }));
      return res.status(200).json({
        success: true,
        data: {
          achievements,
          summary: { total: achievements.length, unlocked: achievements.filter((a) => a.unlocked).length },
        },
      });
    } catch (error: any) {
      console.error('[Achievements Error]:', error);
      return res.status(500).json({ success: false, message: 'Lỗi server khi tải huy hiệu.' });
    }
  },
};