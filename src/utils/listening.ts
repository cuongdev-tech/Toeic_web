import { isListeningPart } from './exam-validation';

/** 4 chế độ luyện Nghe (Phase 1). choice dùng được mọi Part, 3 mode còn lại chỉ Part Nghe. */
export const LISTENING_MODES = ['choice', 'cloze', 'dictation', 'full'] as const;
export type ListeningMode = (typeof LISTENING_MODES)[number];

export function validateListeningMode(
  value: unknown,
  partNumber: number,
): { ok: true; mode: ListeningMode | null } | { ok: false; message: string } {
  if (value === undefined || value === null || value === '') return { ok: true, mode: null };
  const mode = String(value).trim().toLowerCase();
  if (!(LISTENING_MODES as readonly string[]).includes(mode)) {
    return { ok: false, message: 'listeningMode phải là choice, cloze, dictation hoặc full.' };
  }
  if (mode !== 'choice' && !isListeningPart(partNumber)) {
    return { ok: false, message: `Chế độ ${mode} chỉ dùng cho Part Nghe (1-4).` };
  }
  return { ok: true, mode: mode as ListeningMode };
}

/** Practice là chế độ luyện (đã công khai đáp án) nên được kèm transcript cho Part Nghe. */
export function shouldIncludeTranscript(partNumber: number): boolean {
  return isListeningPart(partNumber);
}
