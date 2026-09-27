import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';
import { AttemptStatus, Prisma } from '@prisma/client';
import { calculateSectionScores } from '../utils/scoring';
import {
  CHEAT_FLAG_THRESHOLD,
  CHEAT_FORCE_SUBMIT_THRESHOLD,
  SUBMIT_GRACE_SEC,
  mergeCheatCount,
  resolveDeadline,
  serverTimeRemaining,
} from '../utils/attempt-timing';
import { MAX_ANSWERS_PER_SYNC, isListeningPart, normalizeOption } from '../utils/exam-validation';
import { STANDARD_LISTENING_MIN } from '../utils/toeic-standard';
import { resolveListeningDeadline } from '../utils/toeic-standard';

const UPSERT_CHUNK = 50;

function fail(res: Response, log: unknown, message = 'Không thể xử lý yêu cầu lúc này.'): void {
  console.error(log);
  res.status(500).json({ success: false, message });
}

/** Payload đề thi cho phòng thi: có đáp án autosave, KHÔNG có correctAnswer/explanation/transcript. */
async function buildExamPayload(testId: string, savedAnswers: Array<{ questionId: string; selectedOption: string | null }>) {
  const links = await prisma.testQuestion.findMany({
    where: { testId },
    orderBy: { orderIndex: 'asc' },
    include: {
      question: {
        select: {
          id: true,
          questionText: true,
          options: true,
          partNumber: true,
          difficulty: true,
          groupId: true,
          group: { select: { audioUrl: true, imageUrl: true, passageText: true } },
        },
      },
    },
  });
  return {
    questions: links.map((link) => link.question),
    answers: savedAnswers,
  };
}

type NormalizedAnswer = { questionId: string; selectedOption: string | null };

/**
 * Chuẩn hóa + lọc đáp án client gửi:
 * - selectedOption về A-D (trim/uppercase), null nếu bỏ trống
 * - chữ cái lạ -> 400 (chặn pollute DB)
 * - questionId không thuộc đề -> lặng lẽ bỏ (đề có thể bị admin sửa giữa giờ thi; không được chặn sync/submit vì đó)
 */
function normalizeAnswerInput(
  raw: unknown,
  validQuestionIds: Set<string>,
): { ok: true; answers: NormalizedAnswer[] } | { ok: false; message: string } {
  if (raw === undefined) return { ok: true, answers: [] };
  if (!Array.isArray(raw)) return { ok: false, message: 'answers phải là mảng.' };
  if (raw.length > MAX_ANSWERS_PER_SYNC) {
    return { ok: false, message: `Tối đa ${MAX_ANSWERS_PER_SYNC} đáp án mỗi lần gửi.` };
  }
  const answers: NormalizedAnswer[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') return { ok: false, message: 'Mỗi đáp án phải là {questionId, selectedOption}.' };
    const { questionId, selectedOption } = item as { questionId?: unknown; selectedOption?: unknown };
    if (typeof questionId !== 'string' || !questionId) {
      return { ok: false, message: 'Mỗi đáp án cần questionId hợp lệ.' };
    }
    if (!validQuestionIds.has(questionId)) continue; // câu không còn trong đề -> bỏ, vẫn chấm phần còn lại
    if (selectedOption === null || selectedOption === undefined || selectedOption === '') {
      if (!seen.has(questionId)) {
        seen.add(questionId);
        answers.push({ questionId, selectedOption: null });
      }
      continue;
    }
    const letter = normalizeOption(selectedOption);
    if (!letter) return { ok: false, message: 'selectedOption chỉ nhận A, B, C, D.' };
    if (!seen.has(questionId)) {
      seen.add(questionId);
      answers.push({ questionId, selectedOption: letter });
    }
  }
  return { ok: true, answers };
}

/**
 * De STANDARD chia gio nhu thi that: het 45 phut phan Nghe thi khoa dap an Part 1-4.
 * Dap an Nghe da autosave truoc moc khoa van giu; chi chan thay doi moi sau moc khoa.
 */
