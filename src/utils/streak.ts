/**
 * Chuỗi ngày học liên tục (Streak) — logic dùng chung cho Dashboard
 * và trang Huy hiệu để hai nơi không bao giờ tính lệch nhau.
 *
 * Quy ước (fix các bug cũ):
 * - Chỉ tính lượt ĐÃ NỘP (có submittedAt). Lượt IN_PROGRESS/ABANDONED không streak.
 *   Entry submittedAt null bị bỏ qua (không fallback startedAt gây streak ảo).
 * - Đợt A mở rộng: extraDayNums là các ngày VN có phiên luyện (PracticeSession).
 *   Nộp bài HOẶC luyện đủ 1 phiên đều giữ streak — học từ 30 phút không đứt streak.
 * - Ngày theo múi giờ Việt Nam (UTC+7), không theo giờ local của server
 *   (server UTC vs user GMT+7 trước đây lệch 1 ngày quanh nửa đêm).
 * - So sánh bằng số-ngày (day number) nên ngày DST 23h/25h không đứt streak oan.
 * - Ngày tương lai (clock-skew) bị loại, không phình longestStreak.
 */

export interface StreakInput {
  startedAt: Date;
  submittedAt: Date | null;
  /** Nếu có và khác 'SUBMITTED' thì entry bị bỏ qua. */
  status?: string;
}

export interface StreakResult {
  currentStreak: number;
  longestStreak: number;
  todayDone: boolean;
}

/** Offset Việt Nam tính bằng mili-giây. */
export const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Số thứ tự ngày theo lịch VN (UTC+7): 2 instant cùng ngày VN -> cùng số. */
export function toVnDayNumber(d: Date): number {
  return Math.floor((d.getTime() + VN_OFFSET_MS) / 86400000);
}

/** Key YYYY-MM-DD theo lịch VN (cho weekDots/weeklyProgress khớp streak). */
export function toVnDayKey(d: Date): string {
  const shifted = new Date(d.getTime() + VN_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Giữ tương thích ngược: trước đây toDayKey dùng giờ server, giờ chuẩn VN. */
export function toDayKey(d: Date): string {
  return toVnDayKey(d);
}

export function computeStreak(
  attempts: StreakInput[],
  now: Date = new Date(),
  extraDayNums: Iterable<number> = [],
): StreakResult {
  const todayNum = toVnDayNumber(now);
  const dayNums = new Set<number>();
  for (const a of attempts) {
    if (a.status !== undefined && a.status !== 'SUBMITTED') continue;
    if (!a.submittedAt) continue;
    const n = toVnDayNumber(new Date(a.submittedAt));
    if (n > todayNum) continue; // bỏ ngày tương lai
    dayNums.add(n);
  }
  // Ngày có phiên luyện (practice session): cùng ngày nộp+luyện chỉ tính 1 ngày.
  for (const n of extraDayNums) {
    if (!Number.isInteger(n) || n > todayNum) continue; // bỏ rác + tương lai
    dayNums.add(n);
  }

  const todayDone = dayNums.has(todayNum);

  // Streak hiện tại: đếm ngược từ hôm nay (hoặc hôm qua nếu hôm nay chưa học).
  let currentStreak = 0;
  let cursor = todayDone ? todayNum : todayNum - 1;
  while (dayNums.has(cursor)) {
    currentStreak += 1;
    cursor -= 1;
    if (currentStreak > 3650) break; // chốt chặn an toàn
  }

  // Streak dài nhất: quét 1 lần qua danh sách ngày đã sắp xếp, ngày kề nhau <=> hiệu đúng 1.
  const sorted = [...dayNums].sort((a, b) => a - b);
  let longestStreak = 0;
  let run = 0;
  let prev: number | null = null;
  for (const n of sorted) {
    run = prev !== null && n - prev === 1 ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    prev = n;
  }

  return { currentStreak, longestStreak, todayDone };
}
