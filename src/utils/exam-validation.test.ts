import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQueryTags } from './exam-validation';

test('parseQueryTags nhận chuỗi comma và mảng express', () => {
  assert.deepEqual(parseQueryTags('Grammar,Inference'), ['Grammar', 'Inference']);
  assert.deepEqual(parseQueryTags(['Grammar', 'Inference']), ['Grammar', 'Inference']);
  assert.deepEqual(parseQueryTags(undefined), []);
  assert.deepEqual(parseQueryTags(''), []);
});

test('parseQueryTags trim, loại rỗng và trùng', () => {
  assert.deepEqual(parseQueryTags(' Grammar ,, Grammar , Detail '), ['Grammar', 'Detail']);
});

test('parseQueryTags bỏ qua giá trị không phải chuỗi và chặn số lượng', () => {
  assert.deepEqual(parseQueryTags([123, null, 'Grammar'] as unknown), ['Grammar']);
  const many = Array.from({ length: 30 }, (_, i) => `Tag${i}`);
  assert.equal(parseQueryTags(many).length, 20);
});
