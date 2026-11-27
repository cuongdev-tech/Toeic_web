import { Router } from 'express';
import { prisma } from '../config/prisma';
import { Prisma } from '../generated/prisma/client';
import { verifyToken } from '../middlewares/auth.middleware';
import { computeExamNumbers } from '../utils/exam-plan';
import { toVnDayKey } from '../utils/streak';
import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../utils/auth-tokens';

const router = Router();
const DAY = 86_400_000;
const tasks = ['vocab', 'mistakes', 'practice'] as const;
const reasons = ['VOCAB', 'GRAMMAR', 'LISTENING', 'TIME', 'OTHER'];
const uid = /^[\w-]{1,80}$/;
const jsonRecord = (value: Prisma.JsonValue) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const standardAttempt = {
  section: 'FULL',
  OR: [
    { examSnapshot: { path: ['format'], equals: 'STANDARD' } },
    { examSnapshot: { equals: Prisma.DbNull }, test: { format: 'STANDARD' } },
  ],
} satisfies Prisma.TestAttemptWhereInput;

router.use(verifyToken);

async function saveRecord(userId: string, kind: string, key: string, value: Prisma.InputJsonObject) {
  return prisma.studyRecord.upsert({
    where: { userId_kind_key: { userId, kind, key } },
    create: { userId, kind, key, value },
    update: { value },
    select: { key: true, value: true, updatedAt: true },
  });
}

router.get('/plan', async (req, res) => {
  const userId = req.user!.id;
  const now = new Date();
  const today = toVnDayKey(now);
  const since = new Date(Date.parse(`${today}T00:00:00+07:00`) - 14 * DAY);
  const [profile, exams, practice, past, placement, goals, scores] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { targetScore: true, examDate: true } }),
    prisma.testAttempt.findMany({ where: { userId, status: 'SUBMITTED', submittedAt: { gte: since } }, select: { submittedAt: true } }),
    prisma.practiceSession.findMany({ where: { userId, createdAt: { gte: since } }, select: { createdAt: true } }),
    prisma.studyRecord.findMany({ where: { userId, kind: { in: ['TASK', 'DAILY'] }, key: { gte: toVnDayKey(since) } }, select: { key: true, value: true, kind: true } }),
    prisma.studyRecord.findFirst({ where: { userId, kind: 'PLACEMENT' }, orderBy: { createdAt: 'desc' }, select: { value: true, createdAt: true } }),
    prisma.studyRecord.findMany({ where: { userId, kind: 'GOAL' }, take: 12, orderBy: { createdAt: 'desc' }, select: { value: true, createdAt: true } }),
    prisma.testAttempt.aggregate({ where: { userId, status: 'SUBMITTED', ...standardAttempt }, _max: { totalScore: true } }),
  ]);
  const activity = new Set([
    ...exams.flatMap(({ submittedAt }) => submittedAt ? [toVnDayKey(submittedAt)] : []),
    ...practice.map(({ createdAt }) => toVnDayKey(createdAt)),
    ...past.filter((item) => jsonRecord(item.value).done === true).map((item) => item.key.slice(0, 10)),
  ]);
  const days = Array.from({ length: 7 }, (_, i) => toVnDayKey(new Date(now.getTime() - (6 - i) * DAY)));
  const missed = activity.size ? days.slice(0, -1).filter((day) => !activity.has(day)).length : 0;
  const byPart = await partSummary(userId, since, now, false);
  const weakest = weakestParts(byPart)[0];
  const baseline = computeExamNumbers(profile.examDate, profile.targetScore, scores._max.totalScore ?? 0, now);
  const scoreWorkload = scores._max.totalScore === null ? 0 : Math.min(Math.ceil(baseline.gap / 50), 12);
  const plan = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(now.getTime() + offset * DAY);
    const load = computeExamNumbers(profile.examDate, profile.targetScore, scores._max.totalScore ?? 0, date);
    return {
      date: toVnDayKey(date), questions: load.dailyQuestions + scoreWorkload + Math.min(missed * 2, 8),
      vocabs: load.dailyVocabs, part: offset % 2 === 0 ? weakest?.part ?? 5 : weakest?.part === 2 ? 5 : 2,
    };
  });
  const practiceToday = await prisma.studyRecord.count({ where: {
    userId, kind: 'PRACTICE_EVIDENCE', createdAt: { gte: new Date(`${today}T00:00:00+07:00`) },
    AND: [{ value: { path: ['part'], equals: plan[0].part } }, { value: { path: ['mini'], equals: true } }],
  } });
  const checked = past.filter((item) => item.kind === 'TASK' && item.key.startsWith(`${today}:`) && jsonRecord(item.value).done === true)
    .map((item) => item.key.split(':')[1]);
  if (practiceToday) checked.push('practice');
  res.json({ success: true, data: {
    today, profile, baseline, missed, plan, placement, goals, byPart,
    history: days.map((date) => ({
      date, active: activity.has(date), daily: past.some((item) => item.kind === 'DAILY' && item.key === date),
    })),
    checked: [...new Set(checked)], practiceToday,
  } });
});

