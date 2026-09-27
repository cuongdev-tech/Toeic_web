/**
 * Điểm kinh nghiệm (XP) tính từ dữ liệu sẵn có — không cần bảng mới:
 * - Nộp 1 bài thi: XP_SUBMIT_TEST
 * - Xong 1 phiên luyện (Part/Nghe/Quiz/Nối từ): XP_PRACTICE_SESSION
 * Cấp độ suy từ tổng XP tích lũy, BXH tuần tính XP kiếm trong tuần VN (thứ 2 → chủ nhật).
 */

export const XP_SUBMIT_TEST = 100;
export const XP_PRACTICE_SESSION = 20;

/** Tổng XP cần để chạm cấp n (cấp 1 bắt đầu từ 0). Đường cong nhẹ: 0, 100, 300, 600, 1000... */
export function xpForLevel(level: number): number {
  const n = Math.max(1, Math.floor(level));
  return 50 * n * (n - 1);
}

export interface LevelInfo {
  level: number;
  /** Mốc XP của cấp hiện tại. */
  currentBase: number;
  /** Mốc XP của cấp tiếp theo. */
  nextBase: number;
  /** Tiến độ trong cấp hiện tại, 0–100. */
  progress: number;
}

/** Suy cấp độ + tiến độ từ tổng XP (XP âm/rác coi như 0). */
export function levelForXp(totalXp: number): LevelInfo {
  const xp = Number.isFinite(totalXp) ? Math.max(0, Math.floor(totalXp)) : 0;
  let level = 1;
  // Cấp tối đa thực tế thấp (XP farm tay vài chục nghìn là cùng), loop tuyến tính đủ nhanh.
  while (xpForLevel(level + 1) <= xp) level += 1;
  const currentBase = xpForLevel(level);
  const nextBase = xpForLevel(level + 1);
  const progress = nextBase > currentBase ? Math.min(100, Math.round(((xp - currentBase) / (nextBase - currentBase)) * 100)) : 100;
  return { level, currentBase, nextBase, progress };
}

/** Khoảng tuần VN chứa mốc now: [start, end), thứ 2 00:00 → thứ 2 tuần sau (giờ VN). */
export function vnWeekRange(now: Date): { start: Date; end: Date } {
  const vnNow = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const day = vnNow.getUTCDay(); // 0 = chủ nhật
  const daysSinceMonday = (day + 6) % 7;
  const mondayUtc = Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate() - daysSinceMonday);
  const start = new Date(mondayUtc - 7 * 60 * 60 * 1000); // 00:00 giờ VN
  return { start, end: new Date(start.getTime() + 7 * 86400 * 1000) };
}

/** Quy XP từ số bài đã nộp + số phiên luyện. */
export function xpFromCounts(submittedTests: number, practiceSessions: number): number {
  const a = Number.isFinite(submittedTests) ? Math.max(0, Math.floor(submittedTests)) : 0;
  const s = Number.isFinite(practiceSessions) ? Math.max(0, Math.floor(practiceSessions)) : 0;
  return a * XP_SUBMIT_TEST + s * XP_PRACTICE_SESSION;
}
