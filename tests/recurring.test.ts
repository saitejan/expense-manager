import { describe, expect, it } from 'vitest';
import { getDueMonths, dueDay, MAX_CATCH_UP_MONTHS } from '../src/utils/recurring.ts';
import { detectRecurring } from '../src/utils/subscriptions.ts';
import { at } from './fixtures';

describe('recurring rules', () => {
  const rule = { startMonth: '2026-08', dayOfMonth: 31, active: true };

  it('clamps the due day to short months', () => {
    expect(dueDay('2026-02', 31)).toBe(28);
    expect(dueDay('2028-02', 31)).toBe(29);
    expect(dueDay('2026-04', 31)).toBe(30);
  });

  it('lists the months that are due', () => {
    expect(getDueMonths(rule, new Date(2026, 9, 23))).toStrictEqual(['2026-08', '2026-09']); // Oct 31 not reached yet
    expect(getDueMonths(rule, new Date(2026, 9, 31))).toStrictEqual(['2026-08', '2026-09', '2026-10']);
    expect(getDueMonths({ ...rule, dayOfMonth: 1, lastGenerated: '2026-10' }, new Date(2026, 9, 23))).toStrictEqual([]);
    expect(getDueMonths({ ...rule, dayOfMonth: 1, lastGenerated: '2026-11', startMonth: '2026-11' }, new Date(2026, 10, 1))).toStrictEqual([]);
    expect(getDueMonths({ startMonth: '2026-12', dayOfMonth: 5, active: true }, new Date(2027, 0, 5))).toStrictEqual(['2026-12', '2027-01']); // year rollover
    expect(getDueMonths({ ...rule, active: false }, new Date(2026, 9, 31))).toStrictEqual([]);
  });

  it('stops the catch-up after a year away', () => {
    const longGap = getDueMonths({ startMonth: '2020-01', dayOfMonth: 1, active: true }, new Date(2026, 9, 23));
    expect(longGap).toHaveLength(MAX_CATCH_UP_MONTHS);
    expect(longGap.at(-1)).toBe('2026-10');
  });
});

describe('subscription detection', () => {
  const monthly = (desc: string, months: string[], amount: number) => months.map(m => ({ ...at(`${m}-05T10:00:00`, desc, 'Bills', amount), id: desc + m }));

  it('finds a payment seen 3 months in a row at a steady amount', () => {
    const subs = detectRecurring([
      ...monthly('Netflix', ['2026-09', '2026-10', '2026-11', '2026-12'], 649),
      ...monthly('Swiggy', ['2026-10', '2026-11'], 400), // only 2 months
      ...monthly('Electricity', ['2026-09', '2026-10', '2026-11'], 1200).map((e, i) => ({ ...e, amount: [800, 1200, 2000][i] })), // amount varies
      ...monthly('Gym', ['2026-08', '2026-09', '2026-11'], 1500), // gap in October
    ], [], new Date(2026, 11, 7));
    expect(subs.map(s => [s.description, s.amount, s.dayOfMonth, s.months])).toStrictEqual([['Netflix', 649, 5, 4]]);
  });

  it('skips payees that have a rule', () => {
    expect(detectRecurring(monthly('Netflix', ['2026-10', '2026-11', '2026-12'], 649), [{ id: 'x', description: 'netflix', amount: 649, currency: 'INR', tag: 'Bills', dayOfMonth: 5, startMonth: '2026-01', active: true, createdAt: 0 }], new Date(2026, 11, 7))).toStrictEqual([]);
  });

  it('still counts when this month is not paid yet', () => {
    expect(detectRecurring(monthly('Netflix', ['2026-09', '2026-10', '2026-11'], 649), [], new Date(2026, 11, 7)).length).toStrictEqual(1); // not paid yet this month
  });
});
