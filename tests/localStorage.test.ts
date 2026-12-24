import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_STORAGE_KEY, THEME_KEY } from '../src/constants';
import { clearAppStorage, loadExpensesFromLocalStorage, saveAllExpensesToLocalStorage } from '../src/services/localStorage';
import { at, memoryStorage } from './fixtures';

afterEach(() => vi.unstubAllGlobals());

describe('entries on this device', () => {
  it('load back split into synced and pending, newest first', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    const old = at('2026-12-01T10:00:00', 'Old', 'Food');
    const recent = at('2026-12-02T10:00:00', 'Recent', 'Food');
    const pending = { ...at('2026-12-03T10:00:00', 'Pending', 'Food'), syncStatus: 'pending' as const };
    saveAllExpensesToLocalStorage([old, recent], [pending]);
    const setSynced = vi.fn();
    const setPending = vi.fn();
    loadExpensesFromLocalStorage(setSynced, setPending);
    expect(setSynced.mock.calls[0][0]).toMatchObject([{ description: 'Recent', timestamp: recent.timestamp }, { description: 'Old' }]);
    expect(setPending.mock.calls[0][0]).toMatchObject([{ description: 'Pending' }]);
  });
});

describe('sign-out', () => {
  it('removes user data, and keeps the theme and data of other apps', () => {
    const storage = memoryStorage({ [LOCAL_STORAGE_KEY]: '[]', moneytrack_anything_new: '1', expense_gmail_settings: '{}', [THEME_KEY]: 'dark', other_app: 'x' });
    vi.stubGlobal('localStorage', storage);
    clearAppStorage();
    expect(Object.keys(storage).sort()).toStrictEqual([THEME_KEY, 'other_app'].sort());
  });
});
