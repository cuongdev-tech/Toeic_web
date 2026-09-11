import assert from 'node:assert/strict';
import test from 'node:test';
import { LISTENING_TABLE, READING_TABLE } from './score-tables';
import { calculateSectionScores, convertListeningScore, convertReadingScore } from './scoring';

test('score tables có đúng hình dạng (101 mốc, đơn điệu, 5-495)', () => {
  for (const table of [LISTENING_TABLE, READING_TABLE]) {
    assert.equal(table.length, 101);
    assert.equal(table[0], 5);
    assert.equal(table[100], 495);
    for (let i = 1; i < table.length; i++) {
      assert.ok(table[i] >= table[i - 1], `mốc ${i}: ${table[i]} < ${table[i - 1]}`);
    }
  }
});

test('hai kỹ năng có đường cong khác nhau (phi tuyến như ETS)', () => {
  // Cùng 50/100 nhưng Listening và Reading cho điểm khác nhau
  assert.notEqual(convertListeningScore(50, 100), convertReadingScore(50, 100));
  // Không tuyến tính: nửa số câu không cho nửa số điểm khoảng 5-495
  assert.notEqual(convertListeningScore(50, 100), Math.round((5 + 495) / 2));
});

test('section rỗng trả null thay vì bịa điểm, đề rỗng tổng null', () => {
  assert.equal(convertListeningScore(0, 0), null);
  assert.equal(convertReadingScore(5, 0), null);
  assert.deepEqual(calculateSectionScores(10, 50, 0, 0), {
    listeningScore: convertListeningScore(10, 50),
    readingScore: null,
    totalScore: convertListeningScore(10, 50),
  });
  assert.deepEqual(calculateSectionScores(0, 0, 0, 0), {
    listeningScore: null,
    readingScore: null,
    totalScore: null,
  });
});

test('chặn NaN/Infinity/âm, kẹp correct vượt total', () => {
  assert.equal(convertListeningScore(NaN, 100), null);
  assert.equal(convertListeningScore(50, NaN), null);
  assert.equal(convertListeningScore(Infinity, 100), null);
  assert.equal(convertListeningScore(-2, 100), null);
  assert.equal(convertListeningScore(50, -100), null);
  assert.equal(convertListeningScore(120, 100), 495);
  assert.equal(convertReadingScore(120, 100), 495);
});

test('nội suy theo tỷ lệ khi đề ít hơn 100 câu', () => {
  // 25/50 = 50% phải bằng 50/100
  assert.equal(convertListeningScore(25, 50), convertListeningScore(50, 100));
  assert.equal(convertReadingScore(25, 50), convertReadingScore(50, 100));
});

test('biên full điểm và 0 điểm', () => {
  assert.equal(convertListeningScore(100, 100), 495);
  assert.equal(convertReadingScore(100, 100), 495);
  assert.equal(convertListeningScore(0, 100), 5);
  assert.equal(convertReadingScore(0, 100), 5);
});
