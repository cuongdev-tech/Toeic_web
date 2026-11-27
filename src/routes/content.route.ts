import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { prisma } from '../config/prisma';
import { Prisma } from '../generated/prisma/client';
import { verifyToken, isAdmin } from '../middlewares/auth.middleware';
import { updateTestStatus } from '../controllers/admin.controller';
import { examContentHash, readExam, readSnapshot } from '../controllers/test-attempt.controller';
import { normalizeOption, validateOptions, validatePartNumber, validateTags } from '../utils/exam-validation';
import { checkExamQuality } from '../utils/exam-quality';

const router = Router();
const reviewers = ['ADMIN', 'REVIEWER'];
const categories = ['QUESTION', 'AUDIO', 'EXPLANATION'];
router.use(verifyToken);

router.post('/reports', async (req, res) => {
  const userId = req.user!.id;
  const { attemptId, questionId, category, message } = req.body ?? {};
  if (typeof attemptId !== 'string' || typeof questionId !== 'string' || !categories.includes(category) ||
      typeof message !== 'string' || message.trim().length < 5 || message.length > 1200) {
    return res.status(400).json({ success: false, message: 'Báo lỗi cần có loại và mô tả từ 5 đến 1200 ký tự.' });
  }
  const answer = await prisma.attemptAnswer.findFirst({
    where: { attemptId, questionId, attempt: { userId, status: 'SUBMITTED' } }, select: { id: true },
  });
  if (!answer) return res.status(404).json({ success: false, message: 'Không tìm thấy câu trong bài đã nộp.' });
  const data = await prisma.contentReport.upsert({
    where: { userId_attemptId_questionId_category: { userId, attemptId, questionId, category } },
    create: { userId, attemptId, questionId, category, message: message.trim() },
    update: { message: message.trim(), resolvedAt: null },
    select: { id: true },
  });
  return res.status(201).json({ success: true, data });
});

router.patch('/roles', isAdmin, async (req, res) => {
  const { email, role } = req.body ?? {};
  if (typeof email !== 'string' || email.length > 254 || ![null, 'EDITOR', 'REVIEWER'].includes(role)) {
    return res.status(400).json({ success: false, message: 'Email hoặc vai trò không hợp lệ.' });
  }
  const result = await prisma.user.updateMany({ where: { email: email.trim().toLowerCase(), role: 'STUDENT' }, data: { contentRole: role } });
  return res.status(result.count ? 200 : 404).json({ success: Boolean(result.count), message: result.count ? 'Đã cập nhật quyền.' : 'Không tìm thấy tài khoản học viên.' });
});

router.use(async (req, res, next) => {
  const role = req.user?.role === 'ADMIN' ? 'ADMIN' : (await prisma.user.findUnique({
    where: { id: req.user!.id }, select: { contentRole: true },
  }))?.contentRole;
  if (!role) {
    res.status(403).json({ success: false, message: 'Bạn chưa có quyền biên tập hoặc duyệt nội dung.' });
    return;
  }
  res.locals.staff = role;
  next();
});

function draftScope(userId: string, staff: string): Prisma.TestWhereInput {
  return staff === 'EDITOR' ? { authorId: userId } : {};
}

function readScope(userId: string, staff: string): Prisma.TestWhereInput {
  return staff === 'EDITOR' ? { OR: [{ authorId: userId }, { status: 'PUBLISHED' }] } : {};
}

const canEdit: RequestHandler = (_req, res, next) => {
  if (res.locals.staff === 'REVIEWER') {
    res.status(403).json({ success: false, message: 'Thao tác này cần quyền biên tập.' });
    return;
  }
  next();
};

function bankScope(userId: string, staff: string): Prisma.QuestionWhereInput {
  if (staff !== 'EDITOR') return {};
  const privateDraft = { status: 'DRAFT' as const, OR: [{ authorId: null }, { authorId: { not: userId } }] };
  return { NOT: { OR: [{ tests: { some: { test: privateDraft } } }, { group: { test: privateDraft } }] } };
}

router.get('/tests', async (req, res) => {
  const tests = await prisma.test.findMany({
    where: readScope(req.user!.id, res.locals.staff),
    orderBy: { updatedAt: 'desc' }, take: 100,
    select: { id: true, title: true, description: true, format: true, duration: true, status: true, reviewState: true,
      _count: { select: { questions: true, versions: true } } },
  });
  res.json({ success: true, data: { staff: res.locals.staff, tests } });
});

