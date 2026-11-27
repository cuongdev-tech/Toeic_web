import { parseExamSection, partInSection } from '../utils/exam-section';
import { createHash, randomUUID } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { AttemptStatus, Prisma, type ExamSection } from '../generated/prisma/client';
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

const examQuestionSelect = {
  id: true,
  questionText: true,
  options: true,
  partNumber: true,
  difficulty: true,
  tags: true,
  groupId: true,
  correctAnswer: true,
  explanation: true,
  group: { select: { audioUrl: true, imageUrl: true, passageText: true, transcript: true } },
  vocabLinks: { orderBy: { wordId: 'asc' }, select: { word: { select: { id: true, word: true, meaning: true, example: true } } } },
} satisfies Prisma.QuestionSelect;

type ExamQuestion = Prisma.QuestionGetPayload<{ select: typeof examQuestionSelect }>;
type ExamSnapshot = {
  title: string;
  duration: number;
  format: 'STANDARD' | 'CUSTOM';
  section?: ExamSection;
  versionId?: string;
  questions: ExamQuestion[];
};

export async function readExam(client: Prisma.TransactionClient, testId: string, test: Omit<ExamSnapshot, 'questions'>, section: ExamSection = 'FULL'): Promise<ExamSnapshot> {
  const links = await client.testQuestion.findMany({
    where: { testId },
    orderBy: { orderIndex: 'asc' },
    select: { question: { select: examQuestionSelect } },
  });
  return sliceExam({ title: test.title, duration: test.duration, format: test.format, questions: links.map(({ question }) => question) }, section);
}

export function sliceExam(exam: ExamSnapshot, section: ExamSection): ExamSnapshot {
  const questions = exam.questions.filter((question) => partInSection(question.partNumber, section));
  const duration = section === 'FULL' ? exam.duration
    : exam.format === 'STANDARD' ? (section === 'LISTENING' ? 45 : 75)
      : Math.max(1, Math.ceil(exam.duration * questions.length / Math.max(1, exam.questions.length)));
  return { ...exam, section, duration, questions };
}

export function readSnapshot(value: Prisma.JsonValue): ExamSnapshot | null {
  return value as ExamSnapshot | null;
}

export function publicQuestionPresentation(format: string, partNumber: number, questionText: string, options: Prisma.JsonValue) {
  if (format === 'STANDARD' && partNumber === 1) {
    return { questionText: 'Which statement best describes the photograph?', options: ['A', 'B', 'C', 'D'] };
  }
  if (format === 'STANDARD' && partNumber === 2) {
    return { questionText: 'Choose the best response you hear.', options: ['A', 'B', 'C'] };
  }
  return { questionText, options };
}

function publicExam(testId: string, exam: ExamSnapshot) {
  return {
    id: testId,
    title: exam.title,
    duration: exam.duration,
    format: exam.format,
    section: exam.section ?? 'FULL',
    questions: exam.questions.map(({ id, questionText, options, partNumber, difficulty, groupId, group }) =>
      ({
        id, ...publicQuestionPresentation(exam.format, partNumber, questionText, options), partNumber, difficulty, groupId,
        group: group && { audioUrl: group.audioUrl, imageUrl: group.imageUrl, passageText: group.passageText },
      })),
  };
}

