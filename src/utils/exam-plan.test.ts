import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeExamNumbers,
  dailyLoad,
  parseExamDate,
  toExamDateInputValue,
} from './exam-plan';

const NOW = new Date('2026-09-12T12:00:00+07:00'); // trưa giờ VN

test('parseExamDate nhận YYYY-MM-DD hợp lệ, neo 00:00 giờ VN', () => {
  const res = parseExamDate('2026-10-01', NOW);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.date?.toISOString(), '2026-09-30T17:00:00.000Z');
    assert.equal(toExamDateInputValue(res.date as Date), '2026-10-01');
  }
});

test('parseExamDate cho xóa ngày (null/rỗng) và từ chối rác', () => {
  assert.deepEqual(parseExamDate(null, NOW), { ok: true, date: null });
  assert.deepEqual(parseExamDate('', NOW), { ok: true, date: null });
  assert.equal(parseExamDate('01/10/2026', NOW).ok, false);
  assert.equal(parseExamDate('2026-13-40', NOW).ok, false);
  assert.equal(parseExamDate(123, NOW).ok, false);
});

test('parseExamDate chặn ngày quá khứ và quá 2 năm', () => {
  assert.equal(parseExamDate('2026-09-11', NOW).ok, false);
  assert.equal(parseExamDate('2026-09-12', NOW).ok, true); // hôm nay được
  assert.equal(parseExamDate('2028-09-12', NOW).ok, false);
});

test('computeExamNumbers chưa đặt ngày thì daysLeft/pace null', () => {
  const n = computeExamNumbers(null, 800, 600, NOW);
  assert.equal(n.daysLeft, null);
  assert.equal(n.pacePerDay, null);
  assert.equal(n.gap, 200);
  assert.equal(n.arrived, false);
});

test('computeExamNumbers tính ngày còn lại và nhịp điểm/ngày', () => {
  const exam = new Date('2026-09-22T00:00:00+07:00'); // còn 10 ngày
  const n = computeExamNumbers(exam, 800, 600, NOW);
  assert.equal(n.daysLeft, 10);
  assert.equal(n.gap, 200);
  assert.equal(n.pacePerDay, 20);
  assert.equal(n.arrived, false);
});

test('computeExamNumbers gap không âm và arrived khi đến ngày', () => {
  const exam = new Date('2026-09-12T00:00:00+07:00');
  const n = computeExamNumbers(exam, 700, 850, NOW);
  assert.equal(n.gap, 0);
  assert.equal(n.arrived, true);
  assert.equal(n.daysLeft, 0);
});

test('dailyLoad tăng tải khi gần thi', () => {
  assert.deepEqual(dailyLoad(null), { dailyQuestions: 20, dailyVocabs: 10 });
  assert.ok(dailyLoad(5).dailyQuestions > dailyLoad(60).dailyQuestions);
});
