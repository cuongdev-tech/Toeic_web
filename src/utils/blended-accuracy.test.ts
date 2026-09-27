import assert from 'node:assert/strict';
import test from 'node:test';
import { blendAccuracy, SESSION_WEIGHT } from './blended-accuracy';

test('không có phiên luyện thì bằng đúng điểm thi', () => {
  assert.deepEqual(blendAccuracy(7, 10, 0, 0), { correct: 7, total: 10, percentage: 70 });
});

test('phiên luyện chỉ kéo nhẹ theo trọng số 0.3', () => {
  // Thi 5/10 (50%), luyện 10/10 -> (5 + 3) / (10 + 3) = 61.5% -> 62%
  const r = blendAccuracy(5, 10, 10, 10);
  assert.equal(SESSION_WEIGHT, 0.3);
  assert.equal(r.percentage, 62);
  // Cày 100 câu luyện đúng hết cũng không át được bài thi tệ
  const farm = blendAccuracy(0, 10, 100, 100);
  assert.ok(farm.percentage < 80);
});

test('tổng rỗng thì 0%, không NaN', () => {
  assert.deepEqual(blendAccuracy(0, 0, 0, 0), { correct: 0, total: 0, percentage: 0 });
});
