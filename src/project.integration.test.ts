import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test, { after, type TestContext } from 'node:test';
import bcrypt from 'bcrypt';
import { app } from './app';
import { prisma } from './config/prisma';
import { hashToken, signAccessToken } from './utils/auth-tokens';
import { findTotpStep, sealTotp } from './utils/totp';
import { toVnDayKey } from './utils/streak';

const enabled = process.env.TOEIC_INTEGRATION_TESTS === '1';
const integration = { skip: !enabled };

after(async () => { await prisma.$disconnect(); });

test('access tokens issued in the same second differ within a session', (t) => {
  t.mock.method(Date, 'now', () => 1_800_000_000_000);
  const initial = signAccessToken('student', 'STUDENT', 'session');
  const refreshed = signAccessToken('student', 'STUDENT', 'session');
  assert.ok(initial !== refreshed, 'Refreshing must change the access token even in the same second');
});

async function client(t: TestContext) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return (path: string, token?: string, method = 'GET', body?: unknown) => fetch(
    `http://127.0.0.1:${address.port}/api/v1${path}`,
    {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined || body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    },
  );
}

async function makeStudent(t: TestContext, mustChangePassword = false) {
  const student = await prisma.user.create({
    data: { email: `${randomUUID()}@example.test`, fullName: 'Integration student', password: await bcrypt.hash('test-password', 4), mustChangePassword },
  });
  t.after(async () => {
    await prisma.testAttempt.deleteMany({ where: { userId: student.id } });
    await prisma.auditLog.deleteMany({ where: { actorId: student.id } });
    await prisma.user.delete({ where: { id: student.id } });
  });
  return { ...student, token: signAccessToken(student.id, student.role) };
}

async function makeExam(t: TestContext, status: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED') {
  const question = await prisma.question.create({
    data: {
      partNumber: 5, questionText: 'Original prompt', correctAnswer: 'A',
      options: [{ id: 'A', text: 'First' }, { id: 'B', text: 'Second' }],
    },
  });
  const exam = await prisma.test.create({
    data: { title: 'Integration exam', duration: 30, status, questions: { create: { orderIndex: 1, questionId: question.id } } },
  });
  t.after(async () => {
    await prisma.testAttempt.deleteMany({ where: { testId: exam.id } });
    await prisma.test.delete({ where: { id: exam.id } });
    await prisma.question.delete({ where: { id: question.id } });
  });
  return { exam, question };
}

test('a full standard attempt accepts answers only in the server phase', integration, async t => {
  const request = await client(t);
  const owner = await makeStudent(t);
  const { exam, question: reading } = await makeExam(t);
  const group = await prisma.questionGroup.create({ data: { partNumber: 2, audioUrl: '/exam-media/mock-01/response-1.mp3' } });
  const listening = await prisma.question.create({ data: { groupId: group.id, partNumber: 2, questionText: 'A prompt',
    correctAnswer: 'A', options: ['A. First', 'B. Second', 'C. Third'] } });
  t.after(async () => {
    await prisma.question.delete({ where: { id: listening.id } });
    await prisma.questionGroup.delete({ where: { id: group.id } });
  });
  await prisma.test.update({ where: { id: exam.id }, data: { format: 'STANDARD', duration: 120,
    questions: { create: { orderIndex: 2, questionId: listening.id } } } });
  const initial = await request('/tests/attempts/start', owner.token, 'POST', { testId: exam.id });
  assert.equal(initial.status, 200);
  const { data: attempt } = await initial.json();
  const answers = [
    { questionId: reading.id, selectedOption: 'A' },
    { questionId: listening.id, selectedOption: 'A' },
  ];
  const sync = (expectedRevision: number) => request(`/tests/attempts/${attempt.id}/sync`, owner.token, 'PATCH', { expectedRevision, answers });
  const first = await (await sync(0)).json();
  assert.deepEqual(first.savedQuestionIds, [listening.id]);
  await prisma.testAttempt.update({ where: { id: attempt.id }, data: { listeningDeadlineAt: new Date(Date.now() - 1000) } });
  const second = await (await sync(first.answerRevision)).json();
  assert.equal(second.listeningLocked, true);
  assert.deepEqual(second.savedQuestionIds, [reading.id]);
  const submit = await request(`/tests/attempts/${attempt.id}/submit`, owner.token, 'POST', { expectedRevision: second.answerRevision, answers: [] });
  assert.equal(submit.status, 200);
  const dashboard = await (await request('/dashboard/student', owner.token)).json();
  assert.equal(dashboard.data.currentRank, null);
});

