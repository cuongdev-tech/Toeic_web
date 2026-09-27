import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldIncludeTranscript, validateListeningMode } from './listening';

test('validateListeningMode chấp nhận rỗng và chuẩn hóa chữ hoa', () => {
  assert.deepEqual(validateListeningMode(undefined, 3), { ok: true, mode: null });
  assert.deepEqual(validateListeningMode('', 3), { ok: true, mode: null });
  assert.deepEqual(validateListeningMode('CHOICE', 5), { ok: true, mode: 'choice' });
  assert.deepEqual(validateListeningMode('full', 3), { ok: true, mode: 'full' });
});

test('validateListeningMode từ chối mode lạ', () => {
  const res = validateListeningMode('karaoke', 3);
  assert.equal(res.ok, false);
});

test('cloze/dictation/full chỉ dùng cho Part Nghe', () => {
  for (const mode of ['cloze', 'dictation', 'full']) {
    const reading = validateListeningMode(mode, 5);
    assert.equal(reading.ok, false, mode);
    const listening = validateListeningMode(mode, 3);
    assert.equal(listening.ok, true, mode);
  }
});

test('shouldIncludeTranscript chỉ true với Part 1-4', () => {
  for (const part of [1, 2, 3, 4]) assert.equal(shouldIncludeTranscript(part), true);
  for (const part of [5, 6, 7]) assert.equal(shouldIncludeTranscript(part), false);
});