function isListeningLocked(
  attempt: { startedAt: Date; listeningDeadlineAt: Date | null },
  testFormat: string,
  now: Date = new Date(),
): boolean {
  if (testFormat !== 'STANDARD') return false;
  return now.getTime() > resolveListeningDeadline(attempt).getTime();
}

/** Moc het gio Nghe cho de STANDARD (startedAt + 45 phut). */
function standardListeningDeadline(startedAt: Date): Date {
  return new Date(startedAt.getTime() + STANDARD_LISTENING_MIN * 60 * 1000);
}

async function chunkedUpserts(
  tx: Prisma.TransactionClient,
  attemptId: string,
  rows: Array<{ questionId: string; selectedOption: string | null; isCorrect?: boolean | null }>,
  withCorrectness: boolean,
): Promise<void> {
  for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
    const chunk = rows.slice(i, i + UPSERT_CHUNK);
    await Promise.all(chunk.map((row) =>
      tx.attemptAnswer.upsert({
        where: { attemptId_questionId: { attemptId, questionId: row.questionId } },
        update: withCorrectness
          ? { selectedOption: row.selectedOption, isCorrect: row.isCorrect ?? null }
          : { selectedOption: row.selectedOption },
        create: {
          attemptId,
          questionId: row.questionId,
          selectedOption: row.selectedOption,
          ...(withCorrectness ? { isCorrect: row.isCorrect ?? null } : {}),
        },
      }),
    ));
  }
}

