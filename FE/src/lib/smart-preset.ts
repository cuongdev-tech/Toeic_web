import { fetchApi } from './api';
import { isSuggestedTag } from './tags';

export interface SmartPreset {
  part: number;
  tags: string[];
  /** '' = mọi độ khó, còn lại EASY | MEDIUM | HARD */
  difficulty: string;
  reason: string;
}

interface StudyPlanItem {
  partNumber: number;
  accuracy: number;
}

interface TagStat {
  subject: string;
  score: number;
}

/** Độ khó theo accuracy Part yếu: <50 EASY, <70 MEDIUM, còn lại HARD để thử thách. */
export function difficultyForAccuracy(accuracy: number): string {
  if (accuracy < 50) return 'EASY';
  if (accuracy < 70) return 'MEDIUM';
  return 'HARD';
}

/**
 * Gợi ý 1-chạm cho màn setup luyện (Đợt C): Part yếu nhất trong các Part
 * được phép + tag yếu nhất toàn cục (nếu <80 mới gắn, tránh tổ hợp hẹp vô ích)
 * + độ khó theo accuracy. Tái dùng dashboard + weaknesses sẵn có, 0 API mới.
 * Trả null khi chưa đủ dữ liệu (user mới) để UI ẩn nút.
 */
export async function fetchSmartPreset(allowedParts: number[]): Promise<SmartPreset | null> {
  const [dashRes, weakRes] = await Promise.all([
    fetchApi('/dashboard/student').catch(() => fetchApi('/admin/dashboard/student')).catch(() => null),
    fetchApi('/analytics/weaknesses').catch(() => null),
  ]);
  const plan: StudyPlanItem[] = dashRes?.data?.studyPlan || [];
  // BE đã sort nhưng không đảm bảo: sort lại theo accuracy để chắc chắn lấy Part yếu nhất.
  const weakest = plan
    .filter((p) => allowedParts.includes(p.partNumber))
    .sort((a, b) => a.accuracy - b.accuracy)[0];
  if (!weakest) return null;

  const tags: Array<TagStat> = weakRes?.data?.radarChartByTag || [];
  // Chỉ preset tag TagFilter render được (tag lạ sẽ 404 kho rỗng mà UI không gỡ được).
  const weakestTag = [...tags].filter((t) => isSuggestedTag(t.subject)).sort((a, b) => a.score - b.score)[0];
  const useTag = weakestTag && weakestTag.score < 80 ? [weakestTag.subject] : [];

  const difficulty = difficultyForAccuracy(weakest.accuracy);
  const reason =
    `Part ${weakest.partNumber} yếu nhất (${weakest.accuracy}%)` +
    (useTag.length ? ` + tag ${useTag[0]} (${weakestTag.score}%)` : '') +
    ` → độ khó ${difficulty === 'EASY' ? 'Dễ' : difficulty === 'MEDIUM' ? 'Trung bình' : 'Khó'}`;

  return { part: weakest.partNumber, tags: useTag, difficulty, reason };
}