router.get('/tests/:id/preview', async (req, res) => {
  const id = String(req.params.id);
  const test = await prisma.test.findFirst({ where: { id, ...readScope(req.user!.id, res.locals.staff) } });
  if (!test) return res.status(404).json({ success: false, message: 'Không tìm thấy đề.' });
  const version = test.status === 'PUBLISHED' ? await prisma.testVersion.findFirst({
    where: { testId: id }, orderBy: { number: 'desc' }, select: { snapshot: true },
  }) : null;
  const snapshot = version ? readSnapshot(version.snapshot) : await readExam(prisma, id, test);
  return res.json({ success: true, data: snapshot?.questions ?? [] });
});

router.get('/tests/:id/quality', async (req, res) => {
  const id = String(req.params.id);
  const test = await prisma.test.findFirst({ where: { id, ...readScope(req.user!.id, res.locals.staff) } });
  if (!test) return res.status(404).json({ success: false, message: 'Không tìm thấy đề.' });
  const [exam, other] = await Promise.all([
    readExam(prisma, id, test),
    prisma.question.findMany({
      where: { tests: { some: { testId: { not: id }, test: { status: 'PUBLISHED' } } } },
      select: { questionText: true, partNumber: true, options: true,
        group: { select: { audioUrl: true, imageUrl: true, passageText: true, transcript: true } } },
    }),
  ]);
  return res.json({ success: true, data: await checkExamQuality(exam, other) });
});

router.post('/tests', canEdit, async (req, res) => {
  const { title, duration, format } = req.body ?? {};
  if (typeof title !== 'string' || !title.trim() || title.length > 200 || !Number.isInteger(duration) ||
      duration < 1 || duration > 240 || (format !== 'CUSTOM' && format !== 'STANDARD') ||
      (format === 'STANDARD' && duration !== 120)) {
    return res.status(400).json({ success: false, message: 'Tên, thời lượng hoặc định dạng đề không hợp lệ.' });
  }
  const data = await prisma.test.create({ data: { title: title.trim(), duration, format, authorId: req.user!.id } });
  return res.status(201).json({ success: true, data });
});

router.patch('/tests/:id', canEdit, async (req, res) => {
  const { title, description } = req.body ?? {};
  if (typeof title !== 'string' || !title.trim() || title.length > 200 || typeof description !== 'string' || description.length > 1500) {
    return res.status(400).json({ success: false, message: 'Tên hoặc mô tả đề không hợp lệ.' });
  }
  const result = await prisma.test.updateMany({
    where: { id: String(req.params.id), ...draftScope(req.user!.id, res.locals.staff), status: 'DRAFT', reviewState: 'DRAFT' },
    data: { title: title.trim(), description: description.trim() },
  });
  return res.status(result.count ? 200 : 409).json({ success: Boolean(result.count), message: result.count ? 'Đã lưu.' : 'Chỉ sửa được đề nháp có quyền biên tập.' });
});

router.post('/tests/:id/clone', canEdit, async (req, res) => {
  const userId = req.user!.id;
  const source = await prisma.test.findFirst({
    where: { id: String(req.params.id), ...readScope(userId, res.locals.staff) },
    include: { questions: { orderBy: { orderIndex: 'asc' }, include: { question: { include: { group: true, vocabLinks: true } } } } },
  });
  if (!source) return res.status(404).json({ success: false, message: 'Không tìm thấy đề để sao chép.' });
  const data = await prisma.$transaction(async (tx) => {
    const clone = await tx.test.create({ data: { title: `${source.title.slice(0, 180)} (bản sao)`, description: source.description, duration: source.duration, format: source.format, authorId: userId } });
    const groupIds = new Map<string, string>();
    for (const { question } of source.questions) {
      const group = question.group;
      if (!group || groupIds.has(group.id)) continue;
      const created = await tx.questionGroup.create({ data: {
        testId: clone.id, title: group.title, partNumber: group.partNumber, audioUrl: group.audioUrl,
        imageUrl: group.imageUrl, passageText: group.passageText, transcript: group.transcript ?? Prisma.DbNull,
      } });
      groupIds.set(group.id, created.id);
    }
    const questions = source.questions.map(({ question, orderIndex }) => ({
      question, orderIndex, id: randomUUID(),
    }));
    await tx.question.createMany({ data: questions.map(({ id, question }) => ({
      id, groupId: question.groupId ? groupIds.get(question.groupId) ?? null : null, questionText: question.questionText,
      partNumber: question.partNumber, options: question.options as Prisma.InputJsonValue, correctAnswer: question.correctAnswer,
      explanation: question.explanation, difficulty: question.difficulty, tags: question.tags,
    })) });
    await tx.testQuestion.createMany({ data: questions.map(({ id, orderIndex }) => ({ testId: clone.id, questionId: id, orderIndex })) });
    await tx.questionWord.createMany({ data: questions.flatMap(({ id, question }) => question.vocabLinks.map(({ wordId }) => ({ questionId: id, wordId }))) });
    return clone;
  }, { timeout: 30_000 });
  return res.status(201).json({ success: true, data });
});

