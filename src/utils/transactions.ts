/**
 * Helpers for reviewing imported transactions (Gmail and SMS)
 */

import type { Account, CategoryRule, Expense, MerchantAlias, TransactionType } from '../types';
import type { ParsedTransaction } from '../types/gmail';

const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';

/** Firebase push ids start with the creation time in ms, base-64 encoded in 8 chars */
export const pushIdTime = (id: string): number =>
  [...id.slice(0, 8)].reduce((time, char) => time * 64 + PUSH_CHARS.indexOf(char), 0);

const DUPLICATE_WINDOW_MS = 36 * 60 * 60 * 1000;

/**
 * Same amount within 36h of an existing entry, e.g. the bank sent both an email and an SMS
 */
export const findPossibleDuplicate = (amount: number, timestamp: number, expenses: Expense[]): Expense | undefined =>
  expenses.find(e => Math.abs(e.amount - amount) <= 0.5 && Math.abs(e.timestamp.getTime() - timestamp) <= DUPLICATE_WINDOW_MS);

/** Stable, Firebase-safe key for a payee/merchant name */
export const merchantKey = (name: string): string =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);

/** Fills in what the user called this payee last time (bank SMS only carry the payee's name) */
export const applyMerchantAliases = (
  transactions: ParsedTransaction[],
  aliases: Record<string, MerchantAlias>
): ParsedTransaction[] =>
  transactions.map(t => {
    const alias = t.merchantName ? aliases[merchantKey(t.merchantName)] : undefined;
    return alias ? { ...t, description: alias.description, suggestedTag: alias.tag } : t;
  });

/**
 * Aliases worth saving after an import: payees the user renamed, or ones already remembered whose
 * description/tag changed. Unrenamed payees need no alias; tag history already covers them.
 */
export const learnMerchantAliases = (
  imported: ParsedTransaction[],
  aliases: Record<string, MerchantAlias>
): Record<string, MerchantAlias> => {
  const learned: Record<string, MerchantAlias> = {};
  for (const t of imported) {
    const key = t.merchantName ? merchantKey(t.merchantName) : '';
    const description = t.description.trim();
    if (!key || !description) continue;
    const existing = aliases[key];
    const renamed = description !== t.merchantName;
    const changed = !existing || existing.description !== description || existing.tag !== t.suggestedTag;
    if ((renamed || existing) && changed) learned[key] = { description, tag: t.suggestedTag };
  }
  return learned;
};

/** Flags likely duplicates and deselects them so they need a deliberate tap to import */
export const markPossibleDuplicates = (transactions: ParsedTransaction[], expenses: Expense[]): ParsedTransaction[] =>
  transactions.map(t => {
    const duplicate = t.amount > 0 ? findPossibleDuplicate(t.amount, t.timestamp, expenses) : undefined;
    return duplicate ? { ...t, selected: false, duplicateOf: `${duplicate.description} (${duplicate.dateStr})` } : t;
  });

/** First rule whose text appears in `text` (case-insensitive) */
export const matchCategoryRule = (text: string, rules: CategoryRule[]): CategoryRule | undefined => {
  const lower = text.toLowerCase();
  return rules.find(r => r.match.trim() && lower.includes(r.match.trim().toLowerCase()));
};

/** Applies the user's rules to imported entries (matched on payee name and description) */
export const applyCategoryRules = (transactions: ParsedTransaction[], rules: CategoryRule[]): ParsedTransaction[] =>
  transactions.map(t => {
    const rule = matchCategoryRule(`${t.merchantName || ''} ${t.description}`, rules);
    if (!rule) return t;
    return {
      ...t,
      suggestedTag: rule.tag,
      ...(rule.description ? { description: rule.description } : {}),
      ...(rule.type ? { transactionType: rule.type } : {}),
    };
  });

/** True when an account's last 4 digits end with the alert's digits. ICICI alerts give only 3 ("XX234"). */
export const matchesLast4 = (accountLast4: string | undefined, alertDigits: string | undefined): boolean =>
  !!accountLast4 && !!alertDigits && accountLast4.endsWith(alertDigits);

/** Picks the account whose last 4 digits the alert mentions */
export const applyAccounts = (transactions: ParsedTransaction[], accounts: Record<string, Account>): ParsedTransaction[] =>
  transactions.map(t => {
    if (t.accountId || !t.accountLast4) return t;
    const match = Object.entries(accounts).find(([, a]) => !a.closed && matchesLast4(a.last4, t.accountLast4));
    return match ? { ...t, accountId: match[0] } : t;
  });

const CARD_PAYMENT = /credit\s*card|card\s*(?:bill|payment)|\bcc\s*(?:bill|payment|pmt)|\bcred\b/i;

