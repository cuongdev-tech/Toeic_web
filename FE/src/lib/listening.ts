/** Tiện ích thuần cho trang Luyện Nghe (Phase 1). Không dùng DOM nên dễ test. */

export interface TranscriptSegment {
  startTime: number;
  endTime?: number;
  text: string;
}

export interface ClozeBlank {
  segmentIndex: number;
  tokenIndex: number;
  answer: string;
  hint: string;
}

/** Chuẩn hóa để chấm dictation: thường, bỏ dấu câu, gộp khoảng trắng. */
export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[“”"']/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(text: string): string[] {
  const n = normalizeText(text);
  return n ? n.split(' ') : [];
}

/**
 * Tạo chỗ trống cloze từ transcript (deterministic để test được):
 * gom các từ dài >3 ký tự, rải đều tối đa maxBlanks chỗ.
 */
export function makeClozeBlanks(
  segments: TranscriptSegment[],
  maxBlanks = 8,
): ClozeBlank[] {
  const candidates: Array<{ segmentIndex: number; tokenIndex: number; raw: string }> = [];
  segments.forEach((seg, segmentIndex) => {
    const tokens = String(seg.text || '').split(/\s+/).filter(Boolean);
    tokens.forEach((raw, tokenIndex) => {
      const clean = raw.replace(/[^A-Za-z0-9']/g, '');
      if (clean.length > 3) candidates.push({ segmentIndex, tokenIndex, raw: clean });
    });
  });
  if (!candidates.length || maxBlanks <= 0) return [];
  if (candidates.length <= maxBlanks) {
    return candidates.map((c) => ({
      segmentIndex: c.segmentIndex,
      tokenIndex: c.tokenIndex,
      answer: c.raw,
      hint: `${c.raw.charAt(0)}${'·'.repeat(Math.max(0, c.raw.length - 1))}`,
    }));
  }
  const step = candidates.length / maxBlanks;
  const picked: typeof candidates = [];
  for (let i = 0; i < maxBlanks; i += 1) picked.push(candidates[Math.floor(i * step)]);
  return picked.map((c) => ({
    segmentIndex: c.segmentIndex,
    tokenIndex: c.tokenIndex,
    answer: c.raw,
    hint: `${c.raw.charAt(0)}${'·'.repeat(Math.max(0, c.raw.length - 1))}`,
  }));
}

/** Chấm dictation theo từ (LCS): chèn/thừa 1 từ không làm sai cả câu phía sau. */
export function scoreDictation(
  expected: string,
  typed: string,
): { accuracy: number; correct: number; total: number; isExact: boolean } {
  const exp = tokenize(expected);
  const got = tokenize(typed);
  const total = exp.length;
  if (!total) return { accuracy: typed.trim() ? 0 : 100, correct: 0, total: 0, isExact: !typed.trim() };
  const m = exp.length;
  const n = got.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = exp[i] === got[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const correct = dp[0][0];
  return {
    accuracy: Math.round((correct / total) * 100),
    correct,
    total,
    isExact: correct === total && got.length === total,
  };
}

/** Tìm đoạn transcript đang phát (karaoke). */
export function findActiveSegment(segments: TranscriptSegment[], currentTime: number): number {
  let active = -1;
  segments.forEach((seg, i) => {
    const start = Number(seg.startTime) || 0;
    const end = typeof seg.endTime === 'number' ? seg.endTime : (segments[i + 1]?.startTime ?? Infinity);
    if (currentTime >= start && currentTime < end) active = i;
  });
  return active;
}

export function formatClock(totalSeconds: number): string {
  const m = Math.floor(Math.max(0, totalSeconds) / 60);
  const s = Math.max(0, totalSeconds) % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
