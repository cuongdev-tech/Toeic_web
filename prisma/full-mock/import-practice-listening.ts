import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { prisma } from '../../src/config/prisma';
import { Prisma } from '../../src/generated/prisma/client';
import { readExam, sliceExam } from '../../src/controllers/test-attempt.controller';
import { checkExamQuality } from '../../src/utils/exam-quality';
import { examPhotoReplacements, practiceListening, practiceMediaRoot } from './practice-listening';
import { seriesTargets } from './series-targets';

type Segment = { startTime: number; endTime: number; text: string };
type Bundle = typeof practiceListening[number];

function withMedia(bundle: Bundle, timing: Record<string, Segment[]>) {
  const audioUrl = `${practiceMediaRoot}/${bundle.file}.mp3`;
  for (const url of [audioUrl, bundle.imageUrl]) {
    if (url && statSync(join(__dirname, '..', '..', 'public', url.slice(1))).size < 512) throw new Error(`Tệp media chưa sẵn sàng: ${url}`);
  }
  const transcript = timing[bundle.file];
  if (!transcript || transcript.length !== bundle.lines.length ||
      transcript.some((segment, index) => segment.text !== bundle.lines[index] || segment.endTime <= segment.startTime)) {
    throw new Error(`Transcript không khớp audio: ${bundle.file}`);
  }
  return { ...bundle, audioUrl, transcript };
}

async function rotateMockPhotos(tx: Prisma.TransactionClient, timing: Record<string, Segment[]>) {
  let count = 0;
  for (const target of seriesTargets) {
    const test = await tx.test.findFirstOrThrow({ where: { title: target.title, status: 'PUBLISHED', format: 'STANDARD' } });
    await tx.$queryRaw`SELECT "id" FROM "tests" WHERE "id" = ${test.id} FOR UPDATE`;
    const replacements = examPhotoReplacements.filter(item => item.exam === target.number);
    const links = await tx.testQuestion.findMany({
      where: { testId: test.id, orderIndex: { in: replacements.map(item => item.order) } },
      select: { id: true, orderIndex: true, questionId: true, question: { select: { partNumber: true } } },
    });
    if (links.length !== replacements.length || links.some(link => link.question.partNumber !== 1)) {
      throw new Error(`Các vị trí cần đổi không thuộc Part 1 của ${test.title}.`);
    }
    if (replacements.every(item => links.find(link => link.orderIndex === item.order)?.questionId === `exam-listening-${item.bundle.file}`)) continue;
    const previous = await readExam(tx, test.id, test);
    const last = await tx.testVersion.findFirst({ where: { testId: test.id }, orderBy: { number: 'desc' }, select: { number: true } });
    if (!last) await tx.testVersion.create({ data: {
      testId: test.id, number: 1, snapshot: previous as unknown as Prisma.InputJsonValue,
    } });
    for (const section of ['FULL', 'LISTENING', 'READING'] as const) {
      await tx.testAttempt.updateMany({
        where: { testId: test.id, section, examSnapshot: { equals: Prisma.DbNull } },
        data: { examSnapshot: sliceExam(previous, section) as unknown as Prisma.InputJsonValue },
      });
    }
    for (const { order, bundle } of replacements) {
      const media = withMedia(bundle, timing);
      const id = `exam-listening-${media.file}`;
      const q = media.questions[0];
      await tx.questionGroup.createMany({ skipDuplicates: true, data: [{
        id, title: media.title, testId: test.id, partNumber: 1, audioUrl: media.audioUrl,
        imageUrl: media.imageUrl, transcript: media.transcript,
      }] });
      await tx.question.createMany({ skipDuplicates: true, data: [{
        id, groupId: id, partNumber: 1, questionText: q.text, options: q.options,
        correctAnswer: q.correct, explanation: q.explanation, tags: q.tags,
      }] });
      await tx.testQuestion.update({ where: { id: links.find(link => link.orderIndex === order)!.id }, data: { questionId: id } });
    }
    const snapshot = await readExam(tx, test.id, test);
    const quality = await checkExamQuality(snapshot);
    if (quality.errors) throw new Error(`Phiên bản mới của ${test.title} có ${quality.errors} lỗi.`);
    await tx.testVersion.create({ data: {
      testId: test.id, number: (last?.number ?? 1) + 1, snapshot: snapshot as unknown as Prisma.InputJsonValue,
    } });
    count++;
  }
  return count;
}

async function main() {
  const host = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid').hostname;
  if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(host)) {
    throw new Error('Chỉ nạp kho luyện này vào database local.');
  }
  const timing = JSON.parse(readFileSync(join(__dirname, 'practice-timing.json'), 'utf8')) as Record<string, Segment[]>;
  const items = practiceListening.map(bundle => ({ ...withMedia(bundle, timing), id: `practice-listening-${bundle.file}` }));
  const result = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(193059254)`;
    let count = 0;
    for (const item of items) {
      await tx.questionGroup.createMany({ skipDuplicates: true, data: [{
        id: item.id, title: item.title, partNumber: item.questions[0].part,
        audioUrl: item.audioUrl, imageUrl: item.imageUrl, transcript: item.transcript,
      }] });
      const created = await tx.question.createMany({ skipDuplicates: true, data: item.questions.map((q, index) => ({
        id: `${item.id}-${index + 1}`, groupId: item.id, partNumber: q.part, questionText: q.text, options: q.options,
        correctAnswer: q.correct, explanation: q.explanation, tags: q.tags, difficulty: q.difficulty ?? 'MEDIUM',
      })) });
      count += created.count;
    }
    const updated = process.argv.includes('--rotate-mocks') ? await rotateMockPhotos(tx, timing) : 0;
    return { count, updated };
  }, { timeout: 90_000 });
  console.log(`Đã nạp ${result.count} câu luyện mới và cập nhật ảnh cho ${result.updated} đề.`);
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
