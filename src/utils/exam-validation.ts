/** Validator dùng chung cho Question / QuestionGroup / Test (tránh mỗi controller một kiểu). */
import { Prisma } from '@prisma/client';

export const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;
export type OptionLetter = (typeof OPTION_LETTERS)[number];

export const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'] as const;

export const MAX_ANSWERS_PER_SYNC = 250; // đề tối đa 200 câu + dự phòng
export const MAX_QUESTION_TEXT = 5000;
export const MAX_EXPLANATION = 10000;
export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 50;
export const MAX_TRANSCRIPT_ENTRIES = 500;

/** Chuẩn hóa đáp án client gửi: "a " -> "A". Trả null nếu không phải A-D. */
export function normalizeOption(value: unknown): OptionLetter | null {
  if (typeof value !== 'string') return null;
  const letter = value.trim().toUpperCase();
  return (OPTION_LETTERS as readonly string[]).includes(letter) ? (letter as OptionLetter) : null;
}

export function isListeningPart(partNumber: number): boolean {
  return partNumber >= 1 && partNumber <= 4;
}

export function validatePartNumber(value: unknown): { ok: true; part: number } | { ok: false; message: string } {
  const part = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(part) || part < 1 || part > 7) {
    return { ok: false, message: 'partNumber phải là số nguyên từ 1 đến 7.' };
  }
  return { ok: true, part };
}

export function validateDifficulty(value: unknown): { ok: true; difficulty: (typeof DIFFICULTIES)[number] } | { ok: false; message: string } {
  const upper = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if ((DIFFICULTIES as readonly string[]).includes(upper)) {
    return { ok: true, difficulty: upper as (typeof DIFFICULTIES)[number] };
  }
  return { ok: false, message: 'difficulty phải là EASY, MEDIUM hoặc HARD.' };
}

/**
 * Options {id: A-D, text non-empty}, id phân biệt.
 * Part 2 TOEIC chỉ có 3 lựa chọn (A/B/C) nên cho đúng 3; các Part còn lại đúng 4.
 */
export function validateOptions(value: unknown, partNumber?: number): { ok: true; options: Array<{ id: string; text: string }> } | { ok: false; message: string } {
  const expected = partNumber === 2 ? 3 : 4;
  const allowed = partNumber === 2 ? ['A', 'B', 'C'] : ['A', 'B', 'C', 'D'];
  if (!Array.isArray(value) || value.length !== expected) {
    return { ok: false, message: `Part ${partNumber === 2 ? '2' : 'này'} cần đúng ${expected} đáp án (${allowed.join('/')}).` };
  }
  const seen = new Set<string>();
  const options: Array<{ id: string; text: string }> = [];
  for (const item of value) {
    if (typeof item === 'string') {
      const letter = normalizeOption(item.charAt(0));
      const text = item.slice(1).replace(/^[\s.\):\-]+/, '').trim();
      if (!letter || !allowed.includes(letter) || !text || seen.has(letter)) {
        return { ok: false, message: `Mỗi option chuỗi phải có dạng "A. nội dung" với chữ cái ${allowed.join('/')} phân biệt.` };
      }
      seen.add(letter);
      options.push({ id: letter, text });
      continue;
    }
    if (item && typeof item === 'object') {
      const o = item as Record<string, unknown>;
      const letter = normalizeOption(o.id);
      const text = typeof o.text === 'string' ? o.text.trim() : '';
      if (!letter || !allowed.includes(letter) || !text || seen.has(letter)) {
        return { ok: false, message: `Mỗi option phải là {id: ${allowed.join('/')}, text} non-empty, id phân biệt.` };
      }
      seen.add(letter);
      options.push({ id: letter, text });
      continue;
    }
    return { ok: false, message: 'Mỗi option phải là chuỗi hoặc {id, text}.' };
  }
  return { ok: true, options };
}

export function validateTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((t): t is string => typeof t === 'string')
    .map((t) => t.trim().slice(0, MAX_TAG_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_TAGS);
}

/** Transcript karaoke: mảng {startTime số hữu hạn >=0, endTime?, text|en non-empty}, giới hạn size. */
export function validateTranscript(value: unknown): { ok: true; transcript: Prisma.InputJsonValue[] } | { ok: false; message: string } {
  if (value === null || value === undefined) return { ok: true, transcript: [] };
  if (!Array.isArray(value)) return { ok: false, message: 'transcript phải là mảng.' };
  if (value.length > MAX_TRANSCRIPT_ENTRIES) {
    return { ok: false, message: `transcript tối đa ${MAX_TRANSCRIPT_ENTRIES} đoạn.` };
  }
  const out: Prisma.InputJsonValue[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, message: 'Mỗi đoạn transcript phải là object {startTime, text}.' };
    }
    const e = entry as Record<string, unknown>;
    const startTime = typeof e.startTime === 'number' && Number.isFinite(e.startTime) && e.startTime >= 0 ? e.startTime : null;
    const text = typeof e.text === 'string' ? e.text : typeof e.en === 'string' ? e.en : '';
    if (startTime === null || !text.trim() || text.length > 2000) {
      return { ok: false, message: 'Mỗi đoạn transcript cần startTime >= 0 và text non-empty (tối đa 2000 ký tự).' };
    }
    const endTime = typeof e.endTime === 'number' && Number.isFinite(e.endTime) && e.endTime >= startTime ? e.endTime : undefined;
    const item: Record<string, string | number> = { startTime, text: text.trim() };
    if (endTime !== undefined) item.endTime = endTime;
    if (typeof e.en === 'string' && e.en !== text) item.en = e.en;
    out.push(item);
  }
  return { ok: true, transcript: out };
}

export function validateDuration(value: unknown): { ok: true; duration: number } | { ok: false; message: string } {
  const duration = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(duration) || duration < 1 || duration > 300) {
    return { ok: false, message: 'duration phải là số nguyên từ 1 đến 300 (phút).' };
  }
  return { ok: true, duration };
}
