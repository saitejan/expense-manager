import { describe, expect, it } from 'vitest';
import { merchantKey } from '../src/utils/transactions.ts';
import { spendSign, spendFactor, investedShare, tagShares, tagShare, buildSplits, accountBalance, accountLedger, cardCycle, billsForMonth, inOpening, manualOpeningTime, nextPayday, safeToSpend, merchantSummary, personShare, incomeShare, spendParts, personBalances } from '../src/utils/money.ts';
import { at, entry, bank, card } from './fixtures';

describe('what counts as spending', () => {
  it('expenses add, refunds subtract, income and transfers do not count', () => {
    expect(spendSign({})).toBe(1);
    expect(spendSign({ type: 'refund' })).toBe(-1);
    expect(spendFactor({ tag: 'Food', amount: 100 })).toBe(1);
    expect(spendFactor({ tag: 'Food', amount: 100, type: 'refund' })).toBe(-1);
    expect(spendFactor({ tag: 'Food', amount: 100, type: 'credit' })).toBe(0);
    expect(spendFactor({ tag: 'Bills', amount: 100, type: 'transfer' })).toBe(0);
  });

  it('investments are not spending', () => {
    expect(spendFactor({ tag: 'Investment', amount: 100 })).toBe(0);
    expect(spendFactor({ tag: 'Investment', amount: 100, type: 'refund' })).toBe(0); // refunded investment was never spending
    expect(spendFactor({ tag: 'Food', amount: 1000, splits: [{ tag: 'Food', amount: 500 }, { tag: 'Investment', amount: 500 }] })).toBe(0.5);
    expect(spendFactor({ tag: 'Investment', amount: 1000, splits: [{ tag: 'Investment', amount: 700 }, { tag: 'Food', amount: 300 }] })).toBe(0.3);
    expect(investedShare({ tag: 'Investment', amount: 1000, splits: [{ tag: 'Investment', amount: 700 }, { tag: 'Food', amount: 300 }] })).toBe(0.7);
    expect(investedShare({ tag: 'Investment', amount: 100, type: 'credit' })).toBe(0);
  });

  it('a split shares the amount between tags', () => {
    expect(tagShares({ tag: 'Food', amount: 100 })).toStrictEqual([['Food', 1]]);
    const split = { tag: 'Food', amount: 1000, splits: [{ tag: 'Food', amount: 700 }, { tag: 'Baby', amount: 300 }] };
    expect(tagShares(split)).toStrictEqual([['Food', 0.7], ['Baby', 0.3]]);
    expect(tagShare(split, 'Baby')).toBe(0.3);
    expect(tagShare(split, 'Travel')).toBe(0);
  });

  it('split parts must fit in the amount', () => {
    expect(buildSplits('Food', 1000, [{ tag: 'Baby', amount: '300' }])).toStrictEqual([{ tag: 'Food', amount: 700 }, { tag: 'Baby', amount: 300 }]);
    expect(typeof buildSplits('Food', 1000, [{ tag: 'Baby', amount: '1000' }])).toBe('string'); // nothing left for Food: refuse, don't drop the split
    expect(buildSplits('Food', 1000, [{ tag: 'Baby', amount: '' }])).toBeUndefined();
    expect(typeof buildSplits('Food', 100, [{ tag: 'Baby', amount: '150' }])).toBe('string');
    expect(buildSplits('Food', 100, [{ tag: 'Baby', amount: '20' }, { tag: 'Baby', amount: '30' }])).toStrictEqual([{ tag: 'Food', amount: 50 }, { tag: 'Baby', amount: 50 }]);
  });
});

