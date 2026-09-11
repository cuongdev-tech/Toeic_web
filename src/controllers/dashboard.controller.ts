import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { computeStreak, toVnDayKey, toVnDayNumber } from '../utils/streak';

/** 7 ngày gần nhất (lịch VN): mỗi ngày là nửa-khoảng [00:00, 24:00) giờ VN, tính từ instant UTC. */
function vnLast7Days(now: Date): { key: string; start: Date; end: Date }[] {
  const todayNum = toVnDayNumber(now);
  return Array.from({ length: 7 }, (_, index) => {
    const dayNum = todayNum - (6 - index);
    const start = new Date(dayNum * 86400000 - 7 * 60 * 60 * 1000); // 00:00 giờ VN
    return { key: toVnDayKey(start), start, end: new Date(start.getTime() + 86400000) };
  });
}

export const DashboardController = {
  getStudentDashboard: async (req: Request, res: Response) => {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

      const [recentAttempts, inProgress, submittedAttempts, correctCount, answeredCount, skippedCount, me] = await Promise.all([
        prisma.testAttempt.findMany({
          where: { userId },
          include: { test: { select: { id: true, title: true, duration: true } } },
          orderBy: { startedAt: 'desc' },
          take: 5,
        }),
        prisma.testAttempt.findMany({
          where: { userId, status: 'IN_PROGRESS' },
          include: { test: { select: { id: true, title: true, duration: true } } },
          orderBy: { startedAt: 'desc' },
        }),
        prisma.testAttempt.findMany({
          where: { userId, status: 'SUBMITTED' },
          select: { totalScore: true, startedAt: true, submittedAt: true },
          orderBy: { submittedAt: 'asc' },
        }),
        // Số câu trả lời đúng của học viên (kéo lên giao diện làm tử số accuracy)
        prisma.attemptAnswer.count({
          where: { attempt: { userId, status: 'SUBMITTED' }, isCorrect: true },
        }),
        // Tổng số câu đã chấm (mẫu số accuracy: gồm cả câu bỏ trống vì lúc nộp blank cũng bị tính sai)
        prisma.attemptAnswer.count({
          where: { attempt: { userId, status: 'SUBMITTED' }, isCorrect: { not: null } },
        }),
        // Câu bỏ trống (minh bạch thêm, không giấu trong accuracy)
        prisma.attemptAnswer.count({
          where: { attempt: { userId, status: 'SUBMITTED' }, selectedOption: null },
        }),
        prisma.user.findUnique({ where: { id: userId }, select: { id: true, fullName: true } }),
      ]);

      // Điểm null (đề không có câu) bị loại khỏi trung bình/cao nhất thay vì kéo về 0
      const scores = submittedAttempts.flatMap((attempt) => (typeof attempt.totalScore === 'number' ? [attempt.totalScore] : []));
      const submittedDates = submittedAttempts
        .filter((attempt) => attempt.submittedAt)
        .map((attempt) => ({ startedAt: attempt.startedAt, submittedAt: attempt.submittedAt as Date }));
      const now = new Date();
      const last7Days = vnLast7Days(now).map(({ key, start, end }) => ({
        date: key,
        count: submittedDates.filter((attempt) => attempt.submittedAt >= start && attempt.submittedAt < end).length,
      }));

      // ---- Chuỗi ngày học liên tục (Streak, logic dùng chung với trang Huy hiệu) ----
      const { currentStreak, longestStreak, todayDone } = computeStreak(
        submittedDates.map((a) => ({ ...a, status: 'SUBMITTED' as const })),
        now,
      );

      // 7 chấm tròn cho UI (6 ngày trước + hôm nay), khớp weeklyProgress.
      const weekDots = last7Days.map((d) => ({ date: d.date, done: d.count > 0 }));

      // ---- Bảng xếp hạng mini (Top 5 toàn site) ----
      // Xếp theo điểm cao nhất, phụ theo số bài đã nộp. Chỉ tính học viên STUDENT.
      type LeaderRow = { userId: string; fullName: string; highestScore: number; totalCompleted: number };
      const topRows = await prisma.$queryRaw<LeaderRow[]>`
        SELECT u."id" AS "userId", u."fullName" AS "fullName",
               MAX(a."totalScore")::int AS "highestScore",
               COUNT(a."id")::int AS "totalCompleted"
        FROM "users" u
        JOIN "test_attempts" a ON a."userId" = u."id"
        WHERE a."status" = 'SUBMITTED' AND a."totalScore" IS NOT NULL AND u."role" = 'STUDENT' AND u."isActive" = true
        GROUP BY u."id", u."fullName"
        ORDER BY "highestScore" DESC, "totalCompleted" DESC
        LIMIT 5;
      `;
      const leaderboard = topRows.map((row, i) => ({
        rank: i + 1,
        userId: row.userId,
        fullName: row.fullName,
        highestScore: Number(row.highestScore) || 0,
        totalCompleted: Number(row.totalCompleted) || 0,
        isMe: row.userId === userId,
      }));

      // Hạng của học viên hiện tại (đếm số người có max điểm cao hơn).
      const myBest = scores.length ? Math.max(...scores) : 0;
      const rankRows = await prisma.$queryRaw<Array<{ rank: number }>>`
        SELECT COUNT(*)::int + 1 AS "rank" FROM (
          SELECT MAX(a."totalScore") AS "mx"
          FROM "users" u
          JOIN "test_attempts" a ON a."userId" = u."id"
          WHERE a."status" = 'SUBMITTED' AND a."totalScore" IS NOT NULL AND u."role" = 'STUDENT' AND u."isActive" = true
          GROUP BY u."id"
          HAVING MAX(a."totalScore") > ${myBest}
        ) t;
      `;
      const currentRank = submittedAttempts.length ? Number(rankRows[0]?.rank ?? 1) : null;

      const totalCorrectAnswers = correctCount;
      const totalAnswered = answeredCount;
      const accuracy = totalAnswered ? Math.round((totalCorrectAnswers / totalAnswered) * 100) : 0;

      // ---- Lộ trình ôn hôm nay: 3 Part yếu nhất + đề phù hợp nhất cho mỗi Part ----
      // Tín hiệu: accuracy theo Part từ mọi lượt đã nộp (cần >= 3 câu mới đủ tin).
      // Mỗi câu chỉ tính 1 lần (kết quả gần nhất — dedup), accuracy có decay recency:
      // đáp án mới trọng số cao hơn để Part mới sa sút không bị lịch sử cũ kéo lên.
      // Đề gợi ý: đề PUBLISHED có nhiều câu thuộc Part đó nhất, ưu tiên đề chưa làm.
      const [planAnswers, planLinks, myWords, topicWords, attachments, doneTestIds] = await Promise.all([
        prisma.attemptAnswer.findMany({
          where: { attempt: { userId, status: 'SUBMITTED', submittedAt: { not: null } }, isCorrect: { not: null } },
          include: {
            question: { select: { partNumber: true } },
            attempt: { select: { submittedAt: true } },
          },
          orderBy: { attempt: { submittedAt: 'desc' } },
          take: 3000,
        }),
        prisma.testQuestion.findMany({
          where: { test: { status: 'PUBLISHED' } },
          select: {
            testId: true,
            question: { select: { partNumber: true } },
            test: { select: { id: true, title: true, duration: true } },
          },
        }),
        prisma.vocabulary.findMany({ where: { userId }, select: { word: true } }),
        prisma.topicWord.findMany({ select: { id: true, word: true, topicId: true } }),
        prisma.questionWord.findMany({
          select: {
            question: { select: { partNumber: true } },
            word: { select: { topicId: true } },
          },
        }),
        prisma.testAttempt.findMany({
          where: { userId, status: 'SUBMITTED' },
          select: { testId: true },
          distinct: ['testId'],
        }),
      ]);
      const doneSet = new Set(doneTestIds.map((r) => r.testId));

      const partStats = new Map<number, { correct: number; total: number; wCorrect: number; wTotal: number }>();
      const seenQuestion = new Set<string>();
      const unresolvedByPart = new Map<number, number>();
      // planAnswers đã xếp mới-nhất-trước: index càng nhỏ càng mới -> trọng số decay 0.97^index.
      planAnswers.forEach((ans, idx) => {
        const part = ans.question.partNumber;
        // Mới nhất trước nên lần đầu gặp mỗi câu là kết quả gần nhất.
        // Mỗi câu chỉ tính 1 lần (kết quả mới nhất): cày đi cày lại 1 câu dễ không còn kéo accuracy.
        if (seenQuestion.has(ans.questionId)) return;
        seenQuestion.add(ans.questionId);
        const weight = Math.pow(0.97, idx);
        const stat = partStats.get(part) ?? { correct: 0, total: 0, wCorrect: 0, wTotal: 0 };
        stat.total += 1;
        stat.wTotal += weight;
        if (ans.isCorrect) {
          stat.correct += 1;
          stat.wCorrect += weight;
        }
        partStats.set(part, stat);
        if (!ans.isCorrect) unresolvedByPart.set(part, (unresolvedByPart.get(part) ?? 0) + 1);
      });

      const testsById = new Map<string, { id: string; title: string; duration: number; partCounts: Map<number, number> }>();
      for (const link of planLinks) {
        let entry = testsById.get(link.testId);
        if (!entry) {
          entry = { id: link.test.id, title: link.test.title, duration: link.test.duration, partCounts: new Map() };
          testsById.set(link.testId, entry);
        }
        const part = link.question.partNumber;
        entry.partCounts.set(part, (entry.partCounts.get(part) ?? 0) + 1);
      }

      // Chủ đề gợi ý cho Part yếu: chủ đề có nhiều từ được gắn vào câu hỏi
      // Part đó nhất (admin tạo liên kết bằng cách gắn từ), ưu tiên chủ đề
      // học viên chưa học hết. Chưa có liên kết nào thì gợi ý chủ đề còn dở đầu tiên.
      const normalizeWord = (w: string) => w.trim().toLowerCase();
      const mineWords = new Set(myWords.map((v) => normalizeWord(v.word)));
      const topicMeta = new Map<string, { title: string; total: number; added: number }>();
      const topicTitles = new Map<string, string>();
      for (const w of topicWords) {
        const meta = topicMeta.get(w.topicId) ?? { title: '', total: 0, added: 0 };
        meta.total += 1;
        if (mineWords.has(normalizeWord(w.word))) meta.added += 1;
        topicMeta.set(w.topicId, meta);
      }
      const topicList = await prisma.vocabTopic.findMany({
        select: { id: true, title: true },
        orderBy: { createdAt: 'asc' },
      });
      for (const t of topicList) {
        topicTitles.set(t.id, t.title);
        const meta = topicMeta.get(t.id) ?? { title: t.title, total: 0, added: 0 };
        meta.title = t.title;
        topicMeta.set(t.id, meta);
      }
      const attachByPart = new Map<number, Map<string, number>>();
      for (const link of attachments) {
        const part = link.question.partNumber;
        let perPart = attachByPart.get(part);
        if (!perPart) {
          perPart = new Map();
          attachByPart.set(part, perPart);
        }
        perPart.set(link.word.topicId, (perPart.get(link.word.topicId) ?? 0) + 1);
      }
      const suggestTopic = (partNumber: number): { id: string; title: string; remaining: number } | null => {
        const ranked = [...topicMeta.entries()]
          .map(([id, meta]) => ({
            id,
            title: topicTitles.get(id) ?? meta.title,
            remaining: meta.total - meta.added,
            attached: attachByPart.get(partNumber)?.get(id) ?? 0,
          }))
          .filter((t) => t.remaining > 0 && topicMeta.get(t.id)!.total > 0)
          .sort((a, b) => b.attached - a.attached || b.remaining - a.remaining);
        return ranked.length ? { id: ranked[0].id, title: ranked[0].title, remaining: ranked[0].remaining } : null;
      };

      const MIN_ANSWERED_PER_PART = 3;
      const studyPlan = [...partStats.entries()]
        .filter(([, stat]) => stat.total >= MIN_ANSWERED_PER_PART)
        .map(([partNumber, stat]) => {
          let recommendedTest: { id: string; title: string; duration: number; partCount: number } | null = null;
          const pickBest = (onlyUnseen: boolean) => {
            let best: { id: string; title: string; duration: number; partCount: number } | null = null;
            for (const test of testsById.values()) {
              if (onlyUnseen && doneSet.has(test.id)) continue;
              const partCount = test.partCounts.get(partNumber) ?? 0;
              if (partCount === 0) continue;
              if (
                !best ||
                partCount > best.partCount ||
                (partCount === best.partCount && test.duration < best.duration)
              ) {
                best = { id: test.id, title: test.title, duration: test.duration, partCount };
              }
            }
            return best;
          };
          // Ưu tiên đề chưa làm (giữ động lực), hết đề mới gợi ý đề đã làm tốt nhất.
          recommendedTest = pickBest(true) ?? pickBest(false);
          const weightedAccuracy = stat.wTotal > 0 ? Math.round((stat.wCorrect / stat.wTotal) * 100) : 0;
          return {
            partNumber,
            accuracy: weightedAccuracy,
            answered: stat.total,
            correct: stat.correct,
            unresolvedMistakes: unresolvedByPart.get(partNumber) ?? 0,
            recommendedTest,
            suggestedTopic: suggestTopic(partNumber),
          };
        })
        .sort((a, b) => a.accuracy - b.accuracy)
        .slice(0, 3);

      return res.json({
        success: true,
        data: {
          overview: {
            totalCompleted: submittedAttempts.length,
            highestScore: myBest,
            averageScore: scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : 0,
            totalCorrectAnswers,
            totalAnswered,
            accuracy,
          },
          streak: { currentStreak, longestStreak, todayDone, weekDots },
          leaderboard,
          currentRank,
          studyPlan,
          me: me ?? { id: userId, fullName: 'Bạn' },
          recentAttempts,
          inProgress,
          weeklyProgress: last7Days,
          // Thống nhất submittedAt cho chart lịch sử (startedAt là lúc mở đề, không phải lúc tính điểm).
          scoreHistory: submittedAttempts
            .filter((attempt) => attempt.submittedAt)
            .map((attempt) => ({ date: attempt.submittedAt as Date, score: attempt.totalScore || 0 })),
        },
      });
    } catch (error: any) {
      console.error('[Student Dashboard Error]:', error);
      return res.status(500).json({ success: false, message: 'Không thể tải dashboard cá nhân.' });
    }
  },
  // NOTE: số liệu Admin nằm ở AdminController.getAdminStats (GET /api/admin/dashboard/stats).
  // Không giữ getDashboardStats ở đây để tránh 2 route /admin/dashboard chồng lấn (fallthrough giòn).
};