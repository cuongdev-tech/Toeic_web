import { fetchApi } from './api';

export type SessionKind = 'PRACTICE' | 'LISTENING' | 'QUIZ' | 'MATCH' | 'SPEAK';

/**
 * Ghi phiên luyện nhẹ cho streak mở rộng (Đợt A).
 * Fire-and-forget: lỗi mạng/server bị bỏ qua, không chặn UX màn result.
 * Validate nhẹ ở client để khỏi spam request rác; server validate lại đầy đủ.
 */
export function logPracticeSession(input: {
  kind: SessionKind;
  partNumber?: number | null;
  total: number;
  correct: number;
  seconds?: number;
}): void {
  if (!Number.isInteger(input.total) || input.total < 1 || input.total > 200) return;
  const correct = Number.isInteger(input.correct)
    ? Math.max(0, Math.min(input.total, input.correct))
    : 0;
  void fetchApi('/practice-sessions', {
    method: 'POST',
    body: JSON.stringify({
      kind: input.kind,
      partNumber: input.partNumber ?? null,
      total: input.total,
      correct,
      seconds: Math.max(0, Math.floor(input.seconds ?? 0)),
    }),
  }).catch(() => undefined);
}
