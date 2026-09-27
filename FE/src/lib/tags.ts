/**
 * Chủ điểm gợi ý dùng chung (Đợt D) — 4 tag có sẵn trong kho seed.
 * TagFilter render đúng 4 nút này nên preset/filter ở nơi khác cũng phải
 * bám danh sách này, nếu không tag lạ gửi ?tags= sẽ 404 kho rỗng mà UI
 * không hiện nút active để gỡ.
 */
export const SUGGESTED_TAGS = ['Grammar', 'Vocabulary', 'Detail', 'Inference'];

export function isSuggestedTag(tag: string): boolean {
  return SUGGESTED_TAGS.includes(tag);
}
