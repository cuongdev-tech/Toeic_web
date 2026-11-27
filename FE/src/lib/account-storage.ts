import { getStoredUserRaw } from './api';

export function currentAccountId(): string | null {
  try {
    const id: unknown = JSON.parse(getStoredUserRaw() || 'null')?.id;
    return typeof id === 'string' && id ? id : null;
  } catch {
    return null;
  }
}

export function accountKey(key: string): string {
  return `${key}:${currentAccountId() ?? 'guest'}`;
}