router.post('/tests/:id/questions', canEdit, async (req, res) => {
  const testId = String(req.params.id);
  const { questionId, questionText, partNumber, choices, correctAnswer, tags } = req.body ?? {};
  const part = validatePartNumber(partNumber);
  const answer = normalizeOption(correctAnswer);
  const options = part.ok ? validateOptions(choices, part.part) : null;
  if (typeof questionId !== 'string' && (!part.ok || !options?.ok || !answer || !options.options.some(({ id }) => id === answer) ||
      typeof questionText !== 'string' || !questionText.trim() || questionText.length > 2000)) {
    return res.status(400).json({ success: false, message: 'Thông tin câu mới không hợp lệ.' });
  }
  const data = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "tests" WHERE "id" = ${testId} FOR UPDATE`;
      const test = await tx.test.findFirst({ where: { id: testId, ...draftScope(req.user!.id, res.locals.staff), reviewState: 'DRAFT', status: 'DRAFT' } });
      if (!test) return null;
      let id: string;
      if (typeof questionId === 'string') {
        const original = await tx.question.findFirst({
          where: { id: questionId, ...bankScope(req.user!.id, res.locals.staff) }, include: { group: true, vocabLinks: true },
        });
        if (!original) return null;
        const group = original.group && await tx.questionGroup.create({ data: {
          testId, title: original.group.title, partNumber: original.group.partNumber, audioUrl: original.group.audioUrl,
          imageUrl: original.group.imageUrl, passageText: original.group.passageText, transcript: original.group.transcript ?? Prisma.DbNull,
        } });
        id = (await tx.question.create({ data: {
          questionText: original.questionText, partNumber: original.partNumber, correctAnswer: original.correctAnswer,
          options: original.options as Prisma.InputJsonValue, explanation: original.explanation, groupId: group?.id,
          difficulty: original.difficulty, tags: original.tags,
        } })).id;
        if (original.vocabLinks.length) await tx.questionWord.createMany({
          data: original.vocabLinks.map(({ wordId }) => ({ questionId: id, wordId })),
        });
      } else {
        if (!part.ok || !options?.ok || !answer) return null;
        id = (await tx.question.create({ data: {
          questionText: questionText.trim(), partNumber: part.part, correctAnswer: answer,
          options: options.options, tags: validateTags(tags),
        } })).id;
      }
      const last = await tx.testQuestion.findFirst({ where: { testId }, orderBy: { orderIndex: 'desc' }, select: { orderIndex: true } });
      return tx.testQuestion.create({ data: { testId, questionId: id, orderIndex: (last?.orderIndex ?? 0) + 1 } });
  });
  return res.status(data ? 201 : 409).json({ success: Boolean(data), data, message: data ? 'Đã thêm câu vào đề.' : 'Không thể thêm câu vào đề này.' });
});

router.patch('/tests/:id/questions/:questionId', canEdit, async (req, res) => {
  const testId = String(req.params.id);
  const questionId = String(req.params.questionId);
  const { questionText, explanation, choices, correctAnswer, difficulty, tags } = req.body ?? {};
  const answer = normalizeOption(correctAnswer);
  if (typeof questionText !== 'string' || !questionText.trim() || questionText.length > 2000 ||
      typeof explanation !== 'string' || explanation.length > 4000 || !answer ||
      !['EASY', 'MEDIUM', 'HARD'].includes(difficulty)) {
    return res.status(400).json({ success: false, message: 'Thông tin câu hỏi không hợp lệ.' });
  }
  const updated = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "tests" WHERE "id" = ${testId} FOR UPDATE`;
    const link = await tx.testQuestion.findFirst({
      where: { testId, questionId, test: { ...draftScope(req.user!.id, res.locals.staff), reviewState: 'DRAFT', status: 'DRAFT' } },
      select: { question: { select: { partNumber: true, _count: { select: { tests: true } } } } },
    });
    if (!link || link.question._count.tests !== 1) return null;
    const options = validateOptions(choices, link.question.partNumber);
    if (!options.ok || !options.options.some(option => option.id === answer)) return false;
    return tx.question.update({
      where: { id: questionId },
      data: { questionText: questionText.trim(), explanation: explanation.trim() || null,
        options: options.options, correctAnswer: answer, difficulty, tags: validateTags(tags) },
      select: { id: true },
    });
  });
  if (updated === false) return res.status(400).json({ success: false, message: 'Đáp án không hợp lệ cho Part này.' });
  if (!updated) return res.status(409).json({ success: false, message: 'Cần câu hỏi riêng của một đề nháp mà bạn có quyền sửa.' });
  return res.json({ success: true, data: updated });
});