async function lockAttempt(tx: Prisma.TransactionClient, id: string, userId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "test_attempts" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE
  `;
  if (!rows.length) return null;
  return tx.testAttempt.findUnique({
    where: { id },
    include: { test: { select: { title: true, duration: true, format: true } } },
  });
}

type AttemptResult = { status: number; body: Record<string, unknown> };

function rejectedAttempt(status: number, message: string, extra?: Record<string, unknown>): AttemptResult {
  return { status, body: { success: false, message, ...extra } };
}

function completedAttempt(attempt: { listeningScore: number | null; readingScore: number | null; totalScore: number | null; cheatWarningCount: number; isLate: boolean }): AttemptResult {
  return {
    status: 200,
    body: { success: true, data: {
      listeningScore: attempt.listeningScore,
      readingScore: attempt.readingScore,
      totalScore: attempt.totalScore,
      cheatCount: attempt.cheatWarningCount,
      cheatFlagged: attempt.cheatWarningCount >= CHEAT_FLAG_THRESHOLD,
      isLate: attempt.isLate,
      alreadySubmitted: true,
    } },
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
  const limit = Math.max(MAX_ANSWERS_PER_SYNC, validQuestionIds.size);
  if (raw.length > limit) {
    return { ok: false, message: `Tối đa ${limit} đáp án mỗi lần gửi.` };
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
  attempt: { startedAt: Date; listeningDeadlineAt: Date | null; section?: ExamSection },
  testFormat: string,
  now: Date = new Date(),
): boolean {
  if (testFormat !== 'STANDARD' || (attempt.section ?? 'FULL') !== 'FULL') return false;
  return now.getTime() >= resolveListeningDeadline(attempt).getTime();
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
    const values = rows.slice(i, i + UPSERT_CHUNK).map((row) => Prisma.sql`
      (${randomUUID()}, ${attemptId}, ${row.questionId}, ${row.selectedOption}, ${row.isCorrect ?? null}::boolean)
    `);
    await tx.$executeRaw`
      INSERT INTO "attempt_answers" ("id", "attemptId", "questionId", "selectedOption", "isCorrect")
      VALUES ${Prisma.join(values)}
      ON CONFLICT ("attemptId", "questionId") DO UPDATE
      SET "selectedOption" = EXCLUDED."selectedOption",
          "isCorrect" = CASE WHEN ${withCorrectness} THEN EXCLUDED."isCorrect" ELSE "attempt_answers"."isCorrect" END
    `;
  }
}

async function createFrozenAttempt(testId: string, userId: string, section: ExamSection) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "tests" WHERE "id" = ${testId} FOR SHARE`;
    const test = await tx.test.findUnique({ where: { id: testId } });
    if (!test || test.status !== 'PUBLISHED') {
      return { error: rejectedAttempt(404, 'Không tìm thấy đề thi.') };
    }

    // Keep referenced groups stable until the snapshot is committed. Media
    // replacement locks these same rows before updating or retiring files.
    await tx.$queryRaw`
      SELECT groups."id" FROM "question_groups" AS groups
      WHERE EXISTS (
        SELECT 1 FROM "test_questions" AS link
        JOIN "questions" AS question ON question."id" = link."questionId"
        WHERE link."testId" = ${testId} AND question."groupId" = groups."id"
      )
      ORDER BY groups."id"
      FOR SHARE
    `;
    const published = await tx.testVersion.findFirst({
      where: { testId }, orderBy: { number: 'desc' }, select: { id: true, snapshot: true },
    });
    const version = published ? readSnapshot(published.snapshot) : null;
    const exam = version && published ? sliceExam({ ...version, versionId: published.id }, section) : await readExam(tx, testId, test, section);
    if (!exam.questions.length) return { error: rejectedAttempt(400, 'Đề thi chưa có câu hỏi.') };
    if (exam.format === 'STANDARD' && exam.questions.some((question) =>
      isListeningPart(question.partNumber) && !question.group?.audioUrl)) {
      return { error: rejectedAttempt(409, 'Đề thi chuẩn chưa có đủ audio phần Nghe.') };
    }

    const startedAt = new Date();
    const timeRemaining = exam.duration * 60;
    const deadlineAt = new Date(startedAt.getTime() + timeRemaining * 1000);
    const listeningDeadlineAt = exam.format === 'STANDARD' && section === 'FULL' ? standardListeningDeadline(startedAt) : null;
    const attempt = await tx.testAttempt.create({
      data: {
        test: { connect: { id: testId } },
        user: { connect: { id: userId } },
        timeRemaining, startedAt, deadlineAt, listeningDeadlineAt, section,
        examSnapshot: exam as unknown as Prisma.InputJsonValue,
        answers: { createMany: { data: exam.questions.map(({ id }) => ({ questionId: id })) } },
      },
    });
    return { attempt, exam, deadlineAt, listeningDeadlineAt, timeRemaining };
  }, { isolationLevel: 'RepeatableRead', timeout: 30_000 });
}