test('mini test keeps passage groups and verified results update the study plan', integration, async t => {
  const request = await client(t);
  const owner = await makeStudent(t);
  const tag = randomUUID();
  const group = await prisma.questionGroup.create({ data: { partNumber: 6, passageText: 'One shared passage.' } });
  const inserted = await prisma.question.createManyAndReturn({ data: [5, 6, 6, 6, 6].map((part, i) => ({
    partNumber: part, groupId: part === 6 ? group.id : null, questionText: `Mini question ${i}`, correctAnswer: 'A',
    options: ['A. First', 'B. Second', 'C. Third', 'D. Fourth'], tags: [tag],
  })) });
  t.after(async () => {
    await prisma.question.deleteMany({ where: { id: { in: inserted.map(q => q.id) } } });
    await prisma.questionGroup.delete({ where: { id: group.id } });
  });
  const prepare = (mode: string) => request('/tests/practice/mini', owner.token, 'POST', { parts: [1, 5, 6], perPart: 3, tags: [tag], mode });
  const response = await prepare('random');
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.deepEqual(data.summary.map((row: { selected: number }) => row.selected), [0, 1, 4]);
  assert.ok(data.questions.every((q: { correctAnswer?: string }) => q.correctAnswer === undefined));
  const receipts: string[] = [];
  for (const ticket of data.tickets) {
    const graded = await request('/tests/practice/grade', owner.token, 'POST', {
      practiceTicket: ticket.token, answers: ticket.questionIds.map((questionId: string) => ({ questionId, selectedOption: 'B' })),
    });
    assert.equal(graded.status, 200);
    receipts.push(...(await graded.json()).data.results.map((row: { receipt: string }) => row.receipt));
  }
  const session = { kind: 'PRACTICE', total: 5, correct: 0, receipts, clientId: data.id };
  assert.equal((await request('/practice-sessions', owner.token, 'POST', session)).status, 201);
  assert.equal((await request('/practice-sessions', owner.token, 'POST', session)).status, 200);
  const plan = (await (await request('/study/plan', owner.token)).json()).data;
  assert.ok(plan.checked.includes('practice'));
  assert.equal(plan.practiceToday, 1);
  const report = (await (await request('/study/report', owner.token)).json()).data;
  assert.equal(report.accuracy.total, 5);
  assert.equal((await (await prepare('wrong')).json()).data.questions.length, 5);
});

test('study progress, word reviews and reminder preferences follow the account', integration, async (t) => {
  const request = await client(t);
  const owner = await makeStudent(t);
  const other = await makeStudent(t);
  const today = toVnDayKey(new Date());
  assert.equal((await request('/study/plan/tasks/vocab', owner.token, 'PUT', { done: true })).status, 200);
  assert.equal((await request(`/study/plan/daily/${today}`, owner.token, 'PUT')).status, 200);
  assert.equal((await request('/study/plan/placement/first', owner.token, 'PUT', { total: 10, correct: 7 })).status, 200);
  assert.equal((await request('/auth/profile', owner.token, 'PATCH', { targetScore: 800 })).status, 200);
  const plan = (await (await request('/study/plan', owner.token)).json()).data;
  assert.deepEqual(plan.checked, ['vocab']);
  assert.equal(plan.plan.length, 7);
  assert.equal(plan.history.at(-1).daily, true);
  assert.equal(plan.placement.value.correct, 7);
  assert.equal(plan.goals[0].value.targetScore, 800);
  assert.deepEqual((await (await request('/study/plan', other.token)).json()).data.checked, []);
  assert.equal((await request('/study/reminder', owner.token, 'PUT', { enabled: true, time: '19:00', channel: 'IN_APP', kind: 'VOCAB' })).status, 200);
  assert.equal((await request('/study/vocabulary/import', owner.token, 'POST', {
    words: [{ word: 'carry out', meaning: 'tiến hành', example: 'Carry out the plan.', collection: 'Office' }],
  })).status, 201);
  assert.equal((await (await request('/study/reminder', owner.token)).json()).data.dueVocabs, 1);
  assert.equal((await (await request('/study/reminder', other.token)).json()).data.preference, null);
  const library = (await (await request('/study/vocabulary', owner.token)).json()).data;
  assert.equal(library.words[0].example, 'Carry out the plan.');
  assert.equal((await request(`/vocab/${library.words[0].id}/review`, owner.token, 'PATCH', { isRemembered: false })).status, 200);
  assert.equal((await (await request('/study/vocabulary', owner.token)).json()).data.totals[0]._sum.missCount, 1);
  assert.equal((await request('/study/report', owner.token)).status, 200);
});