describe('account balance', () => {
  const ledger = [
    entry('2026-10-31', 999, { accountId: 'bank' }), // before opening: already in the opening balance
    entry('2026-11-02', 500, { accountId: 'bank' }),
    entry('2026-11-03', 50000, { accountId: 'bank', type: 'credit' }),
    entry('2026-11-05', 2000, { accountId: 'card' }),
    entry('2026-11-15', 1000, { accountId: 'card' }),
    entry('2026-11-16', 200, { accountId: 'card', type: 'refund' }),
    entry('2026-11-25', 700, { accountId: 'card' }), // after the Nov 20 statement
    entry('2026-12-01', 1000, { accountId: 'bank', toAccountId: 'card', type: 'transfer' }), // part payment
  ];

  it('starts from the opening balance', () => {
    expect(accountBalance('bank', bank, ledger, null)).toBe(10000 - 500 + 50000 - 1000);
    expect(accountBalance('card', card, ledger, null)).toBe(-(2000 + 1000 - 200 + 700 - 1000));
    expect(accountBalance('bank', { ...bank, openingBalance: undefined }, ledger, null)).toBeNull();
  });

  it('the passbook ends on the same balance', () => {
    const bankLedger = accountLedger('bank', bank, ledger, null);
    expect(bankLedger.map(r => [r.effect, r.balance])).toStrictEqual([[-1000, 58500], [50000, 59500], [-500, 9500]]);
    expect(accountLedger('card', card, ledger, null).map(r => r.balance)).toStrictEqual([-2500, -3500, -2800, -3000, -2000]);
    expect(accountLedger('card', card, ledger, null)[0].balance).toBe(accountBalance('card', card, ledger, null));
    expect(accountLedger('bank', { ...bank, openingBalance: undefined }, ledger, null).map(r => r.balance)).toStrictEqual([null, null, null, null]); // untracked: all entries, no balance
  });

  it('counts entries later on the opening day', () => {
    const timed = { ...bank, openingBalance: 1000, openingDate: '2026-12-01', openingTime: '10:00' };
    const sameDay = [
      { ...entry('2026-12-01', 100, { accountId: 'bank' }), timeStr: '09:00' }, // in the opening balance
      { ...entry('2026-12-01', 30, { accountId: 'bank' }), timeStr: '11:00' },
      entry('2026-12-02', 50, { accountId: 'bank' }),
    ];
    expect(inOpening({ dateStr: '2026-12-01', timeStr: '10:00' }, timed)).toBe(true);
    expect(inOpening({ dateStr: '2026-12-01', timeStr: '23:00' }, { openingDate: '2026-12-01' })).toBe(true); // no time: whole day
    expect(accountBalance('bank', timed, sameDay, null)).toBe(1000 - 30 - 50);
    expect(accountLedger('bank', timed, sameDay, null).map(r => r.balance)).toStrictEqual([920, 970]);
  });

  it('a typed balance dated today is as of now', () => {
    const now1530 = new Date('2026-12-07T15:30:00');
    const typed = { ...bank, openingBalance: 500, openingDate: '2026-12-07' };
    expect(manualOpeningTime(undefined, typed, now1530)).toBe('15:30');
    expect(manualOpeningTime(undefined, { ...typed, openingDate: '2026-12-06' }, now1530)).toBeUndefined();
    expect(manualOpeningTime({ ...typed, openingTime: '09:00' }, { ...typed, name: 'Renamed' }, now1530)).toBe('09:00'); // same balance and date
    expect(manualOpeningTime({ ...typed, openingTime: '09:00' }, { ...typed, openingBalance: 600 }, now1530)).toBe('15:30');
    expect(manualOpeningTime({ ...typed, openingDate: '2026-12-01', openingTime: '09:00' }, { ...typed, openingDate: '2026-12-02' }, now1530)).toBeUndefined();
    expect(accountBalance('bank', { ...typed, openingTime: '15:30' }, [{ ...entry('2026-12-07', 40, { accountId: 'bank' }), timeStr: '16:00' }], null)).toBe(460);
  });
});

