/**
 * What counts as spending, how splits share an amount between tags, and account balances.
 * Every total, chart and budget goes through spendFactor / spendParts, so the rules live in one place.
 */

import type { Account, Budgets, Expense, ExchangeRates, RecurringRule } from '../types';
import { getExpenseAmountInCurrency } from './currencyUtils.ts';
import { dueDay, addMonths } from './recurring.ts';
import { detectRecurring } from './subscriptions.ts';
import { merchantKey } from './transactions.ts';

/** Money moved into investments: an outflow, but not spending */
export const INVESTMENT_TAG = 'Investment';

type Shareable = Pick<Expense, 'type' | 'tag' | 'amount' | 'splits' | 'person' | 'personAmount'>;

/**
 * Share of the amount that belongs to `person`: money lent (debit) or paid back (credit).
 * That share is not spending or income. Refunds and transfers ignore the person.
 */
export const personShare = (expense: Pick<Expense, 'type' | 'amount' | 'person' | 'personAmount'>): number => {
  if (!expense.person || expense.amount <= 0 || (expense.type && expense.type !== 'debit' && expense.type !== 'credit')) return 0;
  return Math.min(1, Math.max(0, (expense.personAmount ?? expense.amount) / expense.amount));
};

/** Share of a credit that is income: the part a person paid back does not count */
export const incomeShare = (expense: Pick<Expense, 'type' | 'amount' | 'person' | 'personAmount'>): number =>
  expense.type === 'credit' ? 1 - personShare(expense) : 0;

/** [tag, share of the amount] pairs; one pair with share 1 when not split */
export const tagShares = (expense: Pick<Expense, 'tag' | 'amount' | 'splits'>): [string, number][] =>
  expense.splits?.length && expense.amount > 0
    ? expense.splits.map(s => [s.tag, s.amount / expense.amount])
    : [[expense.tag, 1]];

/** +1 expense, -1 refund (takes spending back), 0 income and transfers */
export const spendSign = (expense: Pick<Expense, 'type'>): number =>
  expense.type === 'refund' ? -1 : expense.type === 'credit' || expense.type === 'transfer' ? 0 : 1;

/**
 * The tag parts that count as spending: everything except Investment.
 * The part lent to a person comes off first, then the rest divides between the tags by their shares.
 */
export const spendParts = (expense: Shareable): [string, number][] => {
  const own = 1 - personShare(expense);
  return tagShares(expense).filter(([tag]) => tag !== INVESTMENT_TAG).map(([tag, share]) => [tag, share * own]);
};

/**
 * Multiplier from an entry's amount to its effect on spending: 1 for a plain expense, -1 for a refund,
 * 0 for income, transfers and investments. For a split: the share that is not investment.
 * Every total multiplies by this factor. Per-tag totals use spendSign × the part's share.
 */
export const spendFactor = (expense: Shareable): number =>
  spendSign(expense) * spendParts(expense).reduce((sum, [, share]) => sum + share, 0) || 0; // || 0: no -0

/** Share of a debit that went into investments */
export const investedShare = (expense: Shareable): number =>
  !expense.type || expense.type === 'debit' ? tagShare(expense, INVESTMENT_TAG) * (1 - personShare(expense)) : 0;

export const hasTag = (expense: Pick<Expense, 'tag' | 'splits'>, tag: string): boolean =>
  expense.tag === tag || !!expense.splits?.some(s => s.tag === tag);

/** Share of the expense that belongs to `tag` (0 when it has none) */
export const tagShare = (expense: Pick<Expense, 'tag' | 'amount' | 'splits'>, tag: string): number =>
  tagShares(expense).reduce((sum, [t, share]) => (t === tag ? sum + share : sum), 0);

/**
 * Builds the splits to store: the extra parts, plus the main tag holding whatever is left.
 * @returns undefined when there is nothing to split; a message string when the parts don't fit
 */
export const buildSplits = (
  mainTag: string,
  total: number,
  extra: { tag: string; amount: string }[]
): { tag: string; amount: number }[] | undefined | string => {
  const parts = extra
    .map(p => ({ tag: p.tag.trim(), amount: Math.round(parseFloat(p.amount) * 100) / 100 }))
    .filter(p => p.tag && p.amount > 0);
  if (parts.length === 0) return undefined;
  const merged = new Map<string, number>([[mainTag, 0]]);
  for (const p of parts) merged.set(p.tag, (merged.get(p.tag) || 0) + p.amount);
  const rest = Math.round((total - parts.reduce((s, p) => s + p.amount, 0)) * 100) / 100;
  if (rest < 0) return 'The split parts add up to more than the amount.';
  if (rest === 0 && !parts.some(p => p.tag === mainTag)) return `Nothing is left for ${mainTag}. Pick the other tag as the main tag instead.`;
  merged.set(mainTag, Math.round((merged.get(mainTag)! + rest) * 100) / 100);
  const result = [...merged].filter(([, amount]) => amount > 0).map(([tag, amount]) => ({ tag, amount }));
  return result.length < 2 ? undefined : result;
};

