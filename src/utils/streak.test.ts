import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeStreak, toVnDayKey, toVnDayNumber } from './streak';

// Dùng giờ VN tường minh (+07:00) để test không phụ thuộc múi giờ server.
const at = (iso: string) => ({ startedAt: new Date(iso), submittedAt: new Date(iso) });
const NOW = new Date('2026-09-07T12:00:00+07:00');

describe('computeStreak', () => {
  it('trả về 0 khi chưa từng nộp bài', () => {
    assert.deepEqual(computeStreak([], NOW), { currentStreak: 0, longestStreak: 0, todayDone: false });
  });

  it('giữ streak khi hôm nay chưa học nhưng hôm qua có học', () => {
    const res = computeStreak([at('2026-09-06T10:00:00+07:00'), at('2026-09-05T10:00:00+07:00')], NOW);
    assert.equal(res.currentStreak, 2);
    assert.equal(res.longestStreak, 2);
    assert.equal(res.todayDone, false);
  });

  it('đếm tiếp từ hôm nay và tính kỷ lục dài nhất', () => {
    const res = computeStreak(
      [at('2026-09-07T08:00:00+07:00'), at('2026-09-06T08:00:00+07:00'), at('2026-09-01T08:00:00+07:00')],
      NOW,
    );
    assert.equal(res.currentStreak, 2);
    assert.equal(res.longestStreak, 2);
    assert.equal(res.todayDone, true);
  });

  it('đứt streak khi bỏ ngày và loại trùng ngày', () => {
    const res = computeStreak(
      [at('2026-09-07T08:00:00+07:00'), at('2026-09-07T20:00:00+07:00'), at('2026-09-05T08:00:00+07:00')],
      NOW,
    );
    assert.equal(res.currentStreak, 1);
    assert.equal(res.longestStreak, 1);
  });

  it('bỏ qua lượt chưa nộp (submittedAt null) và bài nộp lúc 00:05 tính đúng ngày VN', () => {
    const res = computeStreak(
      [
        { startedAt: new Date('2026-09-06T23:55:00+07:00'), submittedAt: null },
        // Bắt đầu 23:55 hôm trước, nộp 00:05 hôm sau -> tính ngày hôm sau
        { startedAt: new Date('2026-09-06T23:55:00+07:00'), submittedAt: new Date('2026-09-07T00:05:00+07:00') },
      ],
      NOW,
    );
    assert.equal(res.todayDone, true);
    assert.equal(res.currentStreak, 1);
    assert.equal(res.longestStreak, 1);
  });

  it('loại ngày tương lai và entry không phải SUBMITTED', () => {
    const res = computeStreak(
      [
        at('2026-09-06T10:00:00+07:00'),
        { startedAt: new Date('2026-09-06T10:00:00+07:00'), submittedAt: new Date('2026-12-01T10:00:00+07:00') },
        { startedAt: new Date('2026-09-06T10:00:00+07:00'), submittedAt: new Date('2026-09-05T10:00:00+07:00'), status: 'IN_PROGRESS' },
      ],
      NOW,
    );
    assert.equal(res.longestStreak, 1);
    assert.equal(res.currentStreak, 1);
  });

  it('toVnDayKey cố định theo lịch VN quanh nửa đêm', () => {
    assert.equal(toVnDayKey(new Date('2026-09-07T00:05:00+07:00')), '2026-09-07');
    assert.equal(toVnDayKey(new Date('2026-09-06T23:55:00+07:00')), '2026-09-06');
  });

  // Đợt A: ngày có phiên luyện giữ streak dù không nộp bài.
  const dayNum = (iso: string) => toVnDayNumber(new Date(iso));

  it('chỉ luyện từ (không nộp bài) vẫn giữ streak', () => {
    const res = computeStreak([], NOW, [dayNum('2026-09-07T20:00:00+07:00'), dayNum('2026-09-06T20:00:00+07:00')]);
    assert.equal(res.todayDone, true);
    assert.equal(res.currentStreak, 2);
    assert.equal(res.longestStreak, 2);
  });

  it('cùng ngày nộp+luyện chỉ tính 1 ngày', () => {
    const res = computeStreak(
      [at('2026-09-07T08:00:00+07:00')],
      NOW,
      [dayNum('2026-09-07T20:00:00+07:00')],
    );
    assert.equal(res.currentStreak, 1);
    assert.equal(res.longestStreak, 1);
  });

  it('ngày luyện tương lai và số rác bị loại', () => {
    const res = computeStreak([], NOW, [dayNum('2026-12-01T10:00:00+07:00'), NaN, 1.5]);
    assert.deepEqual(res, { currentStreak: 0, longestStreak: 0, todayDone: false });
  });
});