describe('card bills', () => {
  const ledger = [
    entry('2026-10-31', 999, { accountId: 'bank' }), // before opening: already in the opening balance
    entry('2026-11-02', 500, { accountId: 'bank' }),
    entry('2026-11-03', 50000, { accountId: 'bank', type: 'credit' }),
    entry('2026-11-05', 2000, { accountId: 'card' }),
    entry('2026-11-15', 1000, { accountId: 'card' }),
    entry('2026-11-16', 200, { accountId: 'card', type: 'refund' }),
    entry('2026-11-25', 700, { accountId: 'card' }), // after the Nov 20 statement
    entry('2026-12-01', 1000, { accountId: 'bank', toAccountId: 'card', type: 'transfer' }), // part payment
  ];

  it('gives the statement, due date and amount due', () => {
    const cycle = cardCycle('card', card, ledger, null, '2026-12-05')!;
    expect(cycle).toStrictEqual({ statementDate: '2026-11-20', dueDate: '2026-12-08', due: 1800, cycleSpend: 700, overdue: false });
    expect(cardCycle('card', card, ledger, null, '2026-12-10')!.overdue).toBe(true);
  });

  it('does not count spending before the amount owed twice', () => {
    const card2 = { ...card, openingBalance: 3000, openingDate: '2026-11-25' };
    const card2Ledger = [
      entry('2026-11-23', 400, { accountId: 'card2' }),
      entry('2026-11-24', 1000, { accountId: 'bank', toAccountId: 'card2', type: 'transfer' }),
      entry('2026-11-28', 200, { accountId: 'card2' }),
    ];
    expect([cardCycle('card2', card2, card2Ledger, null, '2026-12-05')!.due, cardCycle('card2', card2, card2Ledger, null, '2026-12-05')!.cycleSpend]).toStrictEqual([3000, 200]);
  });

  it('lists the bills of the month', () => {
    const bills = billsForMonth(
      [{ id: 'r1', description: 'Rent', amount: 20000, currency: 'INR', tag: 'Bills', dayOfMonth: 31, startMonth: '2026-01', active: true, createdAt: 0 }],
      { card }, [...ledger, entry('2026-11-30', 20000, { id: 'rec-r1-2026-11' })], null, '2026-12-10'
    );
    expect(bills.map(b => [b.title, b.date, b.status, b.amount])).toStrictEqual([['Amex bill', '2026-12-08', 'overdue', 1800], ['Rent', '2026-12-31', 'upcoming', 20000]]);
    expect(billsForMonth([], { card }, ledger, null, '2026-11-10')[0].status).toBe('paid'); // nothing owed on the Oct 20 statement
  });
});

describe('safe to spend', () => {
  const dec10 = new Date('2026-12-10T12:00:00');
  const salary = ['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01'].map(d => at(`${d}T09:00:00`, 'ACME payroll', 'Other', 100000, 'credit'));
  const decSpend = [at('2026-12-03T10:00:00', 'Groceries', 'Food', 20000), at('2026-12-04T10:00:00', 'SIP', 'Investment', 10000)];
  const monthBills = [
    { key: 'rec-r1', title: 'Rent', amount: 20000, currency: 'INR', date: '2026-12-31', status: 'upcoming' as const },
    { key: 'rec-r2', title: 'Gym', amount: 999, currency: 'INR', date: '2026-12-02', status: 'paid' as const },
    { key: 'card-amex', title: 'Amex bill', amount: 5000, currency: 'INR', date: '2026-12-08', status: 'overdue' as const },
  ];
  const same = (amount: number) => amount;

  it('finds the next payday from a regular salary', () => {
    expect(nextPayday(salary, dec10)).toBe('2027-01-01'); // paid this month already
    expect(nextPayday(['2026-09-25', '2026-10-25', '2026-11-25'].map(d => at(`${d}T09:00:00`, 'ACME', 'Other', 50000, 'credit')), dec10)).toBe('2026-12-25');
    expect(nextPayday(salary.slice(2), dec10)).toBeNull(); // 2 months: not regular yet
  });

  it('is income less spending, investments and unpaid bills', () => {
    expect(safeToSpend([...salary, ...decSpend], monthBills, null, 'INR', null, dec10, same)).toStrictEqual({ left: 50000, perDay: 2272.73, days: 22, until: '2027-01-01', payday: true, currency: 'INR' }); // 100000 - 20000 - 10000 invested - 20000 rent
    expect(safeToSpend([...salary, ...decSpend], monthBills, { currency: 'INR', total: 40000 }, 'INR', null, dec10, same).left).toBe(0); // 40000 - 20000 - 20000
  });

  it('counts from the last payday when salary comes late in the month', () => {
    const lateSalary = ['2026-09-30', '2026-10-30', '2026-11-30'].map(d => at(`${d}T09:00:00`, 'ACME payroll', 'Other', 100000, 'credit'));
    const dec7 = new Date('2026-12-07T10:00:00');
    const sinceNov = [at('2026-11-15T10:00:00', 'Old spend', 'Food', 7000), at('2026-12-03T10:00:00', 'Groceries', 'Food', 5000)];
    expect(safeToSpend([...lateSalary, ...sinceNov], [], null, 'INR', null, dec7, same)).toStrictEqual({ left: 95000, perDay: 4130.43, days: 23, until: '2026-12-30', payday: true, currency: 'INR' });
  });

  it('runs to month end without a payday', () => {
    const noPayday = safeToSpend(decSpend, monthBills, null, 'INR', null, dec10, same);
    expect([noPayday.until, noPayday.days, noPayday.payday, noPayday.left, noPayday.perDay]).toStrictEqual(['2026-12-31', 22, false, -50000, 0]);
  });
});

