/**
 * Helper đáp án trắc nghiệm dùng chung (Đợt D).
 * Gom từ Practice / ListeningPractice / Mistakes / TestRoom / TestReview
 * (6 bản copy suýt giống nhau — từng gây bug parse đáp án) về một nguồn duy nhất.
 */

/** Chuẩn hóa 1 option thành chuỗi "A. nội dung" (hỗ trợ {id,text} và {label}). */
export function normalizeOptionText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id : '';
    const text = typeof obj.text === 'string' ? obj.text : (typeof obj.label === 'string' ? obj.label : '');
    if (id && text) return `${id}. ${text.replace(/^[A-D][\.\):\-]\s*/, '')}`;
    if (text) return text;
  }
  return String(value ?? '');
}

/** Bản dễ dãi: dữ liệu hỏng trả [] (Practice/Listening/Mistakes/TestReview). */
export function parseOptionsList(optionsInput: unknown): string[] {
  if (Array.isArray(optionsInput)) return optionsInput.map(normalizeOptionText).filter(Boolean);
  if (typeof optionsInput === 'string') {
    const raw = optionsInput.trim();
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(normalizeOptionText).filter(Boolean);
      // JSON hợp lệ nhưng không phải mảng (object lẻ): rớt xuống fallback tách dòng.
    } catch {
      /* không phải JSON: thử tách dòng bên dưới */
    }
    // Dữ liệu cũ lưu dạng text nhiều dòng ("A. ...\nB. ..."): tách để không mất đáp án im lặng.
    const lines = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (lines.length >= 2) return lines;
    // Một dòng duy nhất có prefix đáp án thì giữ nguyên để strict báo đúng 1 đáp án
    // thay vì [] (TestRoom sẽ hiện cảnh báo định dạng).
    if (/^\s*\(?[A-D][\.\):\-]/.test(raw)) return [raw];
  }
  return [];
}

/** Bản strict cho TestRoom: dữ liệu hỏng trả null để UI báo rõ thay vì mất đáp án im lặng. */
export function parseOptionsStrict(optionsInput: unknown): string[] | null {
  const list = parseOptionsList(optionsInput);
  return list.length ? list : null;
}

/**
 * Chữ cái đáp án (A-D). Strict: chỉ nhận prefix "A. "/"(B)"...,
 * còn lại fallback theo vị trí ("Despite..." không phải đáp án A).
 */
export function letterOf(optionText: string, idx: number): string {
  const m = optionText.match(/^\s*\(?([A-D])[\.\):\-]/);
  return m ? m[1] : String.fromCharCode(65 + idx);
}

/** Bỏ prefix "A. " khi hiển thị vì đã có vòng tròn chữ cái. */
export function stripPrefix(optionText: string): string {
  return optionText.replace(/^\s*\(?[A-D][\.\):\-]\s*/, '');
}
