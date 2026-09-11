import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STANDARD_DURATION_MIN,
  STANDARD_LISTENING_MIN,
  STANDARD_PART_COUNTS,
  STANDARD_READING_MIN,
  STANDARD_TOTAL_QUESTIONS,
  buildStructureReport,
  resolveListeningDeadline,
} from './toeic-standard';

test('bang chuan cong dung 200 cau / 120 phut (Nghe 45 + Doc 75)', () => {
  const total = Object.values(STANDARD_PART_COUNTS).reduce((s, n) => s + n, 0);
  assert.equal(total, STANDARD_TOTAL_QUESTIONS);
  assert.equal(STANDARD_DURATION_MIN, 120);
  assert.equal(STANDARD_LISTENING_MIN + STANDARD_READING_MIN, 120);
  assert.deepEqual(STANDARD_PART_COUNTS, { 1: 6, 2: 25, 3: 39, 4: 30, 5: 30, 6: 16, 7: 54 });
});

test('de du 200 cau chuan thi compliant, khong canh bao', () => {
  const report = buildStructureReport({ ...STANDARD_PART_COUNTS }, 'STANDARD');
  assert.equal(report.compliant, true);
  assert.equal(report.total, 200);
  assert.deepEqual(report.warnings, []);
});

test('de thieu cau thi bao dung Part thieu', () => {
  const report = buildStructureReport({ 1: 6, 2: 10, 5: 30 }, 'CUSTOM');
  assert.equal(report.compliant, false);
  assert.equal(report.total, 46);
  assert.ok(report.warnings.join(' ').includes('Part 2: 10/25'));
  const part2 = report.parts.find((p) => p.part === 2);
  assert.equal(part2?.ok, false);
  assert.equal(report.parts.find((p) => p.part === 1)?.ok, true);
});

test('de rong thi canh bao rieng', () => {
  const report = buildStructureReport({}, 'CUSTOM');
  assert.equal(report.compliant, false);
  assert.ok(report.warnings.join(' ').includes('chua co cau hoi'));
});

test('moc het gio Nghe uu tien listeningDeadlineAt, fallback +45 phut', () => {
  const startedAt = new Date('2026-01-01T00:00:00Z');
  const explicit = new Date('2026-01-01T00:45:00Z');
  assert.equal(resolveListeningDeadline({ startedAt, listeningDeadlineAt: explicit }).getTime(), explicit.getTime());
  assert.equal(
    resolveListeningDeadline({ startedAt, listeningDeadlineAt: null }).getTime(),
    startedAt.getTime() + 45 * 60 * 1000,
  );
});
