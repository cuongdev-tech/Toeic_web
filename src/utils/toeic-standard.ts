/**
 * Cau truc de TOEIC chuan (format moi, Listening + Reading):
 * 200 cau / 120 phut. Listening (Part 1-4) = 100 cau / ~45 phut,
 * Reading (Part 5-7) = 100 cau / ~75 phut.
 *
 * De CUSTOM (luyen ngan) khong bi ep theo bang nay; chi de format=STANDARD
 * moi bat buoc du so cau tung Part + dung 120 phut luc publish.
 */

export const STANDARD_TOTAL_QUESTIONS = 200;
export const STANDARD_DURATION_MIN = 120;
export const STANDARD_LISTENING_MIN = 45;
export const STANDARD_READING_MIN = 75;

/** So cau chuan tung Part (format moi). */
export const STANDARD_PART_COUNTS: Record<number, number> = {
  1: 6,
  2: 25,
  3: 39,
  4: 30,
  5: 30,
  6: 16,
  7: 54,
};

export const LISTENING_PART_NUMBERS = [1, 2, 3, 4];

export interface PartCompliance {
  part: number;
  expected: number;
  actual: number;
  ok: boolean;
}

export interface StructureReport {
  format: 'STANDARD' | 'CUSTOM';
  total: number;
  expectedTotal: number;
  parts: PartCompliance[];
  compliant: boolean;
  warnings: string[];
}

/** Dung so cau thuc te tung Part de danh gia de co dat chuan hay khong. */
export function buildStructureReport(
  countsByPart: Record<number, number>,
  format: 'STANDARD' | 'CUSTOM' = 'CUSTOM',
): StructureReport {
  const parts: PartCompliance[] = Object.keys(STANDARD_PART_COUNTS)
    .map(Number)
    .sort((a, b) => a - b)
    .map((part) => {
      const expected = STANDARD_PART_COUNTS[part];
      const actual = countsByPart[part] ?? 0;
      return { part, expected, actual, ok: actual === expected };
    });
  const total = parts.reduce((sum, p) => sum + p.actual, 0);
  const compliant = parts.every((p) => p.ok);
  const warnings: string[] = [];
  if (total === 0) {
    warnings.push('De chua co cau hoi nao.');
  } else if (!compliant) {
    const missing = parts.filter((p) => !p.ok).map((p) => `Part ${p.part}: ${p.actual}/${p.expected}`);
    warnings.push(`De chua dat chuan TOEIC 200 cau (${total}/${STANDARD_TOTAL_QUESTIONS}). Thieu: ${missing.join(', ')}.`);
  }
  return { format, total, expectedTotal: STANDARD_TOTAL_QUESTIONS, parts, compliant, warnings };
}

/**
 * Moc het gio phan Nghe cua luot thi chuan: uu tien listeningDeadlineAt
 * (chot luc start), fallback startedAt + 45 phut cho luot cu.
 */
export function resolveListeningDeadline(attempt: {
  startedAt: Date;
  listeningDeadlineAt: Date | null;
}): Date {
  if (attempt.listeningDeadlineAt) return new Date(attempt.listeningDeadlineAt);
  return new Date(attempt.startedAt.getTime() + STANDARD_LISTENING_MIN * 60 * 1000);
}