/**
 * Signed effect of an entry on an account's balance, in the account's currency
 */
const balanceEffect = (expense: Expense, accountId: string, account: Account, rates: ExchangeRates | null): number => {
  const amount = expense.currency === account.currency ? expense.amount : getExpenseAmountInCurrency(expense, account.currency, rates);
  let effect = 0;
  if (expense.accountId === accountId) effect += expense.type === 'credit' || expense.type === 'refund' ? amount : -amount;
  if (expense.type === 'transfer' && expense.toAccountId === accountId) effect += amount;
  return effect;
};

/** The entry is already part of the opening balance: on or before openingDate (and openingTime, if set) */
export const inOpening = (expense: Pick<Expense, 'dateStr' | 'timeStr'>, account: Pick<Account, 'openingDate' | 'openingTime'>): boolean => {
  const from = account.openingDate;
  if (!from || expense.dateStr > from) return false;
  return expense.dateStr < from || !account.openingTime || expense.timeStr <= account.openingTime;
};

/**
 * openingTime for an account saved by hand. A balance dated today is as of now, so later entries today count.
 * An older date means the end of that day. The time stays while the balance and date stay the same.
 */
export const manualOpeningTime = (old: Account | undefined, next: Account, now: Date): string | undefined => {
  if (next.openingBalance === undefined) return undefined;
  if (old && old.openingBalance === next.openingBalance && old.openingDate === next.openingDate) return old.openingTime;
  return next.openingDate === todayStr(now) ? now.toTimeString().slice(0, 5) : undefined;
};

/**
 * Balance on `asOf` (end of that day). For a card the balance is negative while money is owed.
 * @returns null when the account has no opening balance (not tracked)
 */
export const accountBalance = (
  accountId: string,
  account: Account,
  expenses: Expense[],
  rates: ExchangeRates | null,
  asOf?: string
): number | null => {
  if (account.openingBalance === undefined) return null;
  const opening = account.kind === 'card' ? -account.openingBalance : account.openingBalance;
  let balance = opening;
  for (const expense of expenses) {
    if (inOpening(expense, account)) continue;
    if (asOf && expense.dateStr > asOf) continue;
    balance += balanceEffect(expense, accountId, account, rates);
  }
  return Math.round(balance * 100) / 100;
};

export interface LedgerRow {
  expense: Expense;
  /** Signed effect on the balance, in the account's currency */
  effect: number;
  /** Balance after this entry. null when the account has no opening balance. */
  balance: number | null;
}

/**
 * Passbook: the account's entries, newest first, each with the balance after it.
 * Same rules as accountBalance: for a tracked account, entries in the opening balance are left out.
 */
export const accountLedger = (accountId: string, account: Account, expenses: Expense[], rates: ExchangeRates | null): LedgerRow[] => {
  const tracked = account.openingBalance !== undefined;
  let balance = !tracked ? 0 : account.kind === 'card' ? -account.openingBalance! : account.openingBalance!;
  const rows: LedgerRow[] = [];
  const own = expenses
    .filter(e => (e.accountId === accountId || (e.type === 'transfer' && e.toAccountId === accountId)) && !(tracked && inOpening(e, account)))
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  for (const expense of own) {
    const effect = balanceEffect(expense, accountId, account, rates);
    balance += effect;
    rows.push({ expense, effect: Math.round(effect * 100) / 100, balance: tracked ? Math.round(balance * 100) / 100 : null });
  }
  return rows.reverse();
};

const toDateStr = (monthKey: string, day: number) => `${monthKey}-${String(dueDay(monthKey, day)).padStart(2, '0')}`;

export interface CardCycle {
  /** YYYY-MM-DD of the last statement */
  statementDate: string;
  dueDate: string;
  /** Owed as of the statement date, less payments since */
  due: number;
  /** Spent since the statement (next bill) */
  cycleSpend: number;
  overdue: boolean;
}

/**
 * Last statement, its due date and what is still to pay on it
 * @param today - YYYY-MM-DD
 */