/**
 * Turns a debit that pays a credit card bill (bank alert, statement row) into a transfer to that card.
 * Then the bill does not count as spending on top of the card's own purchases.
 * Applies only when the user tracks cards. Never applies to entries on a card account (those are purchases).
 * Matches payee/description only: the raw text of a card purchase alert also says "credit card".
 */
export const applyTransferHints = (transactions: ParsedTransaction[], accounts: Record<string, Account>): ParsedTransaction[] => {
  const cards = Object.entries(accounts).filter(([, a]) => a.kind === 'card' && !a.closed);
  if (cards.length === 0) return transactions;
  return transactions.map(t => {
    const text = `${t.merchantName || ''} ${t.description}`;
    const onCard = t.accountId && accounts[t.accountId]?.kind === 'card';
    const fallbackDescription = t.description === t.rawEmailSubject.substring(0, 50); // parser found no payee
    if (t.transactionType !== 'debit' || onCard || fallbackDescription || !CARD_PAYMENT.test(text)) return t;
    const target = cards.length === 1 ? cards[0][0] : cards.find(([, a]) => a.last4 && text.includes(a.last4))?.[0];
    return { ...t, transactionType: 'transfer', ...(target ? { toAccountId: target } : {}) };
  });
};

/** Words that name a payment method or filler, not the payee */
const RULE_FILLER = new Set(['upi', 'pos', 'imps', 'neft', 'rtgs', 'nach', 'ach', 'payment', 'paid', 'to', 'at', 'for', 'the', 'via', 'ref', 'txn', 'in', 'on', 'of', 'and']);

/**
 * Short lower-case key for a category rule: "UPI-SWIGGY-12345" → "swiggy", "KPN Fresh" → "kpn fresh".
 * One word of 4+ letters is enough. A shorter first word takes the next word too.
 * @returns '' when the description has no usable word
 */
export const ruleKeyFromDescription = (description: string): string => {
  const words = description.toLowerCase().replace(/[^a-z\s]+/g, ' ').split(/\s+/).filter(w => w.length > 1 && !RULE_FILLER.has(w));
  if (words.length === 0) return '';
  const key = words[0].length >= 4 || words.length === 1 ? words[0] : `${words[0]} ${words[1]}`;
  return key.length >= 3 ? key : '';
};

/**
 * Rule to save after a tag fix, or undefined when the rules already give this tag.
 * The new rule goes first, so it wins over an older rule that matches the same text.
 */
export const ruleForTagFix = (description: string, tag: string, rules: CategoryRule[]): { rule: CategoryRule; rules: CategoryRule[] } | undefined => {
  const match = ruleKeyFromDescription(description);
  if (!match || matchCategoryRule(description, rules)?.tag === tag) return undefined;
  const rule = { match, tag };
  return { rule, rules: [rule, ...rules.filter(r => r.match.trim().toLowerCase() !== match)] };
};

/** Other entries with the same description and a different tag. Split entries keep their parts. */
export const entriesToRetag = (expenses: Expense[], edited: Pick<Expense, 'id' | 'description' | 'tag'>): Expense[] => {
  const description = edited.description.trim().toLowerCase();
  return expenses.filter(e => e.id !== edited.id && !e.splits?.length && e.tag !== edited.tag && e.description.trim().toLowerCase() === description);
};

export type BulkChange = { tag: string } | { accountId: string } | { type: TransactionType };

/**
 * Applies one change to many entries. Entries the change does not alter are left out.
 * Skipped: split entries on a tag change (their parts keep their tags), and transfers that would go into the same account.
 * A change to 'transfer' removes splits (the edit form does the same). '' as accountId removes the account.
 */
export const bulkEdit = (expenses: Expense[], change: BulkChange): { changed: Expense[]; skipped: number } => {
  const changed: Expense[] = [];
  let skipped = 0;
  for (const e of expenses) {
    let next: Expense;
    if ('tag' in change) {
      if (e.tag === change.tag) continue;
      if (e.splits?.length) { skipped++; continue; }
      next = { ...e, tag: change.tag };
    } else if ('accountId' in change) {
      if ((e.accountId || '') === change.accountId) continue;
      if (e.type === 'transfer' && change.accountId && change.accountId === e.toAccountId) { skipped++; continue; }
      next = { ...e, accountId: change.accountId || undefined };
    } else {
      const type = change.type === 'debit' ? undefined : change.type;
      if (e.type === type) continue;
      next = { ...e, type, ...(type === 'transfer' ? { splits: undefined } : { toAccountId: undefined }) };
    }
    changed.push(next);
  }
  return { changed, skipped };
};
