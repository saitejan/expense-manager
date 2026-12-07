/**
 * Accounts from alerts: bank names, suggestions for accounts the user has not added,
 * and the account a new entry starts with.
 */

import type { Account, AccountHint, AccountKind, Expense } from '../types';
import { BANKS } from '../constants/banks.ts';

/**
 * Bank or issuer named in an alert. The sender address counts first.
 * UPI ids ("shop@okhdfcbank") name the payee's bank, so they do not count.
 */
export const detectBank = (text: string, sender = ''): string | undefined => {
  for (const source of [sender, text.replace(/\S+@\S+/g, ' ')]) {
    let best: { name: string; index: number } | undefined;
    for (const [name, pattern] of BANKS) {
      const index = source.search(pattern);
      if (index >= 0 && (!best || index < best.index)) best = { name, index };
    }
    if (best) return best.name;
  }
  return undefined;
};

/**
 * Credit card alerts. A debit card belongs to a bank account, so it does not count.
 * A bank account that pays a card bill ("debited from a/c ... towards Credit Card payment") does not count.
 */
export const isCardAlert = (text: string): boolean => {
  if (/(?<!card\s*)\b(?:a\/c|acct|account)\b/i.test(text) && /card\s*(?:bill\s*)?payment|towards\s+(?:\w+\s+)*?credit\s*card/i.test(text)) return false;
  return /credit\s*card/i.test(text) || (/\bcard\b/i.test(text) && !/debit\s*card/i.test(text));
};

export interface AccountSuggestion {
  last4: string;
  name: string;
  kind: AccountKind;
  /** Alerts that named this account */
  count: number;
}

/**
 * Groups alert hints by last 4 digits into accounts to add. Skips digits an account already has.
 * ponytail: one group per last4; two banks with the same last 4 digits merge into one suggestion.
 */
export const suggestAccounts = (hints: AccountHint[], accounts: Record<string, Account>): AccountSuggestion[] => {
  const known = new Set(Object.values(accounts).map(a => a.last4).filter(Boolean));
  // `cards` counts the card alerts. The group is a card when most of its alerts are.
  const groups = new Map<string, { bank?: string; cards: number; count: number }>();
  for (const hint of hints) {
    if (!/^\d{4}$/.test(hint.last4) || known.has(hint.last4)) continue;
    const group = groups.get(hint.last4) || { cards: 0, count: 0 };
    groups.set(hint.last4, { bank: group.bank || hint.bank, cards: group.cards + Number(!!hint.card), count: group.count + 1 });
  }
  return [...groups]
    .map(([last4, g]) => {
      const card = g.cards * 2 > g.count;
      return { last4, name: `${g.bank || (card ? 'Card' : 'Bank')} ••${last4}`, kind: (card ? 'card' : 'bank') as AccountKind, count: g.count };
    })
    .sort((a, b) => b.count - a.count);
};

/** Stored entries that a new account with these last 4 digits takes over */
export const entriesForLast4 = (expenses: Expense[], last4: string): Expense[] =>
  expenses.filter(e => !e.accountId && e.accountHint?.last4 === last4);

/**
 * Account a new entry starts with: the last one used for this description,
 * else (when a description is typed) the last one used for the tag, else the default account.
 * @param expenses - Newest first
 * @returns '' for no account
 */
export const pickAccount = (
  description: string,
  tag: string,
  expenses: Expense[],
  accounts: Record<string, Account>,
  defaultAccountId?: string
): string => {
  const open = (id?: string): id is string => !!id && !!accounts[id] && !accounts[id].closed;
  const typed = description.trim().toLowerCase();
  if (typed) {
    const sameDescription = expenses.find(e => open(e.accountId) && e.description.trim().toLowerCase() === typed);
    if (sameDescription) return sameDescription.accountId!;
    // Only with a description: a blank form has the default tag, which the user did not pick
    const sameTag = expenses.find(e => open(e.accountId) && e.tag === tag);
    if (sameTag) return sameTag.accountId!;
  }
  return open(defaultAccountId) ? defaultAccountId : '';
};

/** Balance an alert gave ("Avl Bal"), at the alert's local date and time */
export interface AlertBalance {
  accountId?: string;
  balance?: number;
  currency: string;
  /** YYYY-MM-DD and HH:MM, the same as the entry the alert makes */
  dateStr: string;
  timeStr: string;
}

/**
 * Sets the opening balance of bank and wallet accounts from alert balances. The newest alert wins.
 * An alert that is not newer than the current opening date and time changes nothing.
 * Cards are skipped: their alerts give the available limit, not the amount owed.
 * openingTime keeps entries later on the same day out of the opening balance.
 * @returns the changed accounts map, or null when nothing changed
 */
export const applyAlertBalances = (accounts: Record<string, Account>, alerts: AlertBalance[]): Record<string, Account> | null => {
  let next: Record<string, Account> | null = null;
  for (const alert of alerts) {
    const account: Account | undefined = (next || accounts)[alert.accountId || ''];
    if (!account || account.closed || alert.balance === undefined || !Number.isFinite(alert.balance)) continue;
    if ((account.kind !== 'bank' && account.kind !== 'wallet') || account.currency !== alert.currency) continue;
    const current = account.openingDate ? `${account.openingDate} ${account.openingTime || '23:59'}` : '';
    if (`${alert.dateStr} ${alert.timeStr}` <= current) continue;
    next = { ...(next || accounts), [alert.accountId!]: { ...account, openingBalance: alert.balance, openingDate: alert.dateStr, openingTime: alert.timeStr } };
  }
  return next;
};
