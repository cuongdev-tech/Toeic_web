/** Tên Part TOEIC dùng chung (Đợt D) — trước đây copy ở 4 file. */

export const PART_NAMES: Record<number, string> = {
  1: 'Mô tả tranh',
  2: 'Hỏi — đáp',
  3: 'Hội thoại ngắn',
  4: 'Bài nói ngắn',
  5: 'Hoàn thành câu',
  6: 'Hoàn thành đoạn văn',
  7: 'Đọc hiểu',
};

export const LISTENING_PARTS = [1, 2, 3, 4];

export function isListeningPart(part: number): boolean {
  return part >= 1 && part <= 4;
}
