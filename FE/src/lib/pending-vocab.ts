import { ApiError, fetchApi } from './api';
import { currentAccountId } from './account-storage';

type Word = { word: string; meaning: string; example?: string };

function load(key: string): Word[] {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

function mayRetry(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500);
}

function postWord(word: Word) {
  return fetchApi('/vocab', { method: 'POST', body: JSON.stringify(word) });
}

export async function saveWord(word: Word): Promise<'saved' | 'pending'> {
  const owner = currentAccountId();
  try {
    await postWord(word);
    return 'saved';
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return 'saved';
    if (!owner || !mayRetry(error)) throw error;
    const key = `toeic-pending-vocab:${owner}`;
    const words = load(key).filter((item) => item.word.toLowerCase() !== word.word.toLowerCase());
    localStorage.setItem(key, JSON.stringify([...words, word]));
    return 'pending';
  }
}

const syncing = new Map<string, Promise<number>>();

export function syncPendingWords(): Promise<number> {
  const owner = currentAccountId();
  if (!owner) return Promise.resolve(0);
  const active = syncing.get(owner);
  if (active) return active;
  const key = `toeic-pending-vocab:${owner}`;
  const task = (async () => {
    for (const word of load(key)) {
      if (currentAccountId() !== owner) break;
      try {
        await postWord(word);
      } catch (error) {
        if (!(error instanceof ApiError) || (error.status !== 409 && error.status !== 400 && error.status !== 422)) break;
      }
      const remaining = load(key).filter((item) => item.word !== word.word || item.meaning !== word.meaning);
      localStorage.setItem(key, JSON.stringify(remaining));
    }
    return load(key).length;
  })().finally(() => syncing.delete(owner));
  syncing.set(owner, task);
  return task;
}