export const cardCycle = (
  accountId: string,
  account: Account,
  expenses: Expense[],
  rates: ExchangeRates | null,
  today: string
): CardCycle | null => {
  if (account.kind !== 'card' || !account.statementDay) return null;
  const month = today.slice(0, 7);
  let statementDate = toDateStr(month, account.statementDay);
  if (statementDate > today) statementDate = toDateStr(addMonths(month, -1), account.statementDay);
  const dueDay_ = account.dueDay || account.statementDay;
  let dueDate = toDateStr(statementDate.slice(0, 7), dueDay_);
  if (dueDate <= statementDate) dueDate = toDateStr(addMonths(statementDate.slice(0, 7), 1), dueDay_);

  let cycleSpend = 0;
  let paidSince = 0;
  for (const expense of expenses) {
    // Entries in the opening balance are already in the amount owed at the statement
    if (expense.dateStr <= statementDate || inOpening(expense, account)) continue;
    const effect = balanceEffect(expense, accountId, account, rates);
    if (expense.type === 'transfer' && expense.toAccountId === accountId) paidSince += effect;
    else cycleSpend -= effect;
  }
  const atStatement = accountBalance(accountId, account, expenses, rates, statementDate);
  const due = atStatement === null ? 0 : Math.max(0, Math.round((-atStatement - paidSince) * 100) / 100);
  return { statementDate, dueDate, due, cycleSpend: Math.round(cycleSpend * 100) / 100, overdue: due > 0 && today > dueDate };
};

export interface Bill {
  key: string;
  title: string;
  amount: number;
  currency: string;
  /** YYYY-MM-DD */
  date: string;
  status: 'paid' | 'upcoming' | 'overdue';
}

/**
 * This month's recurring entries and card bills, by date
 * @param today - YYYY-MM-DD
 */
export const billsForMonth = (
  rules: RecurringRule[],
  accounts: Record<string, Account>,
  expenses: Expense[],
  rates: ExchangeRates | null,
  today: string
): Bill[] => {
  const month = today.slice(0, 7);
  const ids = new Set(expenses.map(e => e.id));
  const bills: Bill[] = rules
    .filter(rule => rule.active && rule.startMonth <= month)
    .map(rule => {
      const date = toDateStr(month, rule.dayOfMonth);
      return {
        key: `rec-${rule.id}`,
        title: rule.description,
        amount: rule.amount,
        currency: rule.currency,
        date,
        // The app adds recurring entries on the due day. So "paid" means the entry is already logged.
        status: ids.has(`rec-${rule.id}-${month}`) ? 'paid' : 'upcoming',
      };
    });
  for (const [id, account] of Object.entries(accounts)) {
    if (account.closed) continue;
    const cycle = cardCycle(id, account, expenses, rates, today);
    if (!cycle || cycle.dueDate.slice(0, 7) !== month) continue;
    bills.push({
      key: `card-${id}`,
      title: `${account.name} bill`,
      amount: cycle.due,
      currency: account.currency,
      date: cycle.dueDate,
      status: cycle.due === 0 ? 'paid' : cycle.overdue ? 'overdue' : 'upcoming',
    });
  }
  return bills.sort((a, b) => a.date.localeCompare(b.date));
};

export const todayStr = (now = new Date()) => now.toLocaleDateString('en-CA');

export interface SafeToSpend {
  left: number;
  perDay: number;
  /** Days until `until`, today included */
  days: number;
  /** YYYY-MM-DD: the next payday, or the last day of the month */
  until: string;
  payday: boolean;
  currency: string;
}

/**
 * Paydays of the largest income that came in 3+ months in a row (salary).
 * `last` is the date the latest salary came in; `next` is the next expected one.
 * @returns null when no such income exists
 */
const paydays = (expenses: Expense[], now: Date): { last: string; next: string } | null => {
  const salary = detectRecurring(expenses, [], now, [], true).sort((a, b) => b.amount - a.amount)[0];
  if (!salary) return null;
  const today = todayStr(now);
  const month = today.slice(0, 7);
  const thisMonth = toDateStr(month, salary.dayOfMonth);
  const last = expenses
    .filter(e => e.type === 'credit' && merchantKey(e.description) === salary.key)
    .reduce((latest, e) => (e.dateStr > latest ? e.dateStr : latest), '');
  // Paid this month already (early or on time), or late: wait for next month's
  const next = salary.lastMonth === month || thisMonth <= today ? toDateStr(addMonths(month, 1), salary.dayOfMonth) : thisMonth;
  return { last, next };
};

/**
 * Next payday: the day of the largest income that came in 3+ months in a row (salary).
 * @returns null when no such income exists
 */
export const nextPayday = (expenses: Expense[], now: Date): string | null => paydays(expenses, now)?.next ?? null;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

