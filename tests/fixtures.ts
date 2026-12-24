/** Made-up entries shared by the tests */
import type { Expense } from '../src/types';
import type { ParsedTransaction } from '../src/types/gmail';

export const at = (iso: string, description: string, tag: string, amount = 100, type?: 'credit'): Expense => ({
  id: iso + description, userId: 'u', amount, currency: 'INR', amountINR: amount, amountUSD: amount / 88,
  description, tag, timestamp: new Date(iso), dateStr: iso.slice(0, 10), timeStr: '10:00', syncStatus: 'synced', type,
});
export const entry = (dateStr: string, amount: number, extra: Partial<Expense> = {}): Expense => ({
  ...at(`${dateStr}T10:00:00`, 'x', 'Food', amount), id: `${dateStr}-${amount}-${extra.type || ''}`, ...extra,
});
export const bank = { name: 'HDFC', kind: 'bank' as const, currency: 'INR', openingBalance: 10000, openingDate: '2026-11-01' };
export const card = { name: 'Amex', kind: 'card' as const, currency: 'INR', openingBalance: 0, openingDate: '2026-10-01', statementDay: 20, dueDay: 8 };
export const sms = (merchantName: string | undefined, description: string, suggestedTag: string): ParsedTransaction => ({
  emailId: description, amount: 100, currency: 'INR', description, suggestedTag, transactionType: 'debit',
  timestamp: 0, merchantName, rawEmailSubject: '', source: 'sms',
});

/** Enough of localStorage for the code under test. Object.keys lists the stored keys, as in a browser. */
export const memoryStorage = (initial: Record<string, string> = {}): Storage => {
  const store: Record<string, string> = { ...initial };
  return new Proxy({} as Storage, {
    get: (_, key) => ({
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => { store[k] = String(v); },
      removeItem: (k: string) => { delete store[k]; },
    })[key as 'getItem'],
    ownKeys: () => Object.keys(store),
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  });
};
