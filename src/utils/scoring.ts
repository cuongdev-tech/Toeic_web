import { LISTENING_TABLE, READING_TABLE } from './score-tables';

function sanitizeCount(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const n = Math.floor(value);
  return n < 0 ? null : n;
}

/** Tra bảng theo tỷ lệ đúng (đề ít hơn 100 câu thì nội suy về thang 100). */
function lookup(table: readonly number[], correct: number, total: number): number {
  const equivalent = Math.max(0, Math.min(100, Math.round((correct / total) * 100)));
  return table[equivalent] ?? 5;
}

function convertSection(table: readonly number[], correct: unknown, total: unknown): number | null {
  const c = sanitizeCount(correct);
  const t = sanitizeCount(total);
  // Section không có câu hỏi -> null (không bịa 5 điểm), đề rỗng -> tổng null.
  if (t === null || t === 0 || c === null) return null;
  return lookup(table, Math.min(c, t), t);
}

export function convertListeningScore(correct: unknown, total: unknown): number | null {
  return convertSection(LISTENING_TABLE, correct, total);
}

export function convertReadingScore(correct: unknown, total: unknown): number | null {
  return convertSection(READING_TABLE, correct, total);
}

export function calculateSectionScores(
  listeningCorrect: unknown,
  listeningTotal: unknown,
  readingCorrect: unknown,
  readingTotal: unknown,
): { listeningScore: number | null; readingScore: number | null; totalScore: number | null } {
  const listeningScore = convertListeningScore(listeningCorrect, listeningTotal);
  const readingScore = convertReadingScore(readingCorrect, readingTotal);
  const totalScore = listeningScore === null && readingScore === null
    ? null
    : (listeningScore ?? 0) + (readingScore ?? 0);
  return { listeningScore, readingScore, totalScore };
}
