import { ApiError, fetchApi } from './api';
import { currentAccountId } from './account-storage';

export type SessionKind = 'PRACTICE' | 'LISTENING' | 'QUIZ' | 'MATCH' | 'SPEAK';

type Session = {
  clientId?: string;
  kind: SessionKind;
  partNumber?: number | null;
  total: number;
  correct: number;
  seconds?: number;
  receipts?: string[];
};

type PendingSession = Session & { clientId: string };

function readSessions(key: string): PendingSession[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function postSession(session: PendingSession) {
  return fetchApi('/practice-sessions', { method: 'POST', body: JSON.stringify(session) });
}

const flushing = new Set<string>();

export async function flushPracticeSessions(): Promise<void> {
  const owner = currentAccountId();
  if (!owner || flushing.has(owner)) return;
  const key = `toeic-practice-pending:${owner}`;
  flushing.add(owner);
  try {
    for (const session of readSessions(key)) {
      if (currentAccountId() !== owner) break;
      try {
        await postSession(session);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 400) break;
      }
      localStorage.setItem(key, JSON.stringify(readSessions(key).filter((row) => row.clientId !== session.clientId)));
    }
  } catch { /* Storage unavailable. */ }
  finally { flushing.delete(owner); }
}

export function logPracticeSession(input: Session): void {
  const owner = currentAccountId();
  if (!owner || !Number.isInteger(input.total) || input.total < 1 || input.total > 200) return;
  const session: PendingSession = {
    ...input,
    clientId: input.clientId ?? (crypto.randomUUID?.() ?? [...crypto.getRandomValues(new Uint8Array(18))].map((byte) => byte.toString(16).padStart(2, '0')).join('')),
    correct: Number.isInteger(input.correct) ? Math.max(0, Math.min(input.total, input.correct)) : 0,
    seconds: Math.max(0, Math.floor(input.seconds ?? 0)),
  };
  const key = `toeic-practice-pending:${owner}`;
  try {
    localStorage.setItem(key, JSON.stringify([...readSessions(key).filter(row => row.clientId !== session.clientId), session]));
  } catch {
    void postSession(session).catch(() => undefined);
    return;
  }
  void flushPracticeSessions();
}