test('content approval, section attempts and comparison accept only the published version', integration, async (t) => {
  const request = await client(t);
  const editor = await makeStudent(t);
  const reviewer = await makeStudent(t);
  const learner = await makeStudent(t);
  const { exam, question } = await makeExam(t, 'DRAFT');
  await prisma.user.update({ where: { id: editor.id }, data: { contentRole: 'EDITOR' } });
  await prisma.user.update({ where: { id: reviewer.id }, data: { contentRole: 'REVIEWER' } });
  await prisma.test.update({ where: { id: exam.id }, data: { authorId: editor.id } });
  const workflow = (actor: string, action: string) => request(`/content/tests/${exam.id}/workflow`, actor, 'PATCH', { action });
  assert.equal((await request(`/content/tests/${exam.id}/preview`, learner.token)).status, 403);
  const editPath = `/content/tests/${exam.id}/questions/${question.id}`;
  const edit = { questionText: 'Edited draft', explanation: 'Example', correctAnswer: 'A', difficulty: 'HARD', tags: ['Office'],
    choices: Array.from('ABCD', id => ({ id, text: `Choice ${id}` })) };
  assert.equal((await request(editPath, reviewer.token, 'PATCH', edit)).status, 403);
  assert.equal((await request(editPath, editor.token, 'PATCH', edit)).status, 200);
  assert.equal((await workflow(editor.token, 'SUBMIT')).status, 200);
  assert.equal((await request(editPath, editor.token, 'PATCH', edit)).status, 409);
  assert.equal((await workflow(editor.token, 'APPROVE')).status, 403);
  assert.equal((await workflow(reviewer.token, 'APPROVE')).status, 200);
  await prisma.question.update({ where: { id: question.id }, data: { questionText: 'Edited after approval' } });
  assert.equal((await workflow(reviewer.token, 'PUBLISH')).status, 400);
  assert.equal((await workflow(reviewer.token, 'RETURN')).status, 200);
  assert.equal((await workflow(editor.token, 'SUBMIT')).status, 200);
  assert.equal((await workflow(reviewer.token, 'APPROVE')).status, 200);
  assert.equal((await workflow(reviewer.token, 'PUBLISH')).status, 200);
  assert.equal((await request('/tests/attempts/start', learner.token, 'POST', { testId: exam.id, section: 'LISTENING' })).status, 400);
  async function takeReading(selectedOption?: string) {
    const started = await request('/tests/attempts/start', learner.token, 'POST', { testId: exam.id, section: 'READING' });
    assert.equal(started.status, 200);
    const { data: attempt } = await started.json();
    assert.equal(attempt.test.section, 'READING');
    assert.equal(attempt.test.questions.length, 1);
    assert.equal(attempt.test.questions[0].questionText, 'Edited after approval');
    const path = `/tests/attempts/${attempt.id}`;
    const submitted = await request(`${path}/submit`, learner.token, 'POST', {
      expectedRevision: 0, partSeconds: { '5': 1, '2': 500 }, answers: selectedOption ? [{ questionId: question.id, selectedOption }] : [],
    });
    assert.equal(submitted.status, 200);
    assert.equal((await submitted.json()).data.totalScore, null);
    const { data: review } = await (await request(`${path}/review`, learner.token)).json();
    assert.deepEqual(review.partSeconds, { '5': 1 });
    return { attempt, review };
  }
  const first = await takeReading();
  const second = await takeReading('A');
  assert.equal(second.review.comparisons[0].id, first.attempt.id);
  assert.equal(second.review.comparisons[0].blank, 1);
  assert.equal((await request(`/study/mistakes/${question.id}`, learner.token, 'PUT', { note: 'Need more time', reason: 'TIME', pinned: true })).status, 200);
  assert.equal((await (await request('/study/mistakes/export', learner.token)).json()).data.length, 1);
  assert.equal((await request('/content/reports', learner.token, 'POST', {
    attemptId: first.attempt.id, questionId: question.id, category: 'QUESTION', message: 'Please check the prompt.',
  })).status, 201);
  assert.equal((await request('/content/reports', reviewer.token)).status, 200);
  assert.equal((await workflow(reviewer.token, 'UNPUBLISH')).status, 200);
  assert.equal((await workflow(editor.token, 'SUBMIT')).status, 200);
  assert.equal((await workflow(reviewer.token, 'APPROVE')).status, 200);
  assert.equal((await workflow(reviewer.token, 'PUBLISH')).status, 200);
  assert.deepEqual((await takeReading()).review.comparisons, []);
});

