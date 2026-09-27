import { toVnDayKey, toVnDayNumber } from './streak';

/**
 * Lộ trình theo ngày thi (Phase 4, chỉ hiển thị — không push/email).
 * Ngày tính theo lịch VN (UTC+7) để khớp streak/weeklyProgress.
 */

export const EXAM_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS_AHEAD = 730; // tối đa 2 năm tới

/** Validate input ngày thi từ client: "YYYY-MM-DD" hoặc null/'' (xóa ngày thi). */
export function parseExamDate(
  value: unknown,
  now: Date = new Date(),
): { ok: true; date: Date | null } | { ok: false; message: string } {
  if (value === null || value === undefined || value === '') return { ok: true, date: null };
  if (typeof value !== 'string' || !EXAM_DATE_RE.test(value)) {
    return { ok: false, message: 'Ngày thi không hợp lệ (định dạng YYYY-MM-DD).' };
  }
  // Neo 00:00 giờ VN để ngày lưu trong DB luôn đúng ngày user chọn.
  const date = new Date(`${value}T00:00:00+07:00`);
  if (Number.isNaN(date.getTime())) {
    return { ok: false, message: 'Ngày thi không hợp lệ (định dạng YYYY-MM-DD).' };
  }
  const daysLeft = toVnDayNumber(date) - toVnDayNumber(now);
  if (daysLeft < 0) {
    return { ok: false, message: 'Ngày thi phải từ hôm nay trở đi.' };
  }
  if (daysLeft > MAX_DAYS_AHEAD) {
    return { ok: false, message: 'Ngày thi tối đa 2 năm tới.' };
  }
  return { ok: true, date };
}

/** Key YYYY-MM-DD (lịch VN) của một Date — dùng để đổ vào input[type=date]. */
export function toExamDateInputValue(d: Date): string {
  return toVnDayKey(d);
}

export interface ExamNumbers {
  /** Số ngày còn lại theo lịch VN (âm = đã qua — chỉ xảy ra với dữ liệu cũ). */
  daysLeft: number | null;
  /** Điểm còn thiếu so với mục tiêu (>= 0). */
  gap: number;
  /** Điểm cần tăng trung bình mỗi ngày (null khi chưa đặt ngày hoặc đã đến ngày). */
  pacePerDay: number | null;
  /** Khối lượng gợi ý mỗi ngày. */
  dailyQuestions: number;
  dailyVocabs: number;
  arrived: boolean;
}

/** Thang khối lượng theo số ngày còn lại: càng gần thi càng tăng tải. */
export function dailyLoad(daysLeft: number | null): { dailyQuestions: number; dailyVocabs: number } {
  if (daysLeft === null) return { dailyQuestions: 20, dailyVocabs: 10 };
  if (daysLeft <= 0) return { dailyQuestions: 30, dailyVocabs: 10 };
  if (daysLeft <= 7) return { dailyQuestions: 40, dailyVocabs: 15 };
  if (daysLeft <= 14) return { dailyQuestions: 30, dailyVocabs: 12 };
  if (daysLeft <= 30) return { dailyQuestions: 25, dailyVocabs: 10 };
  return { dailyQuestions: 15, dailyVocabs: 10 };
}

export function computeExamNumbers(
  examDate: Date | null,
  targetScore: number,
  bestScore: number,
  now: Date = new Date(),
): ExamNumbers {
  const gap = Math.max(0, Math.round(targetScore) - Math.round(bestScore));
  if (!examDate) {
    return { daysLeft: null, gap, pacePerDay: null, ...dailyLoad(null), arrived: false };
  }
  const daysLeft = toVnDayNumber(new Date(examDate)) - toVnDayNumber(now);
  if (daysLeft <= 0) {
    return { daysLeft, gap, pacePerDay: null, ...dailyLoad(daysLeft), arrived: true };
  }
  return {
    daysLeft,
    gap,
    pacePerDay: Math.round((gap / daysLeft) * 10) / 10,
    ...dailyLoad(daysLeft),
    arrived: false,
  };
}