router.put('/plan/tasks/:task', async (req, res) => {
  const task = String(req.params.task);
  if (!tasks.some((item) => item === task) || typeof req.body?.done !== 'boolean') {
    return res.status(400).json({ success: false, message: 'Công việc hoặc trạng thái không hợp lệ.' });
  }
  const data = await saveRecord(req.user!.id, 'TASK', `${toVnDayKey(new Date())}:${task}`, { done: req.body.done });
  return res.json({ success: true, data });
});

router.get('/plan/daily', async (req, res) => {
  const since = toVnDayKey(new Date(Date.now() - 6 * DAY));
  const rows = await prisma.studyRecord.findMany({
    where: { userId: req.user!.id, kind: 'DAILY', key: { gte: since } }, select: { key: true },
  });
  res.json({ success: true, data: rows.map(({ key }) => key) });
});

router.put('/plan/daily/:date', async (req, res) => {
  const date = String(req.params.date);
  const now = new Date();
  if (!Array.from({ length: 7 }, (_, i) => toVnDayKey(new Date(now.getTime() - i * DAY))).includes(date)) {
    return res.status(400).json({ success: false, message: 'Ngày thử thách phải trong 7 ngày gần nhất.' });
  }
  const data = await saveRecord(req.user!.id, 'DAILY', date, { done: true });
  return res.json({ success: true, data });
});

router.get('/plan/placement', async (req, res) => {
  const data = await prisma.studyRecord.findFirst({
    where: { userId: req.user!.id, kind: 'PLACEMENT' }, orderBy: { createdAt: 'desc' }, select: { value: true, createdAt: true },
  });
  res.json({ success: true, data });
});

router.put('/plan/placement/:id', async (req, res) => {
  const { total, correct } = req.body ?? {};
  if (!uid.test(String(req.params.id)) || !Number.isInteger(total) || total < 1 || total > 100 ||
      !Number.isInteger(correct) || correct < 0 || correct > total) {
    return res.status(400).json({ success: false, message: 'Kết quả đầu vào không hợp lệ.' });
  }
  const data = await saveRecord(req.user!.id, 'PLACEMENT', String(req.params.id), { total, correct });
  return res.json({ success: true, data });
});

router.get('/mistakes/export', async (req, res) => {
  const userId = req.user!.id;
  const records = await prisma.studyRecord.findMany({ where: { userId, kind: 'MISTAKE_NOTE' } });
  const pinned = records.filter(({ value }) => jsonRecord(value).pinned === true);
  const questions = await prisma.question.findMany({
    where: { id: { in: pinned.map(({ key }) => key) } },
    select: { id: true, questionText: true, partNumber: true, options: true, correctAnswer: true, explanation: true },
  });
  const data = questions.map((question) => ({ ...question, annotation: pinned.find(({ key }) => key === question.id)?.value }));
  res.json({ success: true, data });
});

