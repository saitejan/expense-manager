import { describe, expect, it } from 'vitest';
import { defaultStatsMonth, monthSummary, spendCalendar } from '../src/utils/summary.ts';
import { at } from './fixtures';

describe('month summary', () => {
  const lent = { ...at('2026-12-01T10:00:00', 'Dinner', 'Food', 1000), person: 'Ravi', personAmount: 400 };
  const monthRows = [
    at('2026-11-03T10:00:00', 'Swiggy', 'Food', 1000),
    at('2026-11-04T10:00:00', 'Rent', 'Bills', 2000),
    at('2026-12-01T10:00:00', 'Swiggy ', 'Food', 300),
    at('2026-12-02T10:00:00', 'swiggy', 'Food', 200),
    at('2026-12-03T10:00:00', 'Uber', 'Travel', 400),
    at('2026-12-04T10:00:00', 'Zerodha', 'Investment', 1000),
    at('2026-12-05T10:00:00', 'Salary', 'Other', 5000, 'credit'),
    lent, // 600 of Food
  ];

  it('opens on last month during the first week', () => {
    expect(defaultStatsMonth(new Date(2026, 0, 5))).toStrictEqual({ year: 2025, month: 11 }); // Jan 5 → last December
    expect(defaultStatsMonth(new Date(2026, 0, 8))).toStrictEqual({ year: 2026, month: 0 });
  });

  it('compares two months', () => {
    const dec = monthSummary(monthRows, '2026-12', e => e.amount, { '2026-11': 10000, '2026-12': 12500 });
    expect([dec.spent, dec.prevSpent, dec.change, dec.income, dec.invested, dec.saved, dec.netWorthChange]).toStrictEqual([1500, 3000, -50, 5000, 1000, 2500, 2500]);
    expect(dec.merchants).toStrictEqual([{ name: 'Dinner', spent: 600 }, { name: 'Swiggy ', spent: 500 }, { name: 'Uber', spent: 400 }]);
    expect(dec.tagChange).toStrictEqual({ tag: 'Bills', spent: 0, prevSpent: 2000 });
    expect(monthSummary(monthRows, '2026-11', e => e.amount).change).toBeNull(); // no October spending
  });
});

describe('spending calendar', () => {
  it('shades days by quintile', () => {
    const cal = spendCalendar('2026-12', new Map([['2026-12-01', 10], ['2026-12-02', 20], ['2026-12-03', 30], ['2026-12-04', 40], ['2026-12-05', 50], ['2026-12-06', -5]]));
    expect(cal[0]).toBeNull();
    expect(cal).toHaveLength(1 + 31);
    expect(cal.slice(1, 8).map(c => c!.bucket)).toStrictEqual([1, 2, 3, 4, 5, 0, 0]); // a refund day counts as no spending
    expect(spendCalendar('2026-12', new Map([['2026-12-09', 7]]))[9]).toStrictEqual({ date: '2026-12-09', day: 9, amount: 7, bucket: 5 }); // a single spending day is the busiest day
  });
});
