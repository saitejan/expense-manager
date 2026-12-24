import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fromFirebaseExpense, toFirebaseExpense } from '../src/services/firebase/database';
import type { Expense } from '../src/types';
import { at } from './fixtures';

/** An entry with every optional field that can go together */
const full: Expense = {
  ...at('2026-12-01T10:00:00', 'Dinner', 'Food', 1000),
  tripId: 'goa', hasReceipt: true, accountId: 'bank', note: 'team', person: 'Ravi', personAmount: 400,
  splits: [{ tag: 'Food', amount: 700 }, { tag: 'Me', amount: 300 }],
};

describe('stored expense', () => {
  it('comes back the same', () => {
    const back = fromFirebaseExpense(full.id, toFirebaseExpense('u', full));
    expect(back).toEqual({ ...full, syncStatus: 'synced' });
  });

  it('has no undefined value, which the Realtime Database rejects', () => {
    const stored = toFirebaseExpense('u', { ...full, tripId: undefined, note: undefined, person: undefined });
    expect(Object.values(stored)).not.toContain(undefined);
  });

  it('drops the hint once the entry has an account, and the target account unless it is a transfer', () => {
    const hinted = { ...full, accountId: undefined, accountHint: { last4: '1234' }, toAccountId: 'card' };
    expect(toFirebaseExpense('u', hinted)).toMatchObject({ accountHint: { last4: '1234' } });
    expect(toFirebaseExpense('u', hinted)).not.toHaveProperty('toAccountId');
    expect(toFirebaseExpense('u', { ...hinted, accountId: 'bank' })).not.toHaveProperty('accountHint');
  });

  it('uses only fields that the security rules accept', () => {
    // The rules reject unknown fields, so a field missing there makes every save fail
    const { rules } = JSON.parse(readFileSync('firebase-rules.json', 'utf8'));
    const allowed = Object.keys(rules.users.$uid.expenses.$expenseId);
    const written = [
      toFirebaseExpense('u', full),
      toFirebaseExpense('u', { ...full, type: 'transfer', toAccountId: 'card' }),
      toFirebaseExpense('u', { ...full, accountId: undefined, accountHint: { last4: '1234', bank: 'SBI', card: true } }),
    ].flatMap(Object.keys);
    expect(allowed).toEqual(expect.arrayContaining(written));
  });
});

describe('security rules', () => {
  const { rules } = JSON.parse(readFileSync('firebase-rules.json', 'utf8'));

  it('give a user only their own data', () => {
    for (const access of [rules.users.$uid['.read'], rules.users.$uid['.write']]) {
      expect(access).toContain('auth.uid == $uid');
      expect(access).toContain("child('allowedUsers').child(auth.uid).val() === true");
    }
  });

  it('do not open the whole database', () => {
    expect(rules).not.toHaveProperty('.read');
    expect(rules).not.toHaveProperty('.write');
    expect(rules.allowedUsers['.write']).toBe(false);
  });
});
