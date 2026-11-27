import { accountKey } from './account-storage';
/** Helper dùng chung cho Thử thách mỗi ngày: key theo ngày VN + đọc lịch sử local. */

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Dịch instant về lịch VN rồi mới lấy Y/M/D (khớp server/streak tính theo UTC+7). */
function toVnParts(d: Date): { y: number; m: number; day: number } {
  const shifted = new Date(d.getTime() + VN_OFFSET_MS);
  return { y: shifted.getUTCFullYear(), m: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
}

export function vnDateKey(d: Date = new Date()): string {
  const { y, m, day } = toVnParts(d);
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function dailyKey(dateKey: string): string {
  return accountKey(`toeic-daily-${dateKey}`);
}

export function isDailyDone(dateKey: string = vnDateKey()): boolean {
  try {
    return localStorage.getItem(dailyKey(dateKey)) === 'done';
  } catch {
    return false;
  }
}

export function markDailyDone(dateKey: string = vnDateKey()): void {
  try {
    localStorage.setItem(dailyKey(dateKey), 'done');
  } catch { /* quota đầy: bỏ qua */ }
}

/** Combo Part theo ngày, xoay vòng cả tuần (chỉ Part chữ để khỏi phụ thuộc audio). */
export const DAILY_COMBOS: number[][] = [
  [5, 6],
  [2, 5],
  [6, 7],
  [5, 7],
  [2, 6],
  [5, 6, 7],
  [2, 7],
];

function dayOfYear(d: Date = new Date()): number {
  const { y, m, day } = toVnParts(d);
  const start = Date.UTC(y, 0, 0);
  const cur = Date.UTC(y, m - 1, day);
  return Math.floor((cur - start) / 86400000);
}

export function dailyParts(date: Date = new Date()): number[] {
  return DAILY_COMBOS[dayOfYear(date) % DAILY_COMBOS.length];
}

/** 7 ngày gần nhất (cũ → mới) kèm trạng thái đã xong thử thách hay chưa. */
export function last7Days(): Array<{ key: string; label: string; done: boolean }> {  const out: Array<{ key: string; label: string; done: boolean }> = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const key = vnDateKey(d);
    const { day, m } = toVnParts(d);
    out.push({ key, label: `${day}/${m}`, done: isDailyDone(key) });
  }
  return out;
}
