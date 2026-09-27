/**
 * Ngày giờ Việt Nam dùng chung ở FE (Đợt E).
 * Server tính streak/ngày thi theo lịch VN (UTC+7); FE trước đây rải rác dùng
 * giờ trình duyệt (toLocaleDateString mặc định) nên user ở múi giờ khác sẽ lệch
 * ngày so với server. Gom về đây để một nguồn duy nhất.
 */

const VN_TZ = 'Asia/Ho_Chi_Minh';

/** Hôm nay theo lịch VN, dạng YYYY-MM-DD cho input[type=date] (cộng offsetDays nếu cần). */
export function vnTodayInput(offsetDays = 0): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000 + offsetDays * 86400000).toISOString().slice(0, 10);
}

/** ISO từ server -> YYYY-MM-DD theo lịch VN (tránh lệch ngày do UTC). */
export function isoToInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Hiển thị ngày theo lịch VN: "thứ Hai, 12/01/2026" (có weekday nếu cần). */
export function formatVnDate(d: Date | string, withWeekday = false): string {
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('vi-VN', {
    timeZone: VN_TZ,
    ...(withWeekday ? { weekday: 'long' as const } : {}),
    day: 'numeric' as const,
    month: 'numeric' as const,
    year: 'numeric' as const,
  });
}

/** Chỉ ngày/tháng cho label gọn (biểu đồ, chấm tuần). */
export function formatVnShort(d: Date | string): string {
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('vi-VN', { timeZone: VN_TZ, day: '2-digit' as const, month: '2-digit' as const });
}

/** Ngày + giờ VN cho hạn nộp ("12/09/2026 14:30"). */
export function formatVnDateTime(d: Date | string): string {
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('vi-VN', {
    timeZone: VN_TZ,
    day: '2-digit' as const,
    month: '2-digit' as const,
    year: 'numeric' as const,
    hour: '2-digit' as const,
    minute: '2-digit' as const,
    hour12: false,
  });
}
