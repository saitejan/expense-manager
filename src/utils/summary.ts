/**
 * Month-end summary and the spending calendar on the Stats tab. Pure helpers, checked in scripts/selfcheck.ts.
 */

import type { Expense } from '../types';
import { incomeShare, investedShare, spendFactor, spendParts, spendSign } from './money.ts';
import { addMonths } from './recurring.ts';
import { merchantKey } from './transactions.ts';

/** Month the Stats tab starts on: last month on days 1-7 (it just ended), else this month */
export const defaultStatsMonth = (now: Date): { year: number; month: number } => {
  const start = now.getDate() <= 7 ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : now;
  return { year: start.getFullYear(), month: start.getMonth() };
};

export interface MonthSummary {
  spent: number;
  prevSpent: number;
  /** Percent change vs the previous month. null when the previous month has no spending. */
  change: number | null;
  /** Top 3 merchants by spending (merchantKey groups them). `name` is the latest description. */
  merchants: { name: string; spent: number }[];
  /** Tag with the largest change vs the previous month */
  tagChange: { tag: string; spent: number; prevSpent: number } | null;
  income: number;
  invested: number;
  /** income − spent − invested */
  saved: number;
  /** From netWorth.history: this month less the previous month. null when either is missing. */
  netWorthChange: number | null;
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * @param expenses - Entries of `month` and the month before (more is fine), newest first
 * @param month - YYYY-MM
 * @param amountOf - Unsigned amount in the display currency
 * @param history - netWorth.history (YYYY-MM → net worth)
 */
export const monthSummary = (
  expenses: Expense[],
  month: string,
  amountOf: (e: Expense) => number,
  history: Record<string, number> = {}
): MonthSummary => {
  const prevMonth = addMonths(month, -1);
  const tags = new Map<string, [number, number]>();
  const merchants = new Map<string, { name: string; spent: number }>();
  let spent = 0, prevSpent = 0, income = 0, invested = 0;
  for (const e of expenses) {
    const key = e.dateStr.slice(0, 7);
    const current = key === month;
    if (!current && key !== prevMonth) continue;
    const amount = amountOf(e);
    const spend = spendFactor(e) * amount;
    for (const [tag, share] of spendParts(e)) {
      const pair = tags.get(tag) || [0, 0];
      pair[current ? 0 : 1] += spendSign(e) * amount * share;
      tags.set(tag, pair);
    }
    if (!current) { prevSpent += spend; continue; }
    spent += spend;
    income += incomeShare(e) * amount;
    invested += investedShare(e) * amount;
    if (spend) {
      const m = merchants.get(merchantKey(e.description)) || { name: e.description, spent: 0 };
      m.spent += spend;
      merchants.set(merchantKey(e.description), m);
    }
  }
  const tagChange = [...tags]
    .map(([tag, [now, prev]]) => ({ tag, spent: round(now), prevSpent: round(prev) }))
    .filter(t => t.spent !== t.prevSpent)
    .sort((a, b) => Math.abs(b.spent - b.prevSpent) - Math.abs(a.spent - a.prevSpent))[0] || null;
  return {
    spent: round(spent),
    prevSpent: round(prevSpent),
    change: prevSpent > 0 ? round(((spent - prevSpent) / prevSpent) * 100) : null,
    merchants: [...merchants.values()].filter(m => m.spent > 0).sort((a, b) => b.spent - a.spent).slice(0, 3).map(m => ({ ...m, spent: round(m.spent) })),
    tagChange,
    income: round(income),
    invested: round(invested),
    saved: round(income - spent - invested),
    netWorthChange: history[month] !== undefined && history[prevMonth] !== undefined ? round(history[month] - history[prevMonth]) : null,
  };
};

export interface CalendarDay {
  /** YYYY-MM-DD */
  date: string;
  day: number;
  amount: number;
  /** 0 = no spending; 1-5 = quintile of the spending days */
  bucket: number;
}

/**
 * Month grid, Monday first. Leading nulls fill the days before the 1st.
 * Buckets come from the quintiles of the days with spending, so one large day does not flatten the rest.
 * @param totals - YYYY-MM-DD → spending on that day
 */
export const spendCalendar = (month: string, totals: Map<string, number>): (CalendarDay | null)[] => {
  const [year, m] = month.split('-').map(Number);
  const days = new Date(year, m, 0).getDate();
  const lead = (new Date(year, m - 1, 1).getDay() + 6) % 7;
  const positive = [...totals].filter(([d, v]) => d.startsWith(month) && v > 0).map(([, v]) => v).sort((a, b) => a - b);
  // Share of spending days at or below this amount, in fifths. The largest day (and a single day) is always 5.
  const bucketOf = (amount: number) => Math.max(1, Math.ceil((5 * positive.filter(v => v <= amount).length) / positive.length));
  const cells: (CalendarDay | null)[] = Array(lead).fill(null);
  for (let day = 1; day <= days; day++) {
    const date = `${month}-${String(day).padStart(2, '0')}`;
    const amount = round(totals.get(date) || 0);
    cells.push({ date, day, amount, bucket: amount > 0 ? bucketOf(amount) : 0 });
  }
  return cells;
};