test('sessions can be revoked after refresh and admin two-step codes cannot be reused', integration, async (t) => {
  const request = await client(t);
  const user = await makeStudent(t);
  const other = await makeStudent(t);
  const password = 'test-password';
  const login = (otp?: string) => request('/auth/login', undefined, 'POST', { email: user.email, password, otp });
  await prisma.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } });
  const first = await (await login()).json();
  const second = await (await login()).json();
  const sessions = (await (await request('/account/sessions', first.token)).json()).data;
  assert.equal(sessions.length, 2);
  const secondSession = sessions.find((session: { current: boolean }) => !session.current);
  const rotated = await (await request('/auth/refresh', undefined, 'POST', { refreshToken: second.refreshToken })).json();
  assert.equal((await request('/auth/refresh', undefined, 'POST', { refreshToken: second.refreshToken })).status, 401);
  assert.equal((await request(`/account/sessions/${secondSession.id}`, other.token, 'DELETE')).status, 404);
  assert.equal((await request(`/account/sessions/${secondSession.id}`, first.token, 'DELETE')).status, 200);
  assert.equal((await request('/account', rotated.token)).status, 401);

  const sent = await request('/account/mfa/setup', first.token, 'POST', { password });
  assert.equal(sent.status, 200);
  assert.match((await sent.json()).data.secret, /^[A-Z2-7]{32}$/);
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(findTotpStep(secret, '287082', 59000), 1);
  await prisma.user.update({ where: { id: user.id }, data: { totpPendingSecret: sealTotp(secret) } });
  const codeAt = (step: number) => {
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(step));
    const output = createHmac('sha1', '12345678901234567890').update(message).digest();
    return ((output.readUInt32BE(output[19] & 15) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
  };
  const step = Math.floor(Date.now() / 30_000);
  assert.equal((await request('/account/mfa/confirm', first.token, 'POST', { code: codeAt(step) })).status, 200);
  assert.equal((await (await login()).json()).code, 'OTP_REQUIRED');
  assert.equal((await login(codeAt(step + 1))).status, 200);
  assert.equal((await login(codeAt(step + 1))).status, 403);

  const token = 'a'.repeat(64);
  await prisma.emailVerification.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });
  assert.equal((await request('/account/email/confirm', undefined, 'POST', { token })).status, 200);
  assert.equal((await request('/account/email/confirm', undefined, 'POST', { token })).status, 400);
  assert.ok((await (await request('/account', first.token)).json()).data.emailVerifiedAt);
});

test('saved listening excerpts use the granted practice question and belong to their learner', integration, async (t) => {
  const request = await client(t);
  const owner = await makeStudent(t);
  const other = await makeStudent(t);
  const tag = randomUUID();
  const group = await prisma.questionGroup.create({ data: {
    partNumber: 2, audioUrl: '/uploads/listening-test.wav',
    transcript: [{ startTime: 1, endTime: 4, text: 'This is an example.' }],
  } });
  const question = await prisma.question.create({ data: {
    groupId: group.id, partNumber: 2, questionText: 'Example prompt', correctAnswer: 'A', tags: [tag],
    options: [{ id: 'A', text: 'First' }, { id: 'B', text: 'Second' }, { id: 'C', text: 'Third' }],
  } });
  t.after(async () => {
    await prisma.question.delete({ where: { id: question.id } });
    await prisma.questionGroup.delete({ where: { id: group.id } });
  });
  const practice = await request(`/tests/practice?part=2&limit=1&tags=${tag}`, owner.token);
  assert.equal(practice.status, 200);
  const { data: { practiceTicket } } = await practice.json();
  const payload = { questionId: question.id, practiceTicket, start: 1, end: 4, label: 'Example' };
  assert.equal((await request('/study/listening', other.token, 'POST', payload)).status, 403);
  const saved = await request('/study/listening', owner.token, 'POST', payload);
  assert.equal(saved.status, 201);
  const { data } = await saved.json();
  assert.equal(data.value.text, 'This is an example.');
  assert.deepEqual((await (await request('/study/listening', other.token)).json()).data, []);
  await request(`/study/listening/${data.key}`, other.token, 'DELETE');
  assert.equal((await (await request('/study/listening', owner.token)).json()).data.length, 1);
  assert.equal((await request(`/study/listening/${data.key}`, owner.token, 'DELETE')).status, 200);
  assert.deepEqual((await (await request('/study/listening', owner.token)).json()).data, []);
});