function mergePartSeconds(previous: Prisma.JsonValue, input: unknown, exam: ExamSnapshot, startedAt: Date, receivedAt: Date) {
  const prior = previous && typeof previous === 'object' && !Array.isArray(previous) ? previous as Record<string, number> : {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return prior;
  const incoming = input as Record<string, unknown>;
  const merged = { ...prior };
  for (const { partNumber } of exam.questions) {
    const value = incoming[String(partNumber)];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      merged[String(partNumber)] = Math.max(prior[String(partNumber)] ?? 0, Math.floor(value));
    }
  }
  const elapsed = Math.min(exam.duration * 60, Math.max(0, Math.ceil((receivedAt.getTime() - startedAt.getTime()) / 1000)));
  return Object.values(merged).reduce((total, value) => total + value, 0) <= elapsed + 2 ? merged : prior;
}

export function examContentHash(exam: ExamSnapshot) {
  function stable(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
    if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(',')}}`;
    return JSON.stringify(value) ?? 'null';
  }
  return createHash('sha256').update(stable(exam)).digest('hex');
}

const versionHash = (exam: ExamSnapshot) => exam.versionId ?? examContentHash(exam);

export const TestAttemptController = {
  startTest: async (req: Request, res: Response): Promise<void> => {
    try {
      const { testId, section: requestedSection } = (req.body ?? {}) as { testId?: unknown; section?: unknown };
      const section = parseExamSection(requestedSection);
      if (!section) { res.status(400).json({ success: false, message: 'Kỹ năng thi không hợp lệ.' }); return; }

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
      const requestedId = testId.trim();
      const test = await prisma.test.findUnique({ where: { id: requestedId } });
      if (!test) {
        res.status(404).json({ success: false, message: 'Không tìm thấy đề thi' });
        return;
      }

      const activeAttempts = await prisma.testAttempt.findMany({
        where: { userId, testId: requestedId, section, status: AttemptStatus.IN_PROGRESS },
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
          where: { id: { in: expiredAttempts.map((item) => item.id) }, status: AttemptStatus.IN_PROGRESS },
          data: { status: AttemptStatus.ABANDONED, timeRemaining: 0 },
        });
      }
      const existingAttempt = activeAttempts.find((item) => item.testId === requestedId && !expiredAttempts.some((expired) => expired.id === item.id));

      if (existingAttempt) {
        const exam = readSnapshot(existingAttempt.examSnapshot) ?? await readExam(prisma, test.id, test);
        const deadline = resolveDeadline(existingAttempt, exam.duration * 60);
        const resumeIsStandard = exam.format === 'STANDARD' && section === 'FULL';
        const listeningDeadline = resumeIsStandard ? resolveListeningDeadline(existingAttempt) : null;
        const serverRemaining = Math.max(0, serverTimeRemaining(deadline, now));
        res.status(200).json({
          success: true,
          data: {
            id: existingAttempt.id,
            timeRemaining: serverRemaining,
            deadlineAt: deadline.toISOString(),
            listeningDeadlineAt: listeningDeadline ? listeningDeadline.toISOString() : null,
            listeningLocked: resumeIsStandard && isListeningLocked(existingAttempt, exam.format, now),
            serverTime: now.toISOString(),
            cheatWarningCount: existingAttempt.cheatWarningCount,
            answers: existingAttempt.answers,
            answerRevision: existingAttempt.answerRevision,
            partSeconds: existingAttempt.partSeconds,
            resumed: true,
            test: publicExam(test.id, exam),
          },
        });
        return;
      }

      if (test.status !== 'PUBLISHED') {
        res.status(404).json({ success: false, message: 'Không tìm thấy đề thi.' });
        return;
      }

      let created;
      try {
        try {
          created = await createFrozenAttempt(requestedId, userId, section);
        } catch (error: any) {
          if (error?.code !== 'P2034' && error?.meta?.code !== '40001') throw error;
          created = await createFrozenAttempt(requestedId, userId, section);
        }
      } catch (e: any) {
        // Race 2 tab bấm start cùng lúc: partial unique index chặn lượt thứ 2 -> resume lượt thắng
        if (e?.code === 'P2002') {
          const winner = await prisma.testAttempt.findFirst({
            where: { userId, testId: test.id, section, status: AttemptStatus.IN_PROGRESS },
            include: { answers: { select: { questionId: true, selectedOption: true } } },
          });
          if (winner) {
            const exam = readSnapshot(winner.examSnapshot) ?? await readExam(prisma, test.id, test, section);
            const winnerDeadline = resolveDeadline(winner, exam.duration * 60);
            const winnerListening = exam.format === 'STANDARD' && section === 'FULL'
              ? (winner.listeningDeadlineAt ? new Date(winner.listeningDeadlineAt) : standardListeningDeadline(winner.startedAt))
              : null;
            res.status(200).json({
              success: true,
              data: {
                id: winner.id,
                timeRemaining: Math.max(0, serverTimeRemaining(winnerDeadline)),
                deadlineAt: winnerDeadline.toISOString(),
                listeningDeadlineAt: winnerListening ? winnerListening.toISOString() : null,
                listeningLocked: exam.format === 'STANDARD' && isListeningLocked(winner, exam.format),
                serverTime: new Date().toISOString(),
                cheatWarningCount: winner.cheatWarningCount,
                answers: winner.answers,
                answerRevision: winner.answerRevision,
                partSeconds: winner.partSeconds,
                resumed: true,
                test: publicExam(test.id, exam),
              },
            });
            return;
          }
        }
        throw e;
      }

      if (created.error) {
        res.status(created.error.status).json(created.error.body);
        return;
      }
      const { attempt, exam, timeRemaining, deadlineAt, listeningDeadlineAt } = created;

      res.status(200).json({
        success: true,
        data: {
          id: attempt.id,
          timeRemaining,
          deadlineAt: deadlineAt.toISOString(),
          listeningDeadlineAt: listeningDeadlineAt ? listeningDeadlineAt.toISOString() : null,
          listeningLocked: false,
          serverTime: new Date().toISOString(),
          cheatWarningCount: 0,
          answers: [],
          answerRevision: attempt.answerRevision,
          resumed: false,
          test: publicExam(test.id, exam),
        },
      });
    } catch (e: any) {
      fail(res, `Lỗi startTest: ${e?.message}`);
    }
  },

  syncAttempt: async (req: Request, res: Response): Promise<void> => {
    const receivedAt = new Date();
    const attemptId = String(req.params.attemptId);
    const userId = req.user!.id;
    const { cheatWarningCount, answers, expectedRevision, partSeconds } = req.body ?? {};
    if (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)) {
      res.status(400).json({ success: false, message: 'Phiên bản đáp án không hợp lệ.' });
      return;
    }

    try {
      const result = await prisma.$transaction(async (tx): Promise<AttemptResult> => {
        const attempt = await lockAttempt(tx, attemptId, userId);
        if (!attempt) return rejectedAttempt(404, 'Không tìm thấy lượt làm bài');
        if (attempt.status !== AttemptStatus.IN_PROGRESS) return rejectedAttempt(409, 'Lượt làm bài không còn hoạt động');

        const exam = readSnapshot(attempt.examSnapshot) ?? await readExam(tx, attempt.testId, attempt.test, attempt.section);
        const deadline = resolveDeadline(attempt, exam.duration * 60);
        if (receivedAt >= deadline) return rejectedAttempt(409, 'Bài thi đã hết giờ (tính theo giờ server)', { expired: true });

        if (expectedRevision !== undefined && expectedRevision !== attempt.answerRevision) {
          return rejectedAttempt(409, 'Bài làm đã được cập nhật từ phiên khác. Vui lòng tải lại phòng thi.', {
            code: 'ANSWER_REVISION_CONFLICT',
          });
        }

        const normalized = normalizeAnswerInput(answers, new Set(exam.questions.map(({ id }) => id)));
        if (!normalized.ok) return rejectedAttempt(400, normalized.message);
        const listeningLocked = isListeningLocked(attempt, exam.format, receivedAt);
        const split = exam.format === 'STANDARD' && attempt.section === 'FULL';
        const openQuestions = new Set(exam.questions.filter(q => !split || isListeningPart(q.partNumber) !== listeningLocked).map(q => q.id));
        const syncable = normalized.answers.filter(answer => openQuestions.has(answer.questionId));
        const cheatCount = mergeCheatCount(attempt.cheatWarningCount, cheatWarningCount);
        const serverRemaining = Math.max(0, serverTimeRemaining(deadline, receivedAt));
        const answerRevision = attempt.answerRevision + Number(syncable.length > 0);
        await chunkedUpserts(tx, attemptId, syncable, false);
        await tx.testAttempt.update({
          where: { id: attemptId },
          data: { timeRemaining: serverRemaining, cheatWarningCount: cheatCount, answerRevision,
            partSeconds: mergePartSeconds(attempt.partSeconds, partSeconds, exam, attempt.startedAt, receivedAt) },
        });
        return {
          status: 200,
          body: {
            success: true, serverRemaining, deadlineAt: deadline.toISOString(), listeningLocked, answerRevision,
            savedQuestionIds: syncable.map(answer => answer.questionId),
            forceSubmit: cheatCount >= CHEAT_FORCE_SUBMIT_THRESHOLD,
          },
        };
      }, { timeout: 30_000 });
      res.status(result.status).json(result.body);
    } catch (error) {
      fail(res, error);
    }
  },

  submitTest: async (req: Request, res: Response): Promise<void> => {
    const receivedAt = new Date();
    const attemptId = String(req.params.attemptId);
    const userId = req.user!.id;
    const { answers, cheatCount, cheatWarningCount, expectedRevision, partSeconds } = req.body ?? {};
    if (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)) {
      res.status(400).json({ success: false, message: 'Phiên bản đáp án không hợp lệ.' });
      return;
    }

    try {
      const result = await prisma.$transaction(async (tx): Promise<AttemptResult> => {
        const attempt = await lockAttempt(tx, attemptId, userId);
        if (!attempt) return rejectedAttempt(404, 'Không tìm thấy lượt làm bài');
        if (attempt.status === AttemptStatus.SUBMITTED) return completedAttempt(attempt);
        if (attempt.status !== AttemptStatus.IN_PROGRESS) return rejectedAttempt(410, 'Lượt làm bài đã đóng.', { expired: true });

        const exam = readSnapshot(attempt.examSnapshot) ?? await readExam(tx, attempt.testId, attempt.test, attempt.section);
        const deadline = resolveDeadline(attempt, exam.duration * 60);
        const remainingMs = deadline.getTime() - receivedAt.getTime();
        const mergedCheat = mergeCheatCount(attempt.cheatWarningCount, cheatCount ?? cheatWarningCount);
        if (remainingMs < -SUBMIT_GRACE_SEC * 1000) {
          await tx.testAttempt.update({
            where: { id: attemptId },
            data: { status: AttemptStatus.ABANDONED, timeRemaining: 0, cheatWarningCount: mergedCheat },
          });
          return rejectedAttempt(410, 'Đã quá hạn nộp bài theo giờ server.', { expired: true });
        }
        if (remainingMs > 0 && expectedRevision !== undefined && expectedRevision !== attempt.answerRevision) {
          return rejectedAttempt(409, 'Bài làm đã được cập nhật từ phiên khác. Vui lòng tải lại phòng thi.', { code: 'ANSWER_REVISION_CONFLICT' });
        }

        const questions = exam.questions;
        const validIds = new Set(questions.map(({ id }) => id));
        const normalized = normalizeAnswerInput(answers, validIds);
        if (!normalized.ok) return rejectedAttempt(400, normalized.message);

        const listeningLocked = isListeningLocked(attempt, exam.format, receivedAt);
        const listeningIds = new Set(questions.filter((q) => isListeningPart(q.partNumber)).map(({ id }) => id));
        const stored = await tx.attemptAnswer.findMany({
          where: { attemptId }, select: { questionId: true, selectedOption: true },
        });
        const selections = new Map(stored.map(({ questionId, selectedOption }) => [questionId, selectedOption]));
        // Trong ân hạn chỉ chốt các đáp án server đã lưu trước hạn.
        if (remainingMs > 0) {
          for (const answer of normalized.answers) {
            if (exam.format !== 'STANDARD' || attempt.section !== 'FULL' || listeningIds.has(answer.questionId) !== listeningLocked) {
              selections.set(answer.questionId, answer.selectedOption);
            }
          }
        }

        let listeningCorrect = 0;
        let readingCorrect = 0;
        const skillAnalytics: Record<string, { correct: number; total: number }> = {};
        const answerRows = questions.map((question) => {
          const selectedOption = selections.get(question.id) ?? null;
          const isCorrect = selectedOption === question.correctAnswer;
          const part = `Part ${question.partNumber}`;
          const stats = skillAnalytics[part] ??= { correct: 0, total: 0 };
          stats.total += 1;
          if (isCorrect) {
            stats.correct += 1;
            if (listeningIds.has(question.id)) listeningCorrect += 1;
            else readingCorrect += 1;
          }
          return { questionId: question.id, selectedOption, isCorrect };
        });
        const scores = calculateSectionScores(listeningCorrect, listeningIds.size, readingCorrect, questions.length - listeningIds.size);
        if (attempt.section !== 'FULL') scores.totalScore = null;
        const isLate = remainingMs < 0;
        const serverRemaining = Math.max(0, serverTimeRemaining(deadline, receivedAt));
        await chunkedUpserts(tx, attemptId, answerRows, true);
        await tx.testAttempt.update({
          where: { id: attemptId },
          data: {
            status: AttemptStatus.SUBMITTED, submittedAt: receivedAt, timeRemaining: serverRemaining,
            cheatWarningCount: mergedCheat, isLate, ...scores, skillAnalytics,
            partSeconds: mergePartSeconds(attempt.partSeconds, partSeconds, exam, attempt.startedAt, receivedAt),
          },
        });
        return {
          status: 200,
          body: { success: true, data: {
            listeningCorrect, readingCorrect, ...scores, cheatCount: mergedCheat, isLate, listeningLocked,
            cheatFlagged: mergedCheat >= CHEAT_FLAG_THRESHOLD, serverRemaining,
          } },
        };
      }, { timeout: 30_000 });
      res.status(result.status).json(result.body);
    } catch (error) {
      fail(res, error);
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
      const snapshot = readSnapshot(attempt.examSnapshot);
      const frozenQuestions = new Map(snapshot?.questions.map((q) => [q.id, q]));
      const order = new Map(snapshot
        ? snapshot.questions.map((question, index) => [question.id, index])
        : links.map((link) => [link.questionId, link.orderIndex]));
      attemptAnswers.sort((a, b) => (order.get(a.questionId) ?? 0) - (order.get(b.questionId) ?? 0));

      const prior = snapshot && attempt.userId === userId ? await prisma.testAttempt.findMany({
        where: { userId: attempt.userId, testId: attempt.testId, section: attempt.section, status: 'SUBMITTED', id: { not: attempt.id } },
        orderBy: { submittedAt: 'desc' }, take: 40,
        select: { id: true, submittedAt: true, totalScore: true, listeningScore: true, readingScore: true, examSnapshot: true,
          _count: { select: { answers: { where: { selectedOption: null } } } },
        },
      }) : [];
      const hash = snapshot ? versionHash(snapshot) : '';
      const comparisons = prior.flatMap(({ examSnapshot, _count, ...item }) => {
        const old = readSnapshot(examSnapshot);
        return old && versionHash(old) === hash ? [{ ...item, blank: _count.answers }] : [];
      });
      const reviewData = {
        section: attempt.section, partSeconds: attempt.partSeconds, comparisons,
        listeningScore: attempt.listeningScore,
        readingScore: attempt.readingScore,
        totalScore: attempt.totalScore,
        cheatCount: attempt.cheatWarningCount,
        isLate: attempt.isLate,
        details: attemptAnswers.map(ans => {
          const q = frozenQuestions.get(ans.questionId) ?? ans.question;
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
            transcript: q.group && 'transcript' in q.group ? q.group.transcript : undefined,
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

      const expiredBefore = new Date(Date.now() - SUBMIT_GRACE_SEC * 1000);
      await prisma.$executeRaw`
        UPDATE "test_attempts" AS attempt
        SET "status" = 'ABANDONED', "timeRemaining" = 0
        FROM "tests" AS test
        WHERE attempt."userId" = ${userId} AND attempt."testId" = test."id"
          AND attempt."status" = 'IN_PROGRESS'
          AND COALESCE(attempt."deadlineAt", attempt."startedAt" + test."duration" * INTERVAL '1 minute') < ${expiredBefore}
      `;

      const total = await prisma.testAttempt.count({ where });
      // Clamp trang về khoảng hợp lệ (đồng nhất với GET /tests): lọc co lại
      // thì client không kẹt ở trang trống vượt totalPages.
      const totalPages = Math.ceil(total / limitNum);
      const safePage = totalPages ? Math.min(pageNum, totalPages) : 1;
      const attempts = await prisma.testAttempt.findMany({
        where,
        omit: { examSnapshot: true },
        include: {
          test: {
            select: { title: true, duration: true }
          }
        },
        orderBy: { startedAt: 'desc' },
        skip: (safePage - 1) * limitNum,
        take: limitNum,
      });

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