/**
 * Money to spend until payday: what is left of this month's budget, less the recurring bills not yet paid before payday.
 * Without a budget: the income less spending and investments since the last payday (or since the 1st, with no payday).
 * Without a payday the period ends at month end.
 * ponytail: the money left is this month's only. A payday in the next month does not add next month's bills or budget.
 * @param convert - (amount, from, to) currency conversion
 */
export const safeToSpend = (
  expenses: Expense[],
  bills: Bill[],
  budgets: Budgets | null,
  currency: string,
  rates: ExchangeRates | null,
  now: Date,
  convert: (amount: number, from: string, to: string) => number
): SafeToSpend => {
  const today = todayStr(now);
  const month = today.slice(0, 7);
  const pay = paydays(expenses, now);
  const payday = pay?.next ?? null;
  const monthEnd = toDateStr(month, 31);
  const until = payday || monthEnd;
  const days = Math.max(1, daysBetween(today, until) + (payday ? 0 : 1)); // payday itself does not count
  const target = budgets?.total ? budgets.currency : currency;
  // A budget is per calendar month. Income is per pay period: a salary late in the month pays for the next month.
  const from = !budgets?.total && pay ? pay.last : `${month}-01`;
  const inPeriod = expenses.filter(e => e.dateStr >= from && e.dateStr <= monthEnd);
  const amountOf = (e: Expense) => getExpenseAmountInCurrency(e, target, rates);
  const spent = inPeriod.reduce((sum, e) => sum + spendFactor(e) * amountOf(e), 0);
  const available = budgets?.total
    ? budgets.total - spent
    : inPeriod.reduce((sum, e) => sum + (incomeShare(e) - investedShare(e)) * amountOf(e), 0) - spent;
  const unpaid = bills
    // Card bills are left out: card purchases already count as spending on the day they happen
    .filter(b => b.status !== 'paid' && !b.key.startsWith('card-') && (payday ? b.date < payday : b.date <= monthEnd))
    .reduce((sum, b) => sum + convert(b.amount, b.currency, target), 0);
  const left = Math.round((available - unpaid) * 100) / 100;
  return { left, perDay: Math.round((Math.max(0, left) / days) * 100) / 100, days, until, payday: !!payday, currency: target };
};

export interface MerchantSummary {
  /** Same order as the input */
  entries: Expense[];
  spent: number;
  income: number;
  /** Mean spend over the entries that count as spending */
  average: number;
  /** Last 6 months, oldest first */
  months: { month: string; spent: number }[];
}

/**
 * Totals for one merchant. The merchant is merchantKey(description), so "Swiggy " and "swiggy" are the same.
 * Amounts are in `currency`.
 */
export const merchantSummary = (expenses: Expense[], key: string, currency: string, rates: ExchangeRates | null, now: Date): MerchantSummary => {
  const entries = expenses.filter(e => merchantKey(e.description) === key);
  const thisMonth = todayStr(now).slice(0, 7);
  const months = Array.from({ length: 6 }, (_, i) => ({ month: addMonths(thisMonth, i - 5), spent: 0 }));
  let spent = 0;
  let income = 0;
  let spendCount = 0;
  for (const e of entries) {
    const amount = getExpenseAmountInCurrency(e, currency, rates);
    const spend = spendFactor(e) * amount;
    income += incomeShare(e) * amount;
    if (spend !== 0) spendCount++;
    spent += spend;
    const slot = months.find(m => m.month === e.dateStr.slice(0, 7));
    if (slot) slot.spent += spend;
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    entries,
    spent: round(spent),
    income: round(income),
    average: spendCount ? round(spent / spendCount) : 0,
    months: months.map(m => ({ ...m, spent: round(m.spent) })),
  };
};

export interface PersonBalance {
  person: string;
  /** In `currency`. Positive: the person owes you. Negative: you owe the person. */
  balance: number;
}

/**
 * Balance per person: Σ lent (debit parts) − Σ received (credit parts). Names match without case.
 * @returns non-zero balances, largest first
 */
export const personBalances = (expenses: Expense[], currency: string, rates: ExchangeRates | null): PersonBalance[] => {
  const totals = new Map<string, PersonBalance>();
  for (const e of expenses) {
    const share = personShare(e);
    if (!share) continue;
    const key = e.person!.trim().toLowerCase();
    const row = totals.get(key) || { person: e.person!.trim(), balance: 0 };
    row.balance += (e.type === 'credit' ? -1 : 1) * share * getExpenseAmountInCurrency(e, currency, rates);
    totals.set(key, row);
  }
  return [...totals.values()]
    .map(r => ({ ...r, balance: Math.round(r.balance * 100) / 100 }))
    .filter(r => r.balance !== 0)
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
};