router.put('/mistakes/:id', async (req, res) => {
  const userId = req.user!.id;
  const id = String(req.params.id);
  const { note, reason, pinned } = req.body ?? {};
  if (!uid.test(id) || typeof note !== 'string' || note.length > 1500 ||
      typeof pinned !== 'boolean' || (reason !== null && !reasons.includes(reason))) {
    return res.status(400).json({ success: false, message: 'Ghi chú không hợp lệ.' });
  }
  const known = await prisma.attemptAnswer.findFirst({
    where: { questionId: id, isCorrect: false, attempt: { userId, status: 'SUBMITTED' } }, select: { id: true },
  });
  if (!known) return res.status(404).json({ success: false, message: 'Câu này chưa có trong sổ câu sai.' });
  const data = await saveRecord(userId, 'MISTAKE_NOTE', id, { note: note.trim(), reason, pinned });
  return res.json({ success: true, data });
});

type PartSummary = { part: number; difficulty: string; total: number; correct: number };

function weakestParts(rows: PartSummary[]) {
  const parts = new Map<number, { part: number; total: number; correct: number }>();
  for (const row of rows) {
    const part = parts.get(row.part) ?? { part: row.part, total: 0, correct: 0 };
    part.total += row.total;
    part.correct += row.correct;
    parts.set(row.part, part);
  }
  return Array.from(parts.values()).filter(({ total }) => total >= 3)
    .sort((a, b) => a.correct / a.total - b.correct / b.total);
}

async function partSummary(userId: string, since: Date, before = new Date(), includePractice = true) {
  return prisma.$queryRaw<PartSummary[]>`
    SELECT part, difficulty, count(*)::int AS total, count(*) FILTER (WHERE correct)::int AS correct
    FROM (
      SELECT q."partNumber" AS part, q."difficulty"::text AS difficulty, a."isCorrect" AS correct
      FROM "attempt_answers" a JOIN "test_attempts" t ON t."id" = a."attemptId"
        JOIN "questions" q ON q."id" = a."questionId"
      WHERE t."userId" = ${userId} AND t."status" = 'SUBMITTED' AND t."submittedAt" >= ${since}
        AND t."submittedAt" < ${before} AND a."isCorrect" IS NOT NULL
      UNION ALL
      SELECT (s."value"->>'part')::int, s."value"->>'difficulty', (s."value"->>'correct')::boolean
      FROM "study_records" s WHERE ${includePractice} AND s."userId" = ${userId}
        AND s."kind" = 'PRACTICE_EVIDENCE' AND s."createdAt" >= ${since} AND s."createdAt" < ${before}
    ) activity GROUP BY part, difficulty ORDER BY part, difficulty
  `;
}

