import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { levelForXp, vnWeekRange, xpForLevel, xpFromCounts, XP_PRACTICE_SESSION, XP_SUBMIT_TEST } from './xp';

describe('xpForLevel', () => {
  it('cấp 1 bắt đầu từ 0, đường cong tăng dần', () => {
    assert.equal(xpForLevel(1), 0);
    assert.equal(xpForLevel(2), 100);
    assert.equal(xpForLevel(3), 300);
    assert.ok(xpForLevel(5) > xpForLevel(4));
  });
});

describe('levelForXp', () => {
  it('0 XP là cấp 1, đúng mốc lên cấp', () => {
    assert.equal(levelForXp(0).level, 1);
    assert.equal(levelForXp(99).level, 1);
    assert.equal(levelForXp(100).level, 2);
    assert.equal(levelForXp(299).level, 2);
    assert.equal(levelForXp(300).level, 3);
  });

  it('tiến độ nằm 0–100 và XP rác coi như 0', () => {
    const mid = levelForXp(200);
    assert.equal(mid.progress, 50);
    assert.equal(levelForXp(-5).level, 1);
    assert.equal(levelForXp(NaN).level, 1);
  });
});

describe('vnWeekRange', () => {
  it('tuần bắt đầu thứ 2 00:00 giờ VN, dài đúng 7 ngày', () => {
    // Chủ nhật 2026-09-13 15:00 UTC = 22:00 giờ VN → vẫn thuộc tuần bắt đầu thứ 2 07/09.
    const { start, end } = vnWeekRange(new Date('2026-09-13T15:00:00Z'));
    assert.equal(start.toISOString(), '2026-09-06T17:00:00.000Z'); // thứ 2 00:00+07
    assert.equal(end.getTime() - start.getTime(), 7 * 86400 * 1000);
    assert.equal(start.getUTCDay(), 0); // 17:00 UTC chủ nhật = 00:00 thứ 2 giờ VN
  });
});

describe('xpFromCounts', () => {
  it('nộp bài 100 XP, phiên luyện 20 XP, số rác về 0', () => {
    assert.equal(xpFromCounts(1, 0), XP_SUBMIT_TEST);
    assert.equal(xpFromCounts(0, 1), XP_PRACTICE_SESSION);
    assert.equal(xpFromCounts(2, 3), 2 * XP_SUBMIT_TEST + 3 * XP_PRACTICE_SESSION);
    assert.equal(xpFromCounts(-1, NaN), 0);
  });
});