test('exam revisions, late submit, and edits to source questions cannot change the frozen result', integration, async (t) => {
  const request = await client(t);
  const owner = await makeStudent(t);
  const stranger = await makeStudent(t);
  const { exam, question } = await makeExam(t);
  const start = await request('/tests/attempts/start', owner.token, 'POST', { testId: exam.id });
  assert.equal(start.status, 200);
  const { data: attempt } = await start.json();
  assert.equal(attempt.test.questions[0].correctAnswer, undefined);
  const history = await request('/tests/attempts/my-history', owner.token);
  assert.equal(history.status, 200);
  assert.equal((await history.json()).data.attempts[0].examSnapshot, undefined);
  const path = `/tests/attempts/${attempt.id}`;
  const answer = (selectedOption: string, expectedRevision: number) => ({
    expectedRevision, answers: [{ questionId: question.id, selectedOption }],
  });
  const concurrent = await Promise.all([
    request(`${path}/sync`, owner.token, 'PATCH', answer('A', 0)),
    request(`${path}/sync`, owner.token, 'PATCH', answer('A', 0)),
  ]);
  assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 409]);
  assert.equal((await request(`${path}/sync`, stranger.token, 'PATCH', answer('B', 1))).status, 404);
  await prisma.question.update({
    where: { id: question.id }, data: { questionText: 'Edited prompt', correctAnswer: 'B' },
  });
  await prisma.testAttempt.update({ where: { id: attempt.id }, data: { deadlineAt: new Date(Date.now() - 1000) } });
  const submissions = await Promise.all([
    request(`${path}/submit`, owner.token, 'POST', answer('B', 1)),
    request(`${path}/submit`, owner.token, 'POST', answer('B', 1)),
  ]);
  assert.ok(submissions.every((response) => response.status === 200));
  assert.equal((await request(`${path}/sync`, owner.token, 'PATCH', answer('B', 1))).status, 409);
  const result = await request(`${path}/review`, owner.token);
  const { data } = await result.json();
  assert.equal(data.isLate, true);
  assert.equal(data.details[0].questionText, 'Original prompt');
  assert.equal(data.details[0].correctAnswer, 'A');
  assert.equal(data.details[0].selectedOption, 'A');
  assert.equal(data.details[0].isCorrect, true);
});

test('password reset can only be consumed once and forced change gates private routes', integration, async (t) => {
  const request = await client(t);
  const student = await makeStudent(t, true);
  assert.equal((await request('/auth/profile', student.token)).status, 200);
  assert.equal((await request('/tests', student.token)).status, 403);
  const raw = randomUUID();
  await prisma.passwordResetToken.create({
    data: { tokenHash: hashToken(raw), userId: student.id, expiresAt: new Date(Date.now() + 60_000) },
  });
  const passwords = ['test-password-one', 'test-password-two'];
  const resets = await Promise.all(passwords.map((newPassword) =>
    request('/auth/reset-password', undefined, 'POST', { token: raw, newPassword }),
  ));
  assert.deepEqual(resets.map((response) => response.status).sort(), [200, 400]);
  const current = await prisma.user.findUniqueOrThrow({ where: { id: student.id } });
  assert.equal(current.mustChangePassword, false);
  assert.equal(await bcrypt.compare(passwords[resets.findIndex((response) => response.ok)], current.password), true);
});

test('practice grading requires an account-specific ticket and a session retry is idempotent', integration, async (t) => {
  const request = await client(t);
  const student = await makeStudent(t);
  const other = await makeStudent(t);
  const { question } = await makeExam(t);
  const { question: draftQuestion } = await makeExam(t, 'DRAFT');
  const tag = `integration-${randomUUID().slice(0, 8)}`;
  await prisma.question.updateMany({ where: { id: { in: [question.id, draftQuestion.id] } }, data: { tags: [tag] } });
  const set = await request(`/tests/practice?part=5&limit=20&tags=${tag}`, student.token);
  assert.equal(set.status, 200);
  const { data } = await set.json();
  assert.ok(data.questions.some((item: { id: string }) => item.id === question.id));
  assert.ok(data.questions.every((item: { id: string }) => item.id !== draftQuestion.id));
  const body = { practiceTicket: data.practiceTicket, answers: [{ questionId: question.id, selectedOption: 'A' }] };
  assert.equal((await request('/tests/practice/grade', other.token, 'POST', body)).status, 403);
  const grade = await request('/tests/practice/grade', student.token, 'POST', body);
  assert.equal(grade.status, 200);
  assert.equal((await grade.json()).data.results[0].isCorrect, true);
  const session = { clientId: randomUUID(), kind: 'PRACTICE', partNumber: 5, correct: 1, total: 1 };
  const writes = await Promise.all([
    request('/practice-sessions', student.token, 'POST', session),
    request('/practice-sessions', student.token, 'POST', session),
  ]);
  assert.deepEqual(writes.map((response) => response.status).sort(), [200, 201]);
  assert.equal(await prisma.practiceSession.count({ where: { userId: student.id, verified: true } }), 0);
});