describe('merchant summary', () => {
  const dec10 = new Date('2026-12-10T12:00:00');

  it('totals a merchant and its last 6 months', () => {
    const shop = [
      at('2026-12-05T10:00:00', 'Swiggy', 'Food', 300),
      { ...at('2026-12-06T10:00:00', 'Swiggy', 'Food', 100), type: 'refund' as const },
      at('2026-11-05T10:00:00', 'swiggy ', 'Food', 200),
      at('2026-01-05T10:00:00', 'Swiggy', 'Food', 1000), // older than 6 months: in the totals, not the chart
      at('2026-12-05T11:00:00', 'Zomato', 'Food', 999),
    ];
    const swiggy = merchantSummary(shop, merchantKey('Swiggy'), 'INR', null, dec10);
    expect([swiggy.entries.length, swiggy.spent, swiggy.average, swiggy.income]).toStrictEqual([4, 1400, 350, 0]);
    expect(swiggy.months.map(m => [m.month, m.spent])).toStrictEqual([['2026-07', 0], ['2026-08', 0], ['2026-09', 0], ['2026-10', 0], ['2026-11', 200], ['2026-12', 200]]);
  });
});

describe('money lent and borrowed', () => {
  const lent = { ...at('2026-12-01T10:00:00', 'Dinner', 'Food', 1000), person: 'Ravi', personAmount: 400 };
  const back = { ...at('2026-12-05T10:00:00', 'Ravi UPI', 'Other', 1000, 'credit'), person: 'ravi ', personAmount: 400 };

  it("leaves out the other person's part", () => {
    expect(spendFactor(lent)).toBe(0.6); // Ravi owes 400 of 1000
    expect(spendFactor({ ...lent, personAmount: undefined })).toBe(0); // absent = full amount
    const lentSplit = { ...lent, splits: [{ tag: 'Food', amount: 500 }, { tag: 'Investment', amount: 500 }] };
    expect(spendParts(lentSplit)).toStrictEqual([['Food', 0.3]]); // the lent part comes off first, then the shares
    expect(investedShare(lentSplit)).toBe(0.3);
    expect([incomeShare(back), spendFactor(back)]).toStrictEqual([0.6, 0]); // 400 is repayment, 600 income
    expect(personShare({ ...lent, type: 'refund' })).toBe(0); // refunds and transfers ignore the person
    expect(personShare({ ...lent, personAmount: 5000 })).toBe(1); // clamped to the amount
  });

  it('nets what each person owes', () => {
    const owes = { ...at('2026-12-06T10:00:00', 'Cab', 'Travel', 300), person: 'Asha' };
    const borrowed = { ...at('2026-12-07T10:00:00', 'From Asha', 'Other', 500, 'credit'), person: 'Asha' };
    expect(personBalances([lent, back, owes, borrowed], 'INR', null)).toStrictEqual([{ person: 'Asha', balance: -200 }]); // Ravi settled
  });
});