export const TestAttemptController = {
  startTest: async (req: Request, res: Response): Promise<void> => {
    try {
      const { testId } = req.body as { testId?: unknown };

      const userId = req.user?.id;

      if (!userId) {
        res.status(401).json({ success: false, message: 'Không xác định được danh tính người dùng!' });
        return;
      }

      if (typeof testId !== 'string' || testId.trim().length === 0) {
        res.status(400).json({ success: false, message: 'Thiếu testId!' });
        return;
      }

      // findFirst vì cần lọc theo (id + status); findUnique chỉ nhận unique field sẽ crash 500.
      const test = await prisma.test.findFirst({ where: { id: testId.trim(), status: 'PUBLISHED' } });
      if (!test) {
        res.status(404).json({ success: false, message: 'Không tìm thấy đề thi' });
        return;
      }

      const activeAttempts = await prisma.testAttempt.findMany({
        where: { userId, status: AttemptStatus.IN_PROGRESS },
        include: { test: { select: { duration: true } }, answers: { select: { questionId: true, selectedOption: true } } },
        orderBy: { startedAt: 'desc' },
      });
      const now = new Date();
      // Chi flip ABANDONED khi qua ca an han nop (SUBMIT_GRACE_SEC): trong an han
      // submit van chap nhan isLate, flip som se giet quyen nop muon cua hoc vien.
      const isExpired = (item: { startedAt: Date; deadlineAt: Date | null; test: { duration: number } }) =>
        serverTimeRemaining(resolveDeadline(item, item.test.duration * 60), now) < -SUBMIT_GRACE_SEC;
      const expiredAttempts = activeAttempts.filter(isExpired);
      if (expiredAttempts.length) {
        await prisma.testAttempt.updateMany({
          where: { id: { in: expiredAttempts.map((item) => item.id) } },
          data: { status: AttemptStatus.ABANDONED, timeRemaining: 0 },
        });
      }
      const existingAttempt = activeAttempts.find((item) => item.testId === String(testId) && !expiredAttempts.some((expired) => expired.id === item.id));

      if (existingAttempt) {
        // Backfill deadlineAt cho lượt tạo trước khi có cột này.
        let deadline = existingAttempt.deadlineAt ? new Date(existingAttempt.deadlineAt) : null;
        if (!deadline) {
          deadline = new Date(existingAttempt.startedAt.getTime() + existingAttempt.test.duration * 60 * 1000);
          await prisma.testAttempt.update({ where: { id: existingAttempt.id }, data: { deadlineAt: deadline } });
        }
        // Backfill moc het gio Nghe cho de STANDARD (luot cu chua co cot).
        const resumeIsStandard = test.format === 'STANDARD';
        let listeningDeadline: Date | null = null;
        if (resumeIsStandard) {
          listeningDeadline = existingAttempt.listeningDeadlineAt
            ? new Date(existingAttempt.listeningDeadlineAt)
            : standardListeningDeadline(existingAttempt.startedAt);
          if (!existingAttempt.listeningDeadlineAt) {
            await prisma.testAttempt.update({ where: { id: existingAttempt.id }, data: { listeningDeadlineAt: listeningDeadline } });
          }
        }
        const serverRemaining = Math.max(0, serverTimeRemaining(deadline, now));
        await prisma.testAttempt.update({ where: { id: existingAttempt.id }, data: { timeRemaining: serverRemaining } });
        const exam = await buildExamPayload(existingAttempt.testId, existingAttempt.answers);
        res.status(200).json({
          success: true,
          data: {
            id: existingAttempt.id,
            timeRemaining: serverRemaining,
            deadlineAt: deadline.toISOString(),
            listeningDeadlineAt: listeningDeadline ? listeningDeadline.toISOString() : null,
            listeningLocked: resumeIsStandard && isListeningLocked(existingAttempt, test.format, now),
            serverTime: now.toISOString(),
            cheatWarningCount: existingAttempt.cheatWarningCount,
            answers: existingAttempt.answers,
            resumed: true,
            test: { id: test.id, title: test.title, duration: test.duration, format: test.format, ...exam },
          },
        });
        return;
      }

      // Đề rỗng thì không cho bắt đầu (publish đã yêu cầu >=1 câu, đây là lưới phòng thủ cho đề cũ)
      const questionCount = await prisma.testQuestion.count({ where: { testId: test.id } });
      if (questionCount === 0) {
        res.status(400).json({ success: false, message: 'Đề thi chưa có câu hỏi.' });
        return;
      }

      const durationSec = test.duration * 60;
      const deadlineAt = new Date(Date.now() + durationSec * 1000);
      const isStandard = test.format === 'STANDARD';
      const listeningDeadlineAt = isStandard ? standardListeningDeadline(new Date()) : null;
      let attempt;
      try {
        attempt = await prisma.testAttempt.create({
          data: {
            test: { connect: { id: String(testId) } },
            user: { connect: { id: userId } },
            timeRemaining: durationSec,
            deadlineAt,
            listeningDeadlineAt,
            status: 'IN_PROGRESS'
          }
        });
      } catch (e: any) {
        // Race 2 tab bấm start cùng lúc: partial unique index chặn lượt thứ 2 -> resume lượt thắng
        if (e?.code === 'P2002') {
          const winner = await prisma.testAttempt.findFirst({
            where: { userId, testId: test.id, status: AttemptStatus.IN_PROGRESS },
            include: { answers: { select: { questionId: true, selectedOption: true } } },
          });
          if (winner) {
            const winnerDeadline = winner.deadlineAt ? new Date(winner.deadlineAt) : deadlineAt;
            const winnerListening = isStandard
              ? (winner.listeningDeadlineAt ? new Date(winner.listeningDeadlineAt) : standardListeningDeadline(winner.startedAt))
              : null;
            const exam = await buildExamPayload(winner.testId, winner.answers);
            res.status(200).json({
              success: true,
              data: {
                id: winner.id,
                timeRemaining: Math.max(0, serverTimeRemaining(winnerDeadline)),
                deadlineAt: winnerDeadline.toISOString(),
                listeningDeadlineAt: winnerListening ? winnerListening.toISOString() : null,
                listeningLocked: isStandard && isListeningLocked(winner, test.format),
                serverTime: new Date().toISOString(),
                cheatWarningCount: winner.cheatWarningCount,
                answers: winner.answers,
                resumed: true,
                test: { id: test.id, title: test.title, duration: test.duration, format: test.format, ...exam },
              },
            });
            return;
          }
        }
        throw e;
      }
      const exam = await buildExamPayload(test.id, []);

      res.status(200).json({
        success: true,
        data: {
          id: attempt.id,
          timeRemaining: durationSec,
          deadlineAt: deadlineAt.toISOString(),
          listeningDeadlineAt: listeningDeadlineAt ? listeningDeadlineAt.toISOString() : null,
          listeningLocked: false,
          serverTime: new Date().toISOString(),
          cheatWarningCount: 0,
          answers: [],
          resumed: false,
          test: { id: test.id, title: test.title, duration: test.duration, format: test.format, ...exam },
        },
      });
    } catch (e: any) {
      fail(res, `Lỗi startTest: ${e?.message}`);
    }
  },

  syncAttempt: async (req: Request, res: Response): Promise<void> => {
    try {
      const attemptId = req.params.attemptId as string;
      const { cheatWarningCount, answers } = req.body as {
        cheatWarningCount?: unknown;
        answers?: { questionId: string; selectedOption?: string | null }[];
      };
      const userId = req.user?.id;
      // Gộp id+userId trong 1 query: vừa fix oracle 403/404, vừa không crash như findUnique + status
      const attempt = await prisma.testAttempt.findFirst({
        where: { id: attemptId, userId },
        include: { test: { select: { duration: true, format: true } } },
      });
      if (!attempt) { res.status(404).json({ success: false, message: 'Không tìm thấy lượt làm bài' }); return; }
      if (attempt.status !== AttemptStatus.IN_PROGRESS) { res.status(409).json({ success: false, message: 'Lượt làm bài không còn hoạt động' }); return; }

      // Đồng hồ server là nguồn sự thật: hết giờ thì KHÔNG persist đáp án gửi muộn (bỏ qua timeRemaining client).
      const deadline = resolveDeadline(attempt, attempt.test.duration * 60);
      const serverRemaining = serverTimeRemaining(deadline);
      if (serverRemaining <= 0) {
        await prisma.testAttempt.update({
          where: { id: attemptId },
          data: { timeRemaining: 0 },
        });
        res.status(409).json({
          success: false,
          message: 'Bài thi đã hết giờ (tính theo giờ server)',
          expired: true,
          serverRemaining: 0,
          deadlineAt: deadline.toISOString(),
        });
        return;
      }

      const mergedCheat = mergeCheatCount(attempt.cheatWarningCount, cheatWarningCount);

      const linkRows = await prisma.testQuestion.findMany({
        where: { testId: attempt.testId },
        select: { questionId: true },
      });
      const validIds = new Set(linkRows.map((row) => row.questionId));
      const normalized = normalizeAnswerInput(answers, validIds);
      if (!normalized.ok) { res.status(400).json({ success: false, message: normalized.message }); return; }

      // De STANDARD: qua moc 45 phut thi dap an Part 1-4 bi khoa (dap an Nghe da luu truoc do van giu).
      const locked = isListeningLocked(attempt, attempt.test.format);
      let syncable = normalized.answers;
      if (locked && syncable.length) {
        const partRows = await prisma.question.findMany({
          where: { id: { in: syncable.map((a) => a.questionId) } },
          select: { id: true, partNumber: true },
        });
        const readingIds = new Set(partRows.filter((q) => !isListeningPart(q.partNumber)).map((q) => q.id));
        syncable = syncable.filter((a) => readingIds.has(a.questionId));
      }

      await prisma.$transaction(async (tx) => {
        await tx.testAttempt.update({
          where: { id: attemptId },
          data: {
            timeRemaining: Math.max(0, serverRemaining),
            cheatWarningCount: mergedCheat,
          },
        });
        await chunkedUpserts(tx, attemptId, syncable, false);
      });

      res.status(200).json({
        success: true,
        message: locked ? 'Đã hết giờ phần Nghe, chỉ còn lưu đáp án phần Đọc.' : 'Synced',
        serverRemaining,
        deadlineAt: deadline.toISOString(),
        listeningLocked: locked,
        // Đạt ngưỡng cheat -> FE tự nộp bài ngay thay vì chờ hết giờ.
        forceSubmit: mergedCheat >= CHEAT_FORCE_SUBMIT_THRESHOLD,
      });
    } catch (e: any) {
      fail(res, `Lỗi syncAttempt: ${e?.message}`);
    }
  },

  submitTest: async (req: Request, res: Response): Promise<void> => {
    try {
      const attemptId = req.params.attemptId as string;
      const { answers, cheatCount: cheatCountBody, cheatWarningCount: cheatWarningBody } = req.body as {
        answers?: { questionId: unknown; selectedOption?: unknown }[];
        cheatCount?: unknown;
        cheatWarningCount?: unknown;
      };
      // Nhận cả 2 key (sync dùng cheatWarningCount, client cũ dùng cheatCount); mergeCheatCount chỉ tăng, không giảm.
      const cheatCount = cheatCountBody ?? cheatWarningBody;

      const userId = req.user?.id;
      // findFirst gộp id+userId: attacker không phân biệt được attempt của người khác vs không tồn tại
      const attempt = await prisma.testAttempt.findFirst({
        where: { id: attemptId, userId },
        include: { test: { select: { duration: true, format: true } } },
      });
      if (!attempt) { res.status(404).json({ success: false, message: 'Không tìm thấy lượt làm bài' }); return; }

      // Idempotent: double-click / auto-submit race gửi 2 lần -> lần 2 trả kết quả đã chốt, không chấm lại
      if (attempt.status === 'SUBMITTED') {
        res.status(200).json({
          success: true,
          message: 'Bài thi này đã được nộp trước đó rồi!',
          data: {
            listeningScore: attempt.listeningScore,
            readingScore: attempt.readingScore,
            totalScore: attempt.totalScore,
            cheatCount: attempt.cheatWarningCount,
            cheatFlagged: attempt.cheatWarningCount >= CHEAT_FLAG_THRESHOLD,
            isLate: attempt.isLate,
            alreadySubmitted: true,
          },
        });
        return;
      }
      if (attempt.status === 'ABANDONED') {
        res.status(409).json({ success: false, message: 'Lượt làm bài đã bị hủy (hết giờ hoặc vi phạm).', expired: true });
        return;
      }

      // Chốt giờ nộp bằng đồng hồ server. Quá grace thì đóng lượt, không cho nộp muộn.
      const deadline = resolveDeadline(attempt, attempt.test.duration * 60);
      const serverRemaining = serverTimeRemaining(deadline);
      const mergedCheat = mergeCheatCount(attempt.cheatWarningCount, cheatCount);
      const isLate = serverRemaining < 0;
      if (serverRemaining < -SUBMIT_GRACE_SEC) {
        await prisma.testAttempt.update({
          where: { id: attemptId },
          data: { status: AttemptStatus.ABANDONED, timeRemaining: 0, cheatWarningCount: mergedCheat },
        });
        res.status(410).json({
          success: false,
          message: 'Đã quá hạn nộp bài (tính theo giờ server). Lượt thi đã bị hủy.',
          expired: true,
        });
        return;
      }

      const correctQuestions = await prisma.testQuestion.findMany({
        where: { testId: attempt.testId },
        include: { question: true }
      });
      const validIds = new Set(correctQuestions.map(({ question }) => question.id));
      const normalized = normalizeAnswerInput(answers, validIds);
      if (!normalized.ok) { res.status(400).json({ success: false, message: normalized.message }); return; }

      // De STANDARD qua moc 45 phut: dap an Nghe gui kem bi loai (diem Nghe lay tu autosave truoc moc khoa).
      const submitLocked = isListeningLocked(attempt, attempt.test.format);
      let submittable = normalized.answers;
      if (submitLocked && submittable.length) {
        const readingIds = new Set(
          correctQuestions.filter(({ question }) => !isListeningPart(question.partNumber)).map(({ question }) => question.id),
        );
        submittable = submittable.filter((a) => readingIds.has(a.questionId));
      }

      // Gộp đáp án autosave (sync) với bài nộp: body đè lên autosave theo từng câu.
      // Mạng rớt/FE gửi thiếu không còn làm mất điểm oan; attacker gửi answers=[] cũng không xóa được công sức.
      const stored = await prisma.attemptAnswer.findMany({
        where: { attemptId },
        select: { questionId: true, selectedOption: true },
      });
      const merged = new Map<string, string | null>();
      for (const row of stored) {
        if (validIds.has(row.questionId)) merged.set(row.questionId, row.selectedOption);
      }
      for (const ans of submittable) merged.set(ans.questionId, ans.selectedOption);

      let listeningCorrect = 0;
      let readingCorrect = 0;
      const partAnalytics: Record<string, { correct: number; total: number }> = {};

      const answerRows = correctQuestions.map(({ question }) => {
        const selectedOption = merged.get(question.id) ?? null;
        const isCorrect = selectedOption !== null && selectedOption === question.correctAnswer;
        // Dữ liệu mới luôn có partNumber 1-7 (validate lúc tạo); part lạ của đề cũ xếp vào Reading để không mất điểm
        const section = isListeningPart(question.partNumber) ? 'listening' : 'reading';
        const part = `Part ${question.partNumber}`;
        if (!partAnalytics[part]) partAnalytics[part] = { correct: 0, total: 0 };
        partAnalytics[part].total += 1;
        if (isCorrect) {
          partAnalytics[part].correct += 1;
          if (section === 'listening') listeningCorrect += 1;
          else readingCorrect += 1;
        }
        return { attemptId, questionId: question.id, selectedOption, isCorrect };
      });

      const listeningTotal = correctQuestions.filter(({ question }) => isListeningPart(question.partNumber)).length;
      const readingTotal = correctQuestions.length - listeningTotal;
      const { listeningScore, readingScore, totalScore } = calculateSectionScores(
        listeningCorrect,
        listeningTotal,
        readingCorrect,
        readingTotal,
      );

      // CAS: chỉ lượt còn IN_PROGRESS mới được chốt. Race double-submit -> 1 thắng, 1 nhận kết quả đã chốt.
      try {
        await prisma.$transaction(async (tx) => {
          await chunkedUpserts(tx, attemptId, answerRows, true);
          const guard = await tx.testAttempt.updateMany({
            where: { id: attemptId, status: AttemptStatus.IN_PROGRESS },
            data: {
              status: AttemptStatus.SUBMITTED,
              submittedAt: new Date(),
              timeRemaining: Math.max(0, serverRemaining),
              cheatWarningCount: mergedCheat,
              isLate,
              listeningScore,
              readingScore,
              totalScore,
              skillAnalytics: partAnalytics,
            },
          });
          if (guard.count === 0) throw new Error('SUBMIT_RACE_LOST');
        });
      } catch (txError: any) {
        if (txError?.message === 'SUBMIT_RACE_LOST') {
          const current = await prisma.testAttempt.findUnique({
            where: { id: attemptId },
            select: { status: true, listeningScore: true, readingScore: true, totalScore: true, cheatWarningCount: true, isLate: true },
          });
          if (current?.status === 'SUBMITTED') {
            res.status(200).json({
              success: true,
              message: 'Bài thi này đã được nộp trước đó rồi!',
              data: {
                listeningScore: current.listeningScore,
                readingScore: current.readingScore,
                totalScore: current.totalScore,
                cheatCount: current.cheatWarningCount,
                cheatFlagged: current.cheatWarningCount >= CHEAT_FLAG_THRESHOLD,
                isLate: current.isLate,
                alreadySubmitted: true,
              },
            });
            return;
          }
          res.status(409).json({ success: false, message: 'Lượt làm bài không còn hoạt động' });
          return;
        }
        throw txError;
      }

      res.status(200).json({
        success: true,
        message: isLate ? 'Nộp bài thành công (muộn trong thời gian ân hạn)' : 'Nộp bài thành công',
        data: {
          listeningCorrect, readingCorrect, listeningScore, readingScore, totalScore,
          cheatCount: mergedCheat,
          cheatFlagged: mergedCheat >= CHEAT_FLAG_THRESHOLD,
          isLate,
          listeningLocked: submitLocked,
          serverRemaining: Math.max(0, serverRemaining),
        }
      });
    } catch (error: any) {
      fail(res, `Lỗi submitTest: ${error?.message}`);
    }
  },

  getAttemptReview: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const attemptId = req.params.attemptId as string;
      const userId = req.user?.id;
      const isAdmin = req.user?.role === 'ADMIN';

      // Học viên chỉ thấy lượt của mình (404 chung, không oracle); admin xem được mọi lượt để hỗ trợ
      const attempt = isAdmin
        ? await prisma.testAttempt.findUnique({ where: { id: attemptId } })
        : await prisma.testAttempt.findFirst({ where: { id: attemptId, userId } });

      if (!attempt) {
        res.status(404).json({ success: false, message: 'Không tìm thấy lượt làm bài' });
        return;
      }

      if (attempt.status === 'ABANDONED') {
        res.status(403).json({ success: false, message: 'Lượt làm bài đã bị hủy nên không thể xem lại.' });
        return;
      }
      if (attempt.status !== 'SUBMITTED') {
        res.status(403).json({ success: false, message: 'Chưa nộp bài không được xem giải thích!' });
        return;
      }

      const [attemptAnswers, links] = await Promise.all([
        prisma.attemptAnswer.findMany({
          where: { attemptId: attemptId },
          include: {
            question: {
              include: {
                group: true,
                vocabLinks: { include: { word: { select: { id: true, word: true, meaning: true, example: true } } } },
              }
            }
          }
        }),
        prisma.testQuestion.findMany({
          where: { testId: attempt.testId },
          select: { questionId: true, orderIndex: true },
        }),
      ]);
      const order = new Map(links.map((link) => [link.questionId, link.orderIndex]));
      attemptAnswers.sort((a, b) => (order.get(a.questionId) ?? 0) - (order.get(b.questionId) ?? 0));

      const reviewData = {
        listeningScore: attempt.listeningScore,
        readingScore: attempt.readingScore,
        totalScore: attempt.totalScore,
        cheatCount: attempt.cheatWarningCount,
        isLate: attempt.isLate,
        details: attemptAnswers.map(ans => {
          const q = ans.question;
          // Dùng isCorrect đã chốt lúc nộp (admin sửa đáp án sau nộp không làm lệch điểm đã lưu)
          const isCorrect = ans.isCorrect ?? (ans.selectedOption === q.correctAnswer);
          return {
            questionId: q.id,
            questionText: q.questionText,
            options: q.options,
            selectedOption: ans.selectedOption,
            correctAnswer: q.correctAnswer,
            isCorrect,
            explanation: q.explanation,
            partNumber: q.partNumber,
            audioUrl: q.group?.audioUrl,
            passageText: q.group?.passageText,
            imageUrl: q.group?.imageUrl,
            vocabWords: (q.vocabLinks || []).map((link: any) => link.word),
          };
        })
      };

      res.status(200).json({ success: true, data: reviewData });
    } catch (error: any) {
      fail(res, `Lỗi getAttemptReview: ${error?.message}`);
    }
  },

  getMyHistory: async (req: Request, res: Response): Promise<void> => {
    try {
      const userId = req.user?.id;

      if (!userId) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }

      const { status, from, to, minScore, maxScore, testId, page, limit } = req.query;
      const where: Prisma.TestAttemptWhereInput = { userId };
      if (status === 'IN_PROGRESS' || status === 'SUBMITTED' || status === 'ABANDONED') {
        where.status = status;
      }
      // Validate filter số/ngày: giá trị rác trả 400 thay vì NaN/Invalid Date gây 500 Prisma.
      if ((minScore !== undefined && minScore !== '') || (maxScore !== undefined && maxScore !== '')) {
        where.totalScore = {};
      }
      if (minScore !== undefined && minScore !== '') {
        const min = Number(minScore);
        if (!Number.isFinite(min) || min < 0 || min > 990) {
          res.status(400).json({ success: false, message: 'minScore phải từ 0 đến 990.' });
          return;
        }
        (where.totalScore as Prisma.IntNullableFilter).gte = Math.floor(min);
      }
      if (maxScore !== undefined && maxScore !== '') {
        const max = Number(maxScore);
        if (!Number.isFinite(max) || max < 0 || max > 990) {
          res.status(400).json({ success: false, message: 'maxScore phải từ 0 đến 990.' });
          return;
        }
        (where.totalScore as Prisma.IntNullableFilter).lte = Math.floor(max);
      }
      if (minScore !== undefined && maxScore !== undefined && minScore !== '' && maxScore !== ''
        && Number(minScore) > Number(maxScore)) {
        res.status(400).json({ success: false, message: 'minScore không được lớn hơn maxScore.' });
        return;
      }
      if (testId) where.testId = String(testId);
      if (from || to) {
        const dateFilter: Prisma.DateTimeFilter = {};
        if (from) {
          const start = new Date(`${String(from)}T00:00:00+07:00`);
          if (Number.isNaN(start.getTime())) {
            res.status(400).json({ success: false, message: 'from không phải ngày hợp lệ (YYYY-MM-DD).' });
            return;
          }
          dateFilter.gte = start;
        }
        if (to) {
          // Hết ngày theo giờ VN (+07:00), không dùng setHours local của server (lệch UTC).
          const end = new Date(`${String(to)}T23:59:59.999+07:00`);
          if (Number.isNaN(end.getTime())) {
            res.status(400).json({ success: false, message: 'to không phải ngày hợp lệ (YYYY-MM-DD).' });
            return;
          }
          dateFilter.lte = end;
        }
        where.startedAt = dateFilter;
      }
      const pageNum = req.query.page === undefined || req.query.page === '' ? 1 : Math.floor(Number(page));
      const limitNum = req.query.limit === undefined || req.query.limit === '' ? 20 : Math.floor(Number(limit));
      if (!Number.isFinite(pageNum) || pageNum < 1) {
        res.status(400).json({ success: false, message: 'page phải là số nguyên >= 1.' });
        return;
      }
      if (!Number.isFinite(limitNum) || limitNum < 1 || limitNum > 100) {
        res.status(400).json({ success: false, message: 'limit phải từ 1 đến 100.' });
        return;
      }

      const total = await prisma.testAttempt.count({ where });
      // Clamp trang về khoảng hợp lệ (đồng nhất với GET /tests): lọc co lại
      // thì client không kẹt ở trang trống vượt totalPages.
      const totalPages = Math.ceil(total / limitNum);
      const safePage = totalPages ? Math.min(pageNum, totalPages) : 1;
      const attempts = await prisma.testAttempt.findMany({
        where,
        include: {
          test: {
            select: { title: true, duration: true }
          }
        },
        orderBy: { startedAt: 'desc' },
        skip: (safePage - 1) * limitNum,
        take: limitNum,
      });

      const now = new Date();
      // Giong startTest: chi flip khi qua an han, giu cua so nop muon isLate cho submit.
      const staleAttempts = attempts.filter(
        (attempt) =>
          attempt.status === AttemptStatus.IN_PROGRESS &&
          attempt.test?.duration &&
          serverTimeRemaining(resolveDeadline(attempt, attempt.test.duration * 60), now) < -SUBMIT_GRACE_SEC,
      );
      if (staleAttempts.length) {
        await prisma.testAttempt.updateMany({ where: { id: { in: staleAttempts.map((attempt) => attempt.id) } }, data: { status: AttemptStatus.ABANDONED, timeRemaining: 0 } });
        staleAttempts.forEach((attempt) => { attempt.status = AttemptStatus.ABANDONED; });
      }

      res.status(200).json({
        success: true,
        data: {
          attempts,
          pagination: { page: safePage, limit: limitNum, total, totalPages },
        },
      });
    } catch (error: any) {
      fail(res, `Lỗi getMyHistory: ${error?.message}`);
    }
  }
};
