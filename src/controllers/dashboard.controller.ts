import { readQuestionHistory } from '../utils/question-history';
import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { Prisma } from '../generated/prisma/client';
import { blendAccuracy } from '../utils/blended-accuracy';
import { computeExamNumbers, toExamDateInputValue } from '../utils/exam-plan';
import { computeStreak, toVnDayKey, toVnDayNumber } from '../utils/streak';
import { levelForXp, vnWeekRange, xpFromCounts, XP_PRACTICE_SESSION, XP_SUBMIT_TEST } from '../utils/xp';

const standardAttempt = Prisma.sql`COALESCE(a."examSnapshot"->>'format', t."format"::text) = 'STANDARD'`;
const fullScore = Prisma.sql`
  a."section" = 'FULL' AND a."totalScore" IS NOT NULL AND ${standardAttempt}
  AND CASE WHEN jsonb_typeof(a."examSnapshot"->'questions') = 'array'
    THEN jsonb_array_length(a."examSnapshot"->'questions') = 200
    ELSE (SELECT COUNT(*) FROM "attempt_answers" aa WHERE aa."attemptId" = a."id") = 200 END
`;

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

      const [recentAttempts, inProgress, submittedAttempts, correctCount, answeredCount, skippedCount, me, dueVocabCount, sessionDates, sessionCount] = await Promise.all([
        prisma.testAttempt.findMany({
          where: { userId },
          omit: { examSnapshot: true },
        include: { test: { select: { id: true, title: true, duration: true } } },
          orderBy: { startedAt: 'desc' },
          take: 5,
        }),
        prisma.testAttempt.findMany({
          where: { userId, status: 'IN_PROGRESS' },
          omit: { examSnapshot: true },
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
        prisma.user.findUnique({ where: { id: userId }, select: { id: true, fullName: true, targetScore: true, examDate: true, leaderboardVisible: true } }),
        // Từ đến hạn ôn hôm nay (tử số cho task lộ trình ngày thi)
        prisma.vocabulary.count({ where: { userId, nextReviewDate: { lte: new Date() } } }),
        // Ngày có phiên luyện (streak mở rộng: nộp bài HOẶC luyện đều giữ streak)
        prisma.practiceSession.findMany({ where: { userId }, select: { createdAt: true } }),
        // Tổng số phiên luyện (quy XP tích lũy, không cần bảng mới)
        prisma.practiceSession.count({ where: { userId, verified: true } }),
      ]);

      // Điểm null (đề không có câu) bị loại khỏi trung bình/cao nhất thay vì kéo về 0
      const scoreRows = await prisma.$queryRaw<{ date: Date; score: number | null; listening: number | null; reading: number | null }[]>`
        SELECT a."submittedAt" AS date, CASE WHEN ${fullScore} THEN a."totalScore" END AS score,
          a."listeningScore" AS listening, a."readingScore" AS reading
        FROM "test_attempts" a JOIN "tests" t ON t."id" = a."testId"
        WHERE a."userId" = ${userId} AND a."status" = 'SUBMITTED' AND a."submittedAt" IS NOT NULL AND ${standardAttempt}
        ORDER BY a."submittedAt", a."id"
      `;
      const scores = scoreRows.flatMap(row => row.score === null ? [] : [row.score]);
      const submittedDates = submittedAttempts
        .filter((attempt) => attempt.submittedAt)
        .map((attempt) => ({ startedAt: attempt.startedAt, submittedAt: attempt.submittedAt as Date }));
      const now = new Date();
      // Chấm tròn tính cả ngày luyện (practice session) để khớp todayDone/streak;
      // trước đây chỉ đếm nộp bài nên luyện-không-thi hiện dots trống dù đã giữ lửa.
      const activeDays = new Set<number>([
        ...submittedDates.map((attempt) => toVnDayNumber(new Date(attempt.submittedAt))),
        ...sessionDates.map((s) => toVnDayNumber(new Date(s.createdAt))),
      ]);
      const last7Days = vnLast7Days(now).map(({ key, start, end }) => ({
        date: key,
        count: submittedDates.filter((attempt) => attempt.submittedAt >= start && attempt.submittedAt < end).length,
        done: activeDays.has(toVnDayNumber(start)),
      }));

      // ---- Chuỗi ngày học liên tục (Streak, logic dùng chung với trang Huy hiệu) ----
      // Gộp ngày nộp bài + ngày có phiên luyện (cùng ngày chỉ tính 1).
      const { currentStreak, longestStreak, todayDone } = computeStreak(
        submittedDates.map((a) => ({ ...a, status: 'SUBMITTED' as const })),
        now,
        sessionDates.map((s) => toVnDayNumber(new Date(s.createdAt))),
      );

      // 7 chấm tròn cho UI (6 ngày trước + hôm nay), khớp weeklyProgress.
      const weekDots = last7Days.map((d) => ({ date: d.date, done: d.done }));

      // ---- Bảng xếp hạng mini (Top 5 toàn site) ----
      // Xếp theo điểm cao nhất, phụ theo số bài đã nộp. Chỉ tính học viên STUDENT.
      type LeaderRow = { userId: string; fullName: string; highestScore: number; totalCompleted: number; rank: number };
      const topRows = await prisma.$queryRaw<LeaderRow[]>`
        WITH scores AS (SELECT u."id" AS "userId", u."fullName" AS "fullName",
               MAX(a."totalScore")::int AS "highestScore",
               COUNT(a."id")::int AS "totalCompleted"
        FROM "users" u
        JOIN "test_attempts" a ON a."userId" = u."id"
        JOIN "tests" t ON t."id" = a."testId"
        WHERE a."status" = 'SUBMITTED' AND ${fullScore}
          AND u."role" = 'STUDENT' AND u."isActive" = true AND u."leaderboardVisible" = true
        GROUP BY u."id", u."fullName"), ranked AS (
          SELECT *, ROW_NUMBER() OVER (ORDER BY "highestScore" DESC, "totalCompleted" DESC, "userId")::int AS rank FROM scores
        )
        SELECT * FROM ranked WHERE rank <= 5 OR "userId" = ${userId} ORDER BY rank;
      `;
      const leaderboard = topRows.filter(row => row.rank <= 5).map((row) => ({
        rank: row.rank,
        userId: row.userId,
        fullName: row.fullName,
        highestScore: Number(row.highestScore) || 0,
        totalCompleted: Number(row.totalCompleted) || 0,
        isMe: row.userId === userId,
      }));

      // Hạng của học viên hiện tại (đếm số người có max điểm cao hơn).
      const myBest = scores.length ? Math.max(...scores) : 0;
      const currentRank = topRows.find(row => row.userId === userId)?.rank ?? null;

      // ---- XP + cấp độ + BXH tuần (tính từ dữ liệu sẵn có, không bảng mới) ----
      const week = vnWeekRange(now);
      type WeekRow = { userId: string; fullName: string; tests: number; sessions: number };
      const [weekTests, weekSessions] = await Promise.all([
        prisma.$queryRaw<Array<{ userId: string; fullName: string; tests: number }>>`
          SELECT u."id" AS "userId", u."fullName" AS "fullName", COUNT(a."id")::int AS "tests"
          FROM "users" u
          JOIN "test_attempts" a ON a."userId" = u."id"
          WHERE a."status" = 'SUBMITTED' AND a."submittedAt" >= ${week.start} AND a."submittedAt" < ${week.end}
            AND u."role" = 'STUDENT' AND u."isActive" = true AND u."leaderboardVisible" = true
          GROUP BY u."id", u."fullName";`,
        prisma.$queryRaw<Array<{ userId: string; fullName: string; sessions: number }>>`
          SELECT u."id" AS "userId", u."fullName" AS "fullName", COUNT(s."id")::int AS "sessions"
          FROM "users" u
          JOIN "practice_sessions" s ON s."userId" = u."id"
          WHERE s."verified" AND s."createdAt" >= ${week.start} AND s."createdAt" < ${week.end}
            AND u."role" = 'STUDENT' AND u."isActive" = true AND u."leaderboardVisible" = true
          GROUP BY u."id", u."fullName";`,
      ]);
      const weekMap = new Map<string, WeekRow>();
      for (const r of weekTests) {
        weekMap.set(r.userId, { userId: r.userId, fullName: r.fullName, tests: Number(r.tests) || 0, sessions: 0 });
      }
      for (const r of weekSessions) {
        const e = weekMap.get(r.userId) ?? { userId: r.userId, fullName: r.fullName, tests: 0, sessions: 0 };
        e.sessions = Number(r.sessions) || 0;
        weekMap.set(r.userId, e);
      }
      const weeklyBoard = [...weekMap.values()]
        .map((e) => ({ ...e, weekXp: e.tests * XP_SUBMIT_TEST + e.sessions * XP_PRACTICE_SESSION }))
        .sort((a, b) => b.weekXp - a.weekXp || b.tests - a.tests)
        .slice(0, 10)
        .map((e, i) => ({ ...e, rank: i + 1, isMe: e.userId === userId }));
      const myWeekXp = submittedDates.filter(({ submittedAt }) => submittedAt >= week.start && submittedAt < week.end).length * XP_SUBMIT_TEST
        + await prisma.practiceSession.count({ where: { userId, verified: true, createdAt: { gte: week.start, lt: week.end } } }) * XP_PRACTICE_SESSION;
      const myWeekRank = myWeekXp > 0 ? weeklyBoard.findIndex((e) => e.isMe) + 1 || null : null;
      const totalXp = xpFromCounts(submittedAttempts.length, sessionCount);
      const xp = { total: totalXp, week: myWeekXp, ...levelForXp(totalXp) };

      const totalCorrectAnswers = correctCount;
      const totalAnswered = answeredCount;
      const accuracy = totalAnswered ? Math.round((totalCorrectAnswers / totalAnswered) * 100) : 0;

      // ---- Lộ trình ôn hôm nay: 3 Part yếu nhất + đề phù hợp nhất cho mỗi Part ----
      // Tín hiệu: accuracy theo Part từ mọi lượt đã nộp (cần >= 3 câu mới đủ tin).
      // Mỗi câu chỉ tính 1 lần (kết quả gần nhất — dedup), accuracy có decay recency:
      // đáp án mới trọng số cao hơn để Part mới sa sút không bị lịch sử cũ kéo lên.
      // Đề gợi ý: đề PUBLISHED có nhiều câu thuộc Part đó nhất, ưu tiên đề chưa làm.
      const [planAnswers, planLinks, myWords, topicWords, attachments, doneTestIds, sessionRows] = await Promise.all([
        readQuestionHistory(userId),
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
        // Phiên luyện có Part để cộng accuracy studyPlan (trọng số SESSION_WEIGHT).
        prisma.practiceSession.findMany({
          where: { userId, verified: true, partNumber: { not: null } },
          select: { partNumber: true, total: true, correct: true },
        }),
      ]);
      const doneSet = new Set(doneTestIds.map((r) => r.testId));

      const partStats = new Map<number, { correct: number; total: number; wCorrect: number; wTotal: number }>();
      const unresolvedByPart = new Map<number, number>();
      // planAnswers đã xếp mới-nhất-trước: index càng nhỏ càng mới -> trọng số decay 0.97^index.
      planAnswers.forEach((ans, idx) => {
        const part = ans.partNumber;
        const weight = Math.pow(0.97, idx);
        const stat = partStats.get(part) ?? { correct: 0, total: 0, wCorrect: 0, wTotal: 0 };
        stat.total += 1;
        stat.wTotal += weight;
        if (ans.isCorrect) {
          stat.correct += 1;
          stat.wCorrect += weight;
        }
        partStats.set(part, stat);
        if (ans.wrongCount > 0 && !ans.resolved) unresolvedByPart.set(part, (unresolvedByPart.get(part) ?? 0) + 1);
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
      // Phiên luyện gom theo Part để cộng vào accuracy (cùng trọng số với analytics).
      const sessByPart = new Map<number, { correct: number; total: number }>();
      for (const s of sessionRows) {
        if (s.partNumber === null) continue;
        const e = sessByPart.get(s.partNumber) ?? { correct: 0, total: 0 };
        e.correct += s.correct;
        e.total += s.total;
        sessByPart.set(s.partNumber, e);
      }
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
          // Accuracy decay theo recency + cộng phiên luyện (trọng số SESSION_WEIGHT).
          const sess = sessByPart.get(partNumber) ?? { correct: 0, total: 0 };
          const blended = blendAccuracy(stat.wCorrect, stat.wTotal, sess.correct, sess.total);
          return {
            partNumber,
            accuracy: blended.percentage,
            answered: stat.total,
            correct: stat.correct,
            practiced: sess.total,
            unresolvedMistakes: unresolvedByPart.get(partNumber) ?? 0,
            recommendedTest,
            suggestedTopic: suggestTopic(partNumber),
          };
        })
        .sort((a, b) => a.accuracy - b.accuracy)
        .slice(0, 3);

      // ---- Lộ trình theo ngày thi (Phase 4, chỉ hiển thị) ----
      // Tái dùng studyPlan (Part yếu + đề gợi ý) + dueVocabCount + câu sai chưa vững.
      // Không thêm query nặng: mọi số liệu đã có sẵn ở trên.
      const examDate = me?.examDate ?? null;
      const examTarget = me?.targetScore ?? 700;
      const examNumbers = computeExamNumbers(examDate, examTarget, myBest, now);
      const unresolvedTotal = studyPlan.reduce((sum, item) => sum + item.unresolvedMistakes, 0);
      const weakest = studyPlan[0];
      type ExamTask = { id: string; title: string; detail: string; to: string; cta: string };
      const examTasks: ExamTask[] = [];
      if (examDate) {
        if (weakest) {
          examTasks.push({
            id: 'weak-part',
            title: `Luyện Part ${weakest.partNumber} — Part yếu nhất`,
            detail: `Đúng ${weakest.correct}/${weakest.answered} (${weakest.accuracy}%)` +
              (weakest.unresolvedMistakes > 0 ? ` • ${weakest.unresolvedMistakes} câu cần ôn` : ''),
            to: weakest.recommendedTest ? `/tests/${weakest.recommendedTest.id}/room` : '/practice',
            cta: weakest.recommendedTest ? 'Vào đề gợi ý' : 'Luyện Part',
          });
        } else {
          examTasks.push({
            id: 'first-test',
            title: 'Làm 1 đề để đo trình độ',
            detail: 'Xong 1 bài, hệ thống sẽ chia việc theo điểm yếu của bạn',
            to: '/tests',
            cta: 'Chọn đề',
          });
        }
        if (dueVocabCount > 0) {
          examTasks.push({
            id: 'due-vocab',
            title: `Ôn ${dueVocabCount} từ đến hạn`,
            detail: `Chỉ tiêu hôm nay: ${examNumbers.dailyVocabs} từ`,
            to: '/vocab',
            cta: 'Ôn từ',
          });
        }
        if (unresolvedTotal > 0) {
          examTasks.push({
            id: 'mistakes',
            title: `Ôn ${unresolvedTotal} câu sai chưa vững`,
            detail: `Chỉ tiêu hôm nay: ${examNumbers.dailyQuestions} câu`,
            to: '/mistakes',
            cta: 'Ôn câu sai',
          });
        }
      }
      const examPlan = {
        examDate: examDate ? toExamDateInputValue(new Date(examDate)) : null,
        targetScore: examTarget,
        bestScore: myBest,
        ...examNumbers,
        dueVocabCount,
        unresolvedTotal,
        tasks: examTasks,
      };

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
          xp,
          weeklyBoard,
          myWeekRank,
          studyPlan,
          examPlan,
          me: me ?? { id: userId, fullName: 'Bạn' },
          recentAttempts,
          inProgress,
          weeklyProgress: last7Days,
          // Thống nhất submittedAt cho chart lịch sử; loại điểm null (đề 0 câu)
          // để khỏi vẽ thành 0 điểm oan.
          scoreHistory: scoreRows.flatMap(row => row.score === null ? [] : [{ date: row.date, score: row.score }]),
          skills: {
            listening: scoreRows.flatMap(row => row.listening === null ? [] : [{ date: row.date, score: row.listening }]),
            reading: scoreRows.flatMap(row => row.reading === null ? [] : [{ date: row.date, score: row.reading }]),
          },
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
