/**
 * Finds payments that repeat every month (subscriptions, rent, EMIs) and are not a recurring rule yet
 */

import type { Expense, RecurringRule } from '../types';
import { merchantKey } from './transactions.ts';
import { toMonthKey, addMonths } from './recurring.ts';

export interface RecurringSuggestion {
  key: string;
  description: string;
  tag: string;
  amount: number;
  currency: string;
  dayOfMonth: number;
  months: number;
  /** YYYY-MM of the latest payment */
  lastMonth: string;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * A payee seen in at least 3 consecutive months, ending this month or last, at a steady amount (±15%)
 * @param expenses - Any order
 * @param credits - Look at income (e.g. salary) instead of debits
 */
export const detectRecurring = (expenses: Expense[], rules: RecurringRule[], today: Date, dismissed: string[] = [], credits = false): RecurringSuggestion[] => {
  const covered = new Set([...rules.map(r => merchantKey(r.description)), ...dismissed]);
  const groups = new Map<string, Expense[]>();
  for (const expense of expenses) {
    if ((credits ? expense.type !== 'credit' : expense.type) || expense.id.startsWith('rec-')) continue; // not ones a rule made
    const key = merchantKey(expense.description);
    if (!key || covered.has(key)) continue;
    groups.set(key, [...(groups.get(key) || []), expense]);
  }

  const thisMonth = toMonthKey(today);
  const suggestions: RecurringSuggestion[] = [];
  for (const [key, list] of groups) {
    const byMonth = new Map<string, Expense>();
    for (const e of list) {
      const month = e.dateStr.slice(0, 7);
      const prev = byMonth.get(month);
      if (!prev || e.timestamp > prev.timestamp) byMonth.set(month, e);
    }
    // Walk back from this month (or last, if not paid yet this month)
    let month = byMonth.has(thisMonth) ? thisMonth : addMonths(thisMonth, -1);
    const run: Expense[] = [];
    while (byMonth.has(month)) {
      run.push(byMonth.get(month)!);
      month = addMonths(month, -1);
    }
    if (run.length < 3) continue;
    const amount = median(run.map(e => e.amount));
    if (run.some(e => Math.abs(e.amount - amount) > amount * 0.15)) continue;
    const latest = run[0];
    suggestions.push({
      key,
      description: latest.description.trim(),
      tag: latest.tag,
      amount: Math.round(amount * 100) / 100,
      currency: latest.currency,
      dayOfMonth: Math.round(median(run.map(e => Number(e.dateStr.slice(8, 10))))),
      months: run.length,
      lastMonth: latest.dateStr.slice(0, 7),
    });
  }
  return suggestions.sort((a, b) => b.months - a.months);
};
