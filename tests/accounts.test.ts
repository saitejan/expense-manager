import { describe, expect, it } from 'vitest';
import { accountBalance } from '../src/utils/money.ts';
import { detectBank, isCardAlert, suggestAccounts, entriesForLast4, pickAccount, applyAlertBalances } from '../src/utils/accounts.ts';
import { at, entry, bank, card } from './fixtures';

describe('accounts from alerts', () => {
  it('finds the bank', () => {
    expect(detectBank('Rs.450 debited from HDFC Bank A/c XX1234')).toBe('HDFC Bank');
    expect(detectBank('Alert', 'ICICI Bank <alerts@icicibank.com>')).toBe('ICICI Bank'); // sender first
    expect(detectBank('Axis Bank: INR 450 debited to swiggy@okhdfcbank')).toBe('Axis Bank'); // UPI ids do not count
    expect(detectBank('State Bank of India: Rs 450 debited')).toBe('SBI');
    expect(detectBank('Your SBI Card ending 1234 was used')).toBe('SBI Card');
    expect(detectBank('Rs 450 debited from A/c XX1234')).toBeUndefined();
  });

  it('tells card alerts from bank alerts', () => {
    expect(isCardAlert('Spent INR 500 on your credit card ending 9999')).toBe(true);
    expect(isCardAlert('Rs 500 spent on Debit Card XX1234')).toBe(false);
    expect(isCardAlert('Rs 500 debited from A/c XX1234')).toBe(false);
    const billPaid = 'Rs.15000.00 debited from a/c **1234 on 05-12-26 towards HDFC Bank Credit Card payment. -HDFC Bank';
    expect(isCardAlert(billPaid)).toBe(false); // a bank account paying the card bill
    expect(isCardAlert('Payment of Rs 5000 received towards your credit card account XX9999')).toBe(true);
  });

  it('suggests accounts to add', () => {
    // One card-like alert does not turn a bank account into a card: most alerts decide
    expect(suggestAccounts([{ last4: '1234', card: true }, { last4: '1234' }, { last4: '1234' }], {})[0].kind).toBe('bank');
    expect(suggestAccounts([{ last4: '1234', card: true }, { last4: '1234', card: true }, { last4: '1234' }], {})[0].kind).toBe('card');
    const hints = [{ last4: '1234', bank: 'HDFC Bank' }, { last4: '1234' }, { last4: '9999', card: true }, { last4: '5555', bank: 'SBI' }, { last4: '12a4' }];
    expect(suggestAccounts(hints, { sbi: { ...bank, last4: '5555' } })).toStrictEqual([
      { last4: '1234', name: 'HDFC Bank ••1234', kind: 'bank', count: 2 },
      { last4: '9999', name: 'Card ••9999', kind: 'card', count: 1 },
    ]); // 5555 already has an account; bad digits skipped
  });

  it('finds the entries an account takes over', () => {
    const hinted = [entry('2026-11-02', 10, { accountHint: { last4: '1234' } }), entry('2026-11-03', 20, { accountHint: { last4: '1234' }, accountId: 'bank' }), entry('2026-11-04', 30)];
    expect(entriesForLast4(hinted, '1234').map(e => e.amount)).toStrictEqual([10]);
  });
});

describe('account for a new entry', () => {
  const accs = { hdfc: bank, amex: { ...card }, old: { ...bank, closed: true } };
  const used = [
    { ...at('2026-11-05T10:00:00', 'Swiggy', 'Food'), accountId: 'amex' },
    { ...at('2026-11-04T10:00:00', 'Zomato', 'Food'), accountId: 'hdfc' },
    { ...at('2026-11-03T10:00:00', 'Rent', 'Bills'), accountId: 'old' },
  ];

  it('uses the last one for the description, then the tag, then the default', () => {
    expect(pickAccount('swiggy ', 'Other', used, accs, 'hdfc')).toBe('amex'); // same description
    expect(pickAccount('Dominos', 'Food', used, accs, 'hdfc')).toBe('amex'); // latest for the tag
    expect(pickAccount('Rent', 'Bills', used, accs, 'hdfc')).toBe('hdfc'); // closed account skipped, default
    expect(pickAccount('', 'Food', used, accs, 'hdfc')).toBe('hdfc'); // blank form: default, not the tag
    expect(pickAccount('', 'Food', used, accs, 'old')).toBe(''); // closed default
  });
});

describe('balance from alerts', () => {
  const timed = { ...bank, openingBalance: 1000, openingDate: '2026-12-01', openingTime: '10:00' };
  const sameDay = [
    { ...entry('2026-12-01', 100, { accountId: 'bank' }), timeStr: '09:00' }, // in the opening balance
    { ...entry('2026-12-01', 30, { accountId: 'bank' }), timeStr: '11:00' },
    entry('2026-12-02', 50, { accountId: 'bank' }),
  ];
  const alertAccounts = { bank: timed, card, wallet: { name: 'Paytm', kind: 'wallet' as const, currency: 'INR' } };
  const alertAt = (accountId: string, balance: number, dateStr: string, timeStr: string, currency = 'INR') => ({ accountId, balance, currency, dateStr, timeStr });

  it('skips older alerts, cards and other currencies', () => {
    expect(applyAlertBalances(alertAccounts, [alertAt('bank', 5, '2026-12-01', '09:59')])).toBeNull(); // older alert
    expect(applyAlertBalances(alertAccounts, [alertAt('card', 5, '2026-12-05', '09:00')])).toBeNull(); // card: limit, not balance
    expect(applyAlertBalances(alertAccounts, [alertAt('bank', 5, '2026-12-05', '09:00', 'USD')])).toBeNull(); // other currency
    expect(applyAlertBalances(alertAccounts, [alertAt('nope', 5, '2026-12-05', '09:00')])).toBeNull();
  });

  it('takes the newest alert', () => {
    const newest = applyAlertBalances(alertAccounts, [alertAt('bank', 700, '2026-12-01', '12:00'), alertAt('bank', 650, '2026-12-01', '18:00'), alertAt('bank', 900, '2026-12-01', '11:00'), alertAt('wallet', 40, '2026-11-30', '08:00')])!;
    expect([newest.bank.openingBalance, newest.bank.openingDate, newest.bank.openingTime]).toStrictEqual([650, '2026-12-01', '18:00']); // newest wins, in any order
    expect(newest.wallet.openingBalance).toBe(40); // untracked account starts tracking
    expect(accountBalance('bank', newest.bank, [...sameDay, { ...entry('2026-12-01', 20, { accountId: 'bank' }), timeStr: '19:00' }], null)).toBe(650 - 20 - 50);
  });
});