router.get('/report', async (req, res) => {
  const userId = req.user!.id;
  const now = new Date();
  const start = new Date(Date.parse(`${toVnDayKey(now)}T00:00:00+07:00`) - 6 * DAY);
  const prior = new Date(start.getTime() - 7 * DAY);
  const [current, previous, notes, submissions, standard, practice, due, profile] = await Promise.all([
    partSummary(userId, start, now),
    partSummary(userId, prior, start),
    prisma.studyRecord.findMany({ where: { userId, kind: 'MISTAKE_NOTE', updatedAt: { gte: prior } }, select: { value: true, updatedAt: true } }),
    prisma.testAttempt.findMany({
      where: { userId, status: 'SUBMITTED', submittedAt: { gte: prior } },
      select: { submittedAt: true },
      orderBy: { submittedAt: 'desc' },
    }),
    prisma.testAttempt.findMany({
      where: { userId, status: 'SUBMITTED', submittedAt: { gte: start }, totalScore: { not: null }, ...standardAttempt },
      select: { totalScore: true }, orderBy: { submittedAt: 'desc' },
    }),
    prisma.practiceSession.count({ where: { userId, createdAt: { gte: start } } }),
    prisma.vocabulary.count({ where: { userId, nextReviewDate: { lte: now } } }),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { targetScore: true } }),
  ]);
  const countReasons = (inWindow: typeof notes) => Object.fromEntries(reasons.map((reason) =>
    [reason, inWindow.filter((note) => jsonRecord(note.value).reason === reason).length]));
  const reasonCounts = countReasons(notes.filter(note => note.updatedAt >= start));
  const previousReasonCounts = countReasons(notes.filter(note => note.updatedAt < start));
  const today = submissions.filter((attempt) => attempt.submittedAt && attempt.submittedAt >= start);
  const accuracy = current.reduce((acc, row) => ({ total: acc.total + row.total, correct: acc.correct + row.correct }), { total: 0, correct: 0 });
  const weak = weakestParts(current).slice(0, 2);
  res.json({ success: true, data: {
    from: toVnDayKey(start), until: toVnDayKey(now), current, previous, reasonCounts, previousReasonCounts, accuracy,
    submitted: today.length, previousSubmitted: submissions.length - today.length, practice, due, weak,
    readiness: { samples: standard.length, target: profile.targetScore, marks: standard.map((attempt) => attempt.totalScore) },
  } });
});

router.get('/reminder', async (req, res) => {
  const userId = req.user!.id;
  const reminder = await prisma.studyRecord.findUnique({ where: { userId_kind_key: { userId, kind: 'REMINDER', key: 'default' } } });
  const now = new Date();
  const date = toVnDayKey(now);
  const [done, dueVocabs] = await Promise.all([
    prisma.studyRecord.findUnique({ where: { userId_kind_key: { userId, kind: 'DAILY', key: date } } }),
    jsonRecord(reminder?.value ?? null).kind === 'VOCAB' ? prisma.vocabulary.count({ where: { userId, nextReviewDate: { lte: now } } }) : 0,
  ]);
  res.json({ success: true, data: { preference: reminder?.value ?? null, dailyDone: !!done, dueVocabs } });
});

router.put('/reminder', async (req, res) => {
  const { enabled, time, channel, kind = 'DAILY' } = req.body ?? {};
  if (typeof enabled !== 'boolean' || typeof time !== 'string' || !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(time) ||
      (channel !== 'IN_APP' && channel !== 'BROWSER') || (kind !== 'DAILY' && kind !== 'VOCAB')) {
    return res.status(400).json({ success: false, message: 'Thiết lập nhắc học không hợp lệ.' });
  }
  const data = await saveRecord(req.user!.id, 'REMINDER', 'default', { enabled, time, channel, kind });
  return res.json({ success: true, data });
});

router.get('/listening', async (req, res) => {
  const data = await prisma.studyRecord.findMany({
    where: { userId: req.user!.id, kind: 'LISTENING_CLIP' }, orderBy: { updatedAt: 'desc' }, take: 200,
    select: { key: true, value: true },
  });
  res.json({ success: true, data });
});