test('a saved mistake review updates the notebook and study dashboard', integration, async (t) => {
  const request = await client(t);
  const student = await makeStudent(t);
  const { exam, question } = await makeExam(t);
  await prisma.testAttempt.create({
    data: {
      userId: student.id, testId: exam.id, status: 'SUBMITTED', timeRemaining: 0,
      submittedAt: new Date(Date.now() - 60_000),
      answers: { create: { questionId: question.id, selectedOption: 'B', isCorrect: false } },
    },
  });
  const initial = await request('/analytics/mistakes', student.token);
  assert.equal(initial.status, 200);
  assert.equal((await initial.json()).data.summary.unresolved, 1);
  const reviewed = await request('/analytics/mistakes/reviews', student.token, 'POST', {
    answers: [{ questionId: question.id, selectedOption: 'A' }],
  });
  assert.equal(reviewed.status, 200);
  const resolved = await request('/analytics/mistakes?status=resolved', student.token);
  assert.equal(resolved.status, 200);
  const { data } = await resolved.json();
  assert.equal(data.summary.resolved, 1);
  assert.ok(data.mistakes[0].nextReviewAt);
  assert.equal((await request('/dashboard/student', student.token)).status, 200);
});

test('admin previews and imports an XLSX file and uploads a WAV', integration, async (t) => {
  const request = await client(t);
  const { id } = await makeStudent(t);
  await prisma.user.update({ where: { id }, data: { role: 'ADMIN' } });
  const token = signAccessToken(id, 'ADMIN');
  const exam = await prisma.test.create({ data: { title: 'Import fixture', duration: 10 } });
  const group = await prisma.questionGroup.create({ data: { title: 'Media fixture', partNumber: 3, testId: exam.id } });
  t.after(async () => {
    const links = await prisma.testQuestion.findMany({ where: { testId: exam.id }, select: { questionId: true } });
    await prisma.test.delete({ where: { id: exam.id } });
    await prisma.question.deleteMany({ where: { id: { in: links.map((link) => link.questionId) } } });
  });
  const data = new FormData();
  const workbook = await readFile('e2e/fixtures/admin-import.xlsx');
  data.set('file', new Blob([new Uint8Array(workbook)], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }), 'admin-import.xlsx');
  const endpoint = `/admin/tests/${exam.id}/questions/import-excel`;
  const preview = await request(`${endpoint}?preview=true`, token, 'POST', data);
  assert.equal(preview.status, 200, await preview.clone().text());
  assert.equal((await preview.json()).data.count, 1);
  assert.equal(await prisma.testQuestion.count({ where: { testId: exam.id } }), 0);
  const imported = await request(endpoint, token, 'POST', data);
  assert.equal(imported.status, 201, await imported.clone().text());
  assert.equal(await prisma.testQuestion.count({ where: { testId: exam.id } }), 1);

  const wav = Buffer.alloc(46);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(38, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(2, 40);
  const media = new FormData();
  media.set('audio', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'fixture.wav');
  const mediaEndpoint = `/admin/question-groups/${group.id}/media`;
  const uploaded = await request(mediaEndpoint, token, 'POST', media);
  assert.equal(uploaded.status, 200, await uploaded.clone().text());
  const uploadUrl = new URL((await uploaded.json()).data.group.audioUrl, uploaded.url);
  try {
    const downloaded = await fetch(uploadUrl);
    assert.equal(downloaded.status, 200);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), wav);
  } finally {
    assert.equal((await request(mediaEndpoint, token, 'DELETE', { field: 'audioUrl' })).status, 200);
  }
  assert.equal((await fetch(uploadUrl)).status, 404);
});
