import { randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { prisma } from '../../src/config/prisma';
import { readExam, sliceExam } from '../../src/controllers/test-attempt.controller';
import { Prisma } from '../../src/generated/prisma/client';
import { validateOptions } from '../../src/utils/exam-validation';
import { STANDARD_DURATION_MIN, STANDARD_PART_COUNTS } from '../../src/utils/toeic-standard';
import type { QDef } from '../add-tests';
import { listeningDialogue, listeningResponse, listeningTalk, photoQuestion } from './series-listening';
import { grammarQuestion, readingCloze, readingMultiple, readingSingle } from './series-reading';
import { type Scenario } from './series-core';
import { seriesTargets } from './series-targets';

const mediaRoot = '/exam-media/full-series';
const mediaFolder = join(__dirname, '..', '..', 'public');
const examSections = ['FULL', 'LISTENING', 'READING'] as const;
const testShape = {
  questions: {
    orderBy: { orderIndex: 'asc' },
    include: { question: { include: { group: true, vocabLinks: { select: { wordId: true } } } } },
  },
} satisfies Prisma.TestInclude;

type Test = Prisma.TestGetPayload<{ include: typeof testShape }>;
type Link = Test['questions'][number];
type Group = NonNullable<Link['question']['group']>;
type Cue = { file: string; lines: string[]; pause: number; dialogue?: boolean; voices?: ('M' | 'W')[] };
type Timing = Record<string, { text: string; startTime: number; endTime: number }[]>;
type GroupPlan = {
  part: number;
  title: string;
  oldGroup?: Group;
  linked: Link[];
  questions: QDef[];
  passage?: string;
  imageUrl?: string;
  multiple?: boolean;
  audio?: Cue;
};

function optionsFor(link: Link) {
  const stored = link.question.options;
  let options = stored;
  if (typeof stored === 'string') {
    try { options = JSON.parse(stored); } catch { options = stored.split(/\r?\n/); }
  }
  const result = validateOptions(options, link.question.partNumber);
  if (!result.ok || !result.options.some(option => option.id === link.question.correctAnswer)) {
    throw new Error(`Invalid existing question ${link.question.id}`);
  }
  return result.options.map(({ id, text }) => `${id}. ${text}`);
}

function scriptLines(group: Group) {
  if (!Array.isArray(group.transcript)) throw new Error(`Missing transcript for ${group.title}`);
  return group.transcript.map(segment => {
    if (!segment || typeof segment !== 'object' || !('text' in segment) || typeof segment.text !== 'string' || !segment.text.trim()) {
      throw new Error(`Invalid transcript for ${group.title}`);
    }
    return segment.text.trim();
  });
}

function buildPlan(test: Test, target: typeof seriesTargets[number]) {
  const part = (number: number) => test.questions.filter(link => link.question.partNumber === number);
  const prefix = `mock-${String(target.number).padStart(2, '0')}`;
  const groups: GroupPlan[] = [];

  const add = (partNumber: number, slot: string, scenario: Scenario, imageUrl?: string, multiple = false) => {
    const lines = scenario.lines;
    const audio = lines ? {
      file: `${prefix}-${slot}`, lines, dialogue: partNumber === 3, pause: partNumber <= 2 ? 0.85 : 0.5,
    } : undefined;
    groups.push({ part: partNumber, title: scenario.title, linked: [], questions: scenario.questions,
      passage: scenario.passage, imageUrl, audio, multiple });
  };

  for (let i = 0; i < 6; i += 1) {
    const q = photoQuestion(target.number, i);
    add(1, `photo-${i + 1}`, { title: `Photograph ${i + 1}`, lines: q.options, questions: [q] },
      `/exam-media/mock-01/photo-${i + 1}.jpg`);
  }
  for (const [index, link] of part(2).entries()) {
    if (link.question.group) throw new Error('Existing Part 2 question unexpectedly belongs to a group.');
    groups.push({ part: 2, title: `Short response ${index + 1}`, linked: [link], questions: [],
      audio: { file: `${prefix}-existing-response-${index + 1}`, lines: [link.question.questionText, ...optionsFor(link)], pause: 0.85 } });
  }
  for (let i = 0; i < 25 - part(2).length; i += 1) {
    const q = listeningResponse(target.number, i);
    add(2, `response-${i + 1}`, { title: `Short response ${part(2).length + i + 1}`, lines: [q.text, ...q.options], questions: [q] });
  }
  for (const partNumber of [3, 4]) {
    const bucket = new Map<string, Link[]>();
    for (const link of part(partNumber)) {
      const group = link.question.group;
      if (!group || group.testId !== test.id) throw new Error(`Part ${partNumber} requires a group belonging to the test.`);
      bucket.set(group.id, [...(bucket.get(group.id) ?? []), link]);
    }
    for (const [index, linked] of Array.from(bucket.values()).entries()) {
      const oldGroup = linked[0].question.group!;
      if (linked.length !== 3) throw new Error(`Existing listening group ${oldGroup.title} must have three questions.`);
      const turns = partNumber === 3 ? oldGroup.passageText?.split(/\r?\n/).map(line => line.match(/^\s*([MW]):\s*(.+)$/)) : undefined;
      const explicit = turns?.length && turns.every(Boolean) ? turns as RegExpMatchArray[] : undefined;
      groups.push({
        part: partNumber, oldGroup, title: oldGroup.title ?? `Part ${partNumber}`, linked, questions: [],
        audio: { file: `${prefix}-existing-part-${partNumber}-${index + 1}`, dialogue: partNumber === 3, pause: 0.5,
          lines: [...(explicit ? explicit.map(turn => turn[2]) : scriptLines(oldGroup)), ...linked.map(link => link.question.questionText)],
          voices: explicit?.map(turn => turn[1] as 'M' | 'W') },
      });
    }
    const total = STANDARD_PART_COUNTS[partNumber] / 3;
    for (let i = 0; i < total - bucket.size; i += 1) {
      const factory = partNumber === 3 ? listeningDialogue : listeningTalk;
      const scenario = factory(target.number, (i + bucket.size) % total);
      add(partNumber, `part-${partNumber}-${i + 1}`,
        { ...scenario, lines: [...scenario.lines!, ...scenario.questions.map(q => q.text)] });
    }
  }
  const existingOther = test.questions.filter(link => link.question.partNumber >= 5);
  const solo = Array.from({ length: 30 - part(5).length }, (_, index) => grammarQuestion(target.number, index));
  if (part(6).length % 4 !== 0) throw new Error('Existing Part 6 questions must be grouped in sets of four.');
  for (let i = 0; i < (16 - part(6).length) / 4; i += 1) add(6, '', readingCloze(target.number, i));

  // Only the original workplace Part 7 exercise contains multiple-document sets.
  const originalMulti = target.number === 11 ? part(7).length : 0;
  for (const [remaining, max, factory, multiple] of [
    [29 - (part(7).length - originalMulti), 4, readingSingle, false],
    [25 - originalMulti, 5, readingMultiple, true],
  ] as const) {
    if (remaining < 0) throw new Error('Existing Part 7 counts exceed the standard.');
    let left = remaining;
    for (let index = 0; left; index += 1) {
      const scenario = factory(target.number, index);
      const take = left === max + 1 ? max - 1 : Math.min(left, max);
      add(7, '', { ...scenario, questions: scenario.questions.slice(0, take) }, undefined, multiple);
      left -= take;
    }
  }

  const originalIds = new Set([...existingOther.map(link => link.id), ...groups.flatMap(group => group.linked.map(link => link.id))]);
  if (originalIds.size !== test.questions.length) throw new Error(`Incomplete plan for ${test.title}`);
  for (const link of test.questions) optionsFor(link);
  for (const [number, count] of Object.entries(STANDARD_PART_COUNTS)) {
    const actual = existingOther.filter(link => link.question.partNumber === Number(number)).length
      + solo.filter(q => q.part === Number(number)).length
      + groups.filter(group => group.part === Number(number)).reduce((sum, group) => sum + group.questions.length + group.linked.length, 0);
    if (actual !== count) throw new Error(`Part ${number}: expected ${count}, got ${actual}`);
  }
  const cues = groups.flatMap(group => group.audio ? [group.audio] : []);
  if (cues.length !== 54) throw new Error(`Expected 54 listening files for ${test.title}`);
  return { test, target, groups, solo, existingOther, cues, originalMulti };
}

type Plan = ReturnType<typeof buildPlan>;

function validateMedia(plan: Plan, timing: Timing) {
  for (const cue of plan.cues) {
    const segments = timing[cue.file];
    if (!segments || segments.length !== cue.lines.length ||
        segments.some((segment, index) => segment.text !== cue.lines[index] ||
          !Number.isFinite(segment.startTime) || !Number.isFinite(segment.endTime) || segment.startTime >= segment.endTime)) {
      throw new Error(`Transcript does not match ${cue.file}`);
    }
  }
  for (const group of plan.groups) {
    for (const url of [group.imageUrl, group.audio && `${mediaRoot}/${group.audio.file}.mp3`]) {
      if (url && statSync(join(mediaFolder, url.slice(1))).size < 512) throw new Error(`Missing or invalid media ${url}`);
    }
  }
}

async function keepPracticeQuestions(tx: Prisma.TransactionClient, plan: Plan, timing: Timing) {
  const cues = new Map(plan.groups.flatMap(group => group.audio ? group.linked.map(link => [link.questionId, group.audio!] as const) : []));
  const groups = new Map<string, Prisma.QuestionGroupCreateManyInput>();
  const questions: Prisma.QuestionCreateManyInput[] = [];
  const words: Prisma.QuestionWordCreateManyInput[] = [];
  for (const link of plan.test.questions) {
    const q = link.question;
    const audio = cues.get(q.id);
    const key = q.groupId ?? audio?.file;
    let groupId: string | null = null;
    if (key) {
      let group = groups.get(key);
      if (!group) {
        group = {
          id: randomUUID(), title: q.group?.title ?? q.questionText, partNumber: q.partNumber,
          imageUrl: q.group?.imageUrl, passageText: q.group?.passageText,
          audioUrl: audio ? `${mediaRoot}/${audio.file}.mp3` : q.group?.audioUrl,
          transcript: audio ? timing[audio.file] : q.group?.transcript ?? Prisma.DbNull,
        };
        groups.set(key, group);
      }
      groupId = group.id!;
    }
    const id = randomUUID();
    questions.push({ id, groupId, partNumber: q.partNumber, questionText: q.questionText,
      options: q.options as Prisma.InputJsonValue, correctAnswer: q.correctAnswer, explanation: q.explanation,
      tags: q.tags, difficulty: q.difficulty });
    for (const { wordId } of q.vocabLinks) words.push({ questionId: id, wordId });
  }
  if (groups.size) await tx.questionGroup.createMany({ data: Array.from(groups.values()) });
  await tx.question.createMany({ data: questions });
  if (words.length) await tx.questionWord.createMany({ data: words });
}

async function upgrade(tx: Prisma.TransactionClient, plan: Plan, timing: Timing) {
  const { test, target, groups, solo, existingOther, originalMulti } = plan;
  const before = await readExam(tx, test.id, test);
  const last = await tx.testVersion.findFirst({ where: { testId: test.id }, orderBy: { number: 'desc' }, select: { number: true } });
  if (!last) await tx.testVersion.create({
    data: { testId: test.id, number: 1, snapshot: before as unknown as Prisma.InputJsonValue },
  });
  for (const section of examSections) {
    const frozen = sliceExam(before, section);
    await tx.testAttempt.updateMany({
      where: { testId: test.id, section, examSnapshot: { equals: Prisma.DbNull } },
      data: { examSnapshot: frozen as unknown as Prisma.InputJsonValue },
    });
    await tx.$executeRaw`
      UPDATE "test_attempts" SET "deadlineAt" = "startedAt" + (${frozen.duration} * INTERVAL '1 minute')
      WHERE "testId" = ${test.id} AND "section" = ${section}::"ExamSection" AND "status" = 'IN_PROGRESS' AND "deadlineAt" IS NULL
    `;
  }
  await keepPracticeQuestions(tx, plan, timing);

  const groupCreates: Prisma.QuestionGroupCreateManyInput[] = [];
  const questionCreates: Prisma.QuestionCreateManyInput[] = [];
  const linkCreates: Prisma.TestQuestionCreateManyInput[] = [];
  const existing = new Map<number, Link[]>();
  const newQuestions = new Map<number, { id: string; q: QDef; groupId: string | null; multiple: boolean }[]>();
  const keep = (link: Link) => {
    const part = link.question.partNumber;
    existing.set(part, [...(existing.get(part) ?? []), link]);
  };
  const queue = (q: QDef, groupId: string | null, multiple = false) => {
    newQuestions.set(q.part, [...(newQuestions.get(q.part) ?? []), { id: randomUUID(), q, groupId, multiple }]);
  };
  for (const link of existingOther) keep(link);
  for (const q of solo) queue(q, null);
  const attach: { questionId: string; groupId: string }[] = [];
  for (const group of groups) {
    const audioUrl = group.audio && `${mediaRoot}/${group.audio.file}.mp3`;
    const transcript = group.audio ? timing[group.audio.file] : undefined;
    const groupId = group.oldGroup?.id ?? randomUUID();
    if (group.oldGroup) {
      await tx.questionGroup.update({ where: { id: groupId }, data: { audioUrl, transcript, passageText: null } });
    } else {
      groupCreates.push({ id: groupId, testId: test.id, partNumber: group.part, title: group.title,
        imageUrl: group.imageUrl, passageText: group.passage, audioUrl, transcript });
      for (const link of group.linked) attach.push({ questionId: link.questionId, groupId });
    }
    for (const link of group.linked) keep(link);
    for (const q of group.questions) queue(q, groupId, group.multiple);
  }
  await tx.questionGroup.createMany({ data: groupCreates });
  for (const item of attach) await tx.question.update({ where: { id: item.questionId }, data: { groupId: item.groupId } });

  // Move old links out of the target range so the unique per-test order index stays valid.
  await tx.testQuestion.updateMany({ where: { testId: test.id }, data: { orderIndex: { increment: 1000 } } });
  let orderIndex = 0;
  const moveOld = async (links: Link[]) => {
    for (const link of links) await tx.testQuestion.update({ where: { id: link.id }, data: { orderIndex: ++orderIndex } });
  };
  const moveNew = (items: NonNullable<ReturnType<typeof newQuestions.get>>) => {
    for (const { id, q, groupId } of items) {
      questionCreates.push({ id, groupId, partNumber: q.part, questionText: q.text, options: q.options,
        correctAnswer: q.correct, explanation: q.explanation, difficulty: q.difficulty ?? 'MEDIUM', tags: q.tags });
      linkCreates.push({ testId: test.id, questionId: id, orderIndex: ++orderIndex });
    }
  };
  for (let part = 1; part <= 7; part += 1) {
    const old = existing.get(part) ?? [];
    const fresh = newQuestions.get(part) ?? [];
    if (part === 7 && originalMulti) {
      moveNew(fresh.filter(item => !item.multiple));
      await moveOld(old);
      moveNew(fresh.filter(item => item.multiple));
    } else {
      await moveOld(old);
      moveNew(fresh);
    }
  }
  await tx.question.createMany({ data: questionCreates });
  await tx.testQuestion.createMany({ data: linkCreates });
  const updated = await tx.test.update({
    where: { id: test.id },
    data: {
      title: target.title, duration: STANDARD_DURATION_MIN, format: 'STANDARD', status: 'PUBLISHED', reviewState: 'PUBLISHED',
      description: `Mở rộng từ “${target.originalTitle}”. Đề mô phỏng 200 câu, Listening 100 câu và Reading 100 câu. Phần nghe dùng giọng tổng hợp.`,
    },
  });
  const published = await readExam(tx, updated.id, updated);
  await tx.testVersion.create({
    data: { testId: test.id, number: (last?.number ?? 1) + 1, snapshot: published as unknown as Prisma.InputJsonValue },
  });
  return { title: updated.title, retained: test.questions.length, added: questionCreates.length };
}

async function collect(tx: Prisma.TransactionClient, lock: boolean) {
  const plans: Plan[] = [];
  for (const target of seriesTargets) {
    const matches = await tx.test.findMany({
      where: { title: { in: [target.originalTitle, target.title] } }, select: { id: true },
    });
    if (matches.length !== 1) throw new Error(`Expected one source test named ${target.originalTitle}`);
    const [{ id }] = matches;
    if (lock) await tx.$queryRaw`SELECT "id" FROM "tests" WHERE "id" = ${id} FOR UPDATE`;
    const test = await tx.test.findUniqueOrThrow({ where: { id }, include: testShape });
    if (test.title === target.title && test.format === 'STANDARD' && test.questions.length === 200) continue;
    if (test.title !== target.originalTitle || test.format !== 'CUSTOM' || test.status !== 'PUBLISHED') {
      throw new Error(`Unexpected test state: ${test.title}`);
    }
    if (lock) {
      const shared = await tx.testQuestion.count({
        where: { testId: { not: id }, questionId: { in: test.questions.map(link => link.questionId) } },
      });
      if (shared) throw new Error(`Source questions are shared with another test: ${test.title}`);
    }
    plans.push(buildPlan(test, target));
  }
  return plans;
}

async function main() {
  const dbHost = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid').hostname;
  if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(dbHost)) {
    throw new Error('The series can only be imported into local PostgreSQL.');
  }
  if (process.argv.includes('--manifest')) {
    const plans = await prisma.$transaction(tx => collect(tx, false), { timeout: 30_000 });
    process.stdout.write(JSON.stringify(plans.flatMap(plan => plan.cues)));
    return;
  }
  const timing: Timing = JSON.parse(readFileSync(join(__dirname, 'series-timing.json'), 'utf8'));
  const results = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(193059254)`;
    const plans = await collect(tx, true);
    for (const plan of plans) validateMedia(plan, timing);
    const changed = [];
    for (const plan of plans) changed.push(await upgrade(tx, plan, timing));
    return changed;
  }, { timeout: 120_000 });
  console.log(JSON.stringify({ upgraded: results, alreadyReady: seriesTargets.length - results.length }, null, 2));
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