router.post('/listening', async (req, res) => {
  const userId = req.user!.id;
  const { questionId, practiceTicket, start, end, label } = req.body ?? {};
  if (typeof questionId !== 'string' || !uid.test(questionId) || typeof practiceTicket !== 'string' ||
      practiceTicket.length > 4096 || !Number.isFinite(start) || !Number.isFinite(end) ||
      start < 0 || end <= start || end > 3600 || typeof label !== 'string' || label.length > 300) {
    return res.status(400).json({ success: false, message: 'Đoạn nghe không hợp lệ.' });
  }
  let authorized = false;
  try {
    const ticket = jwt.verify(practiceTicket, getJwtSecret(), { algorithms: ['HS256'] });
    authorized = typeof ticket === 'object' && ticket.kind === 'practice-set' && ticket.id === userId &&
      Array.isArray(ticket.questions) && ticket.questions.includes(questionId);
  } catch { /* Expired practice grant. */ }
  if (!authorized) return res.status(403).json({ success: false, message: 'Hãy tải lại bộ câu luyện để lưu đoạn nghe.' });
  const question = await prisma.question.findFirst({
    where: { id: questionId, partNumber: { gte: 1, lte: 4 } },
    select: { questionText: true, partNumber: true, group: { select: { audioUrl: true, transcript: true } } },
  });
  if (!question) return res.status(404).json({ success: false, message: 'Không tìm thấy đoạn nghe.' });
  const transcript = Array.isArray(question.group?.transcript) ? question.group.transcript : [];
  const text = transcript.flatMap((segment) => {
    const value = jsonRecord(segment);
    return typeof value.startTime === 'number' && typeof value.endTime === 'number' &&
      value.startTime < end && value.endTime > start && typeof value.text === 'string' ? [value.text] : [];
  }).join(' ').slice(0, 1600);
  const data = await saveRecord(userId, 'LISTENING_CLIP', `${questionId}-${Math.round(start * 10)}-${Math.round(end * 10)}`, {
    questionId, start, end, label: label.trim() || question.questionText.slice(0, 160), part: question.partNumber,
    audioUrl: question.group?.audioUrl ?? null, text: text || question.questionText.slice(0, 1600),
  });
  return res.status(201).json({ success: true, data });
});

router.delete('/listening/:key', async (req, res) => {
  await prisma.studyRecord.deleteMany({ where: { userId: req.user!.id, kind: 'LISTENING_CLIP', key: String(req.params.key) } });
  res.json({ success: true });
});

const textField = (value: unknown, max: number) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
function vocabMetadata(input: Record<string, unknown>) {
  const candidate = textField(input.audioUrl, 1000);
  const audioUrl = candidate?.startsWith('https://') ? candidate : null;
  return { collection: textField(input.collection, 80), example: textField(input.example, 600), audioUrl };
}

router.get('/vocabulary', async (req, res) => {
  const userId = req.user!.id;
  const where = { userId };
  const [words, totals] = await Promise.all([
    prisma.vocabulary.findMany({
      where, select: { id: true, word: true, meaning: true, collection: true, example: true, audioUrl: true, status: true, reviewCount: true, missCount: true, nextReviewDate: true },
      orderBy: [{ collection: 'asc' }, { word: 'asc' }],
    }),
    prisma.vocabulary.groupBy({
      by: ['collection'], where, _count: { _all: true }, _sum: { reviewCount: true, missCount: true },
    }),
  ]);
  res.json({ success: true, data: { words, totals } });
});

router.patch('/vocabulary/:id', async (req, res) => {
  if (!req.body || typeof req.body !== 'object') return res.status(400).json({ success: false });
  const result = await prisma.vocabulary.updateMany({
    where: { id: String(req.params.id), userId: req.user!.id }, data: vocabMetadata(req.body),
  });
  return res.status(result.count ? 200 : 404).json({ success: Boolean(result.count) });
});

router.post('/vocabulary/import', async (req, res) => {
  const items: unknown = req.body?.words;
  if (!Array.isArray(items) || items.length < 1 || items.length > 500) {
    return res.status(400).json({ success: false, message: 'Nhập từ 1 đến 500 từ mỗi lần.' });
  }
  const data = [];
  for (const [index, item] of items.entries()) {
    const word = typeof item?.word === 'string' ? item.word.trim() : '';
    const meaning = typeof item?.meaning === 'string' ? item.meaning.trim() : '';
    if (!word || word.length > 200 || !meaning || meaning.length > 1200) {
      return res.status(400).json({ success: false, message: `Từ hoặc nghĩa ở dòng ${index + 1} không hợp lệ.` });
    }
    data.push({ word, meaning, userId: req.user!.id, ...vocabMetadata(item) });
  }
  const result = await prisma.vocabulary.createMany({ data, skipDuplicates: true });
  return res.status(201).json({ success: true, data: { imported: result.count, skipped: data.length - result.count } });
});

export default router;
