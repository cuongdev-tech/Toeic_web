/**
 * Accuracy tổng hợp đề thi + phiên luyện (Đợt B: khép vòng lặp học).
 * Bài thi thật giữ trọng số chính (1.0), phiên luyện nhẹ (Practice/Listening/
 * Quiz/Match) chỉ 0.3 để cày luyện không thổi phồng trình độ.
 * Dùng chung cho Analytics (weaknesses) và Dashboard (studyPlan) để hai nơi
 * không bao giờ tính lệch nhau.
 */

/** Trọng số 1 câu luyện so với 1 câu thi thật. */
export const SESSION_WEIGHT = 0.3;

export interface BlendedAccuracy {
  correct: number;
  total: number;
  percentage: number;
}

export function blendAccuracy(
  testCorrect: number,
  testTotal: number,
  sessCorrect: number,
  sessTotal: number,
): BlendedAccuracy {
  // Math.max(0, NaN) vẫn là NaN -> percentage NaN lan ra UI; đầu vào rác coi như 0.
  const finite = (n: number): number => (Number.isFinite(n) ? Math.max(0, n) : 0);
  const correct = finite(testCorrect) + SESSION_WEIGHT * finite(sessCorrect);
  const total = finite(testTotal) + SESSION_WEIGHT * finite(sessTotal);
  return { correct, total, percentage: total > 0 ? Math.round((correct / total) * 100) : 0 };
}
