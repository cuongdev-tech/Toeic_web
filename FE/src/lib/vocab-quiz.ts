/** Logic thuần cho Quiz từ vựng (Phase 2). Không dùng DOM nên dễ test thủ công. */

export interface VocabItem {
  id: string;
  word: string;
  meaning: string;
}

export type QuizKind = 'mcq' | 'typing' | 'tf' | 'listen';

export interface McqItem {
  kind: 'mcq';
  vocabId: string;
  word: string;
  meaning: string;
  choices: string[];
  answerIndex: number;
}

export interface TypingItem {
  kind: 'typing';
  vocabId: string;
  word: string;
  meaning: string;
}

export interface TfItem {
  kind: 'tf';
  vocabId: string;
  word: string;
  meaning: string;
  shownMeaning: string;
  isTrue: boolean;
}

/** Nghe-viết (#3): ẩn mặt chữ, TTS đọc từ, học viên gõ lại. Không cần mồi nhử. */
export interface ListenItem {
  kind: 'listen';
  vocabId: string;
  word: string;
  meaning: string;
}

export type QuizItem = McqItem | TypingItem | TfItem | ListenItem;

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** So đáp án gõ tay: thường, bỏ dấu câu thừa, gộp khoảng trắng. */
export function normalizeTyping(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function gradeTyping(expected: string, typed: string): boolean {
  return normalizeTyping(expected) === normalizeTyping(typed);
}

/**
 * Dựng bộ quiz từ pool sổ tay.
 * - MCQ cần >= 4 từ mới đủ 3 mồi nhử, thiếu thì fallback typing.
 * - T-F cần >= 2 từ mới có nghĩa giả, thiếu thì fallback typing.
 * - Nghe-viết chỉ cần 1 từ (không cần mồi nhử).
 * - extraDistractors: nguồn mồi nhử thêm (VD retry chỉ câu sai nhưng vẫn lấy
 *   mồi từ cả sổ tay để MCQ/T-F không rỗng).
 */
export function buildQuiz(pool: VocabItem[], count: number, kinds: QuizKind[], extraDistractors: VocabItem[] = []): QuizItem[] {
  const clean = pool.filter((v) => v && v.id && v.word?.trim() && v.meaning?.trim());
  if (!clean.length || !kinds.length) return [];
  const picked = shuffle(clean).slice(0, Math.max(1, Math.min(count, clean.length)));
  const decoys = [...clean, ...extraDistractors.filter((v) => v && v.id && v.word?.trim() && v.meaning?.trim())];
  const othersOf = (id: string) => shuffle(decoys.filter((v) => v.id !== id));

  return picked.map((v, i) => {
    const kind = kinds[i % kinds.length];
    if (kind === 'mcq') {
      // Loại mồi nhử trùng nghĩa với đáp án (so sau chuẩn hóa để "Hello"/"hello " không thành 2 đáp án đúng).
      const distractors = othersOf(v.id).map((o) => o.meaning).filter((m) => normalizeTyping(m) !== normalizeTyping(v.meaning)).slice(0, 3);
      if (distractors.length < 3) return { kind: 'typing', vocabId: v.id, word: v.word, meaning: v.meaning } as TypingItem;
      const choices = shuffle([v.meaning, ...distractors]);
      return { kind: 'mcq', vocabId: v.id, word: v.word, meaning: v.meaning, choices, answerIndex: choices.indexOf(v.meaning) } as McqItem;
    }
    if (kind === 'tf') {
      const others = othersOf(v.id).filter((o) => normalizeTyping(o.meaning) !== normalizeTyping(v.meaning));
      if (!others.length) return { kind: 'typing', vocabId: v.id, word: v.word, meaning: v.meaning } as TypingItem;
      const isTrue = Math.random() < 0.5;
      const shownMeaning = isTrue ? v.meaning : others[0].meaning;
      return { kind: 'tf', vocabId: v.id, word: v.word, meaning: v.meaning, shownMeaning, isTrue } as TfItem;
    }
    if (kind === 'listen') {
      return { kind: 'listen', vocabId: v.id, word: v.word, meaning: v.meaning } as ListenItem;
    }
    return { kind: 'typing', vocabId: v.id, word: v.word, meaning: v.meaning } as TypingItem;
  });
}

/** Key kỷ lục game theo số cặp (lưu local, Phase 2 chưa cần BXH server). */
export const MATCH_BEST_KEY = 'toeic-match-best';

export interface MatchBest {
  timeLeft: number;
  moves: number;
  date: string;
}

export function readMatchBest(pairs: number): MatchBest | null {
  try {
    const raw = JSON.parse(localStorage.getItem(MATCH_BEST_KEY) || '{}');
    const entry = (raw as Record<string, MatchBest>)[String(pairs)];
    if (entry && typeof entry.timeLeft === 'number') return entry;
    return null;
  } catch {
    return null;
  }
}

/** Thắng khi còn nhiều thời gian hơn, hòa thì ít lượt lật hơn. */
export function saveMatchBest(pairs: number, timeLeft: number, moves: number): boolean {
  try {
    const raw = JSON.parse(localStorage.getItem(MATCH_BEST_KEY) || '{}') as Record<string, MatchBest>;
    const prev = raw[String(pairs)];
    const better = !prev || timeLeft > prev.timeLeft || (timeLeft === prev.timeLeft && moves < prev.moves);
    if (!better) return false;
    raw[String(pairs)] = { timeLeft, moves, date: new Date().toISOString() };
    localStorage.setItem(MATCH_BEST_KEY, JSON.stringify(raw));
    return true;
  } catch {
    return false;
  }
}