router.patch('/tests/:id/workflow', async (req, res) => {
  const id = String(req.params.id);
  const action = req.body?.action;
  const staff = res.locals.staff as string;
  if (!['SUBMIT', 'APPROVE', 'RETURN', 'PUBLISH', 'UNPUBLISH'].includes(action)) return res.status(400).json({ success: false, message: 'Thao tác không hợp lệ.' });
  if (action === 'SUBMIT' && staff === 'REVIEWER') return res.status(403).json({ success: false, message: 'Thao tác này cần quyền biên tập.' });
  if (action !== 'SUBMIT' && !reviewers.includes(staff)) return res.status(403).json({ success: false, message: 'Chỉ người duyệt mới thực hiện được.' });
  if (action === 'PUBLISH' || action === 'UNPUBLISH') {
    Object.assign(req.params, { testId: id });
    req.body = { status: action === 'PUBLISH' ? 'PUBLISHED' : 'DRAFT' };
    return updateTestStatus(req, res);
  }
  const transition = action === 'SUBMIT' ? { from: 'DRAFT', to: 'IN_REVIEW' } as const
    : action === 'APPROVE' ? { from: 'IN_REVIEW', to: 'APPROVED' } as const : { from: { in: ['IN_REVIEW', 'APPROVED'] as ('IN_REVIEW' | 'APPROVED')[] }, to: 'DRAFT' } as const;
  const changed = await prisma.$transaction(async (tx) => {
    const result = await tx.test.updateMany({
      where: { id, ...draftScope(req.user!.id, staff), status: 'DRAFT', reviewState: transition.from, ...(action === 'SUBMIT' ? { questions: { some: {} } } : {}) },
      data: { reviewState: transition.to },
    });
    if (result.count) {
      const metadata = action === 'APPROVE' ? {
        hash: examContentHash(await readExam(tx, id, await tx.test.findUniqueOrThrow({ where: { id } }))),
      } : undefined;
      await tx.auditLog.create({ data: { actorId: req.user!.id, action: `TEST_REVIEW_${action}`, entity: 'Test', entityId: id, metadata } });
    }
    return result.count > 0;
  });
  return res.status(changed ? 200 : 409).json({ success: changed, message: changed ? 'Đã cập nhật trạng thái.' : 'Trạng thái đề đã thay đổi hoặc đề chưa có câu hỏi.' });
});

router.get('/tests/:id/versions', async (req, res) => {
  const data = await prisma.testVersion.findMany({
    where: { testId: String(req.params.id), test: readScope(req.user!.id, res.locals.staff) },
    orderBy: { number: 'desc' }, take: 20,
  });
  res.json({ success: true, data });
});

router.get('/questions', async (req, res) => {
  const term = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
  const tag = typeof req.query.tag === 'string' ? req.query.tag.trim().slice(0, 80) : '';
  const part = Number(req.query.part);
  const rows = await prisma.question.findMany({
    where: {
      ...bankScope(req.user!.id, res.locals.staff),
      ...(term ? { questionText: { contains: term, mode: 'insensitive' } } : {}),
      ...(tag ? { tags: { has: tag } } : {}),
      ...(part >= 1 && part <= 7 && Number.isInteger(part) ? { partNumber: part } : {}),
    },
    select: { id: true, questionText: true, partNumber: true, difficulty: true, tags: true, correctAnswer: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 40,
  });
  const distribution = await prisma.attemptAnswer.groupBy({
    by: ['questionId', 'selectedOption', 'isCorrect'],
    where: { questionId: { in: rows.map((row) => row.id) }, isCorrect: { not: null }, attempt: { status: 'SUBMITTED' } },
    _count: { _all: true },
  });
  const data = rows.map((row) => ({ ...row, distribution: distribution.filter(({ questionId }) => questionId === row.id).map((stat) => ({
    option: stat.selectedOption, correct: stat.isCorrect, count: stat._count._all,
  })) }));
  return res.json({ success: true, data });
});

router.get('/reports', async (_req, res) => {
  if (!reviewers.includes(res.locals.staff)) return res.status(403).json({ success: false, message: 'Chỉ người duyệt xem được báo lỗi.' });
  const data = await prisma.contentReport.findMany({ where: { resolvedAt: null }, orderBy: { createdAt: 'asc' }, take: 100 });
  return res.json({ success: true, data });
});

router.patch('/reports/:id', async (req, res) => {
  if (!reviewers.includes(res.locals.staff)) return res.status(403).json({ success: false, message: 'Chỉ người duyệt được xử lý báo lỗi.' });
  const result = await prisma.contentReport.updateMany({ where: { id: String(req.params.id) }, data: { resolvedAt: new Date() } });
  return res.status(result.count ? 200 : 404).json({ success: Boolean(result.count) });
});

export default router;
