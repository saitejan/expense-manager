import { describe, expect, it } from 'vitest';
import { pushIdTime, findPossibleDuplicate, merchantKey, applyMerchantAliases, learnMerchantAliases, matchCategoryRule, applyCategoryRules, applyAccounts, applyTransferHints, ruleKeyFromDescription, ruleForTagFix, entriesToRetag, bulkEdit, matchesLast4 } from '../src/utils/transactions.ts';
import { at, bank, sms } from './fixtures';

describe('SMS push ids', () => {
  it('reads the time from a push id', () => {
    const encode = (ms: number) => {
      const chars = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
      let out = '';
      for (let i = 0; i < 8; i++) { out = chars[ms % 64] + out; ms = Math.floor(ms / 64); }
      return out;
    };
    expect(pushIdTime(encode(1700000000000) + 'abcdefghijkl')).toBe(1700000000000);
  });
});

describe('duplicates', () => {
  const history = [
    at('2026-10-20T10:00:00', 'Swiggy dinner', 'Food', 450),
    at('2026-10-19T10:00:00', 'Milk', 'Baby', 60),
    at('2026-10-10T10:00:00', 'Milk', 'Food', 55),
    at('2026-10-05T10:00:00', 'Salary', 'Other', 90000, 'credit'),
    at('2026-10-04T10:00:00', 'Salary', 'Other', 90000, 'credit'),
  ];

  it('matches the same amount within 36 hours', () => {
    const ts = new Date('2026-10-20T20:00:00').getTime();
    expect(findPossibleDuplicate(450.4, ts, history)?.description).toBe('Swiggy dinner');
    expect(findPossibleDuplicate(450, ts + 3 * 24 * 3600 * 1000, history)).toBeUndefined();
    expect(findPossibleDuplicate(451, ts, history)).toBeUndefined();
  });
});

describe('remembered payees', () => {
  const aliases = { asha: { description: 'House help', tag: 'Bills' } };

  it('makes a stable key', () => {
    expect(merchantKey('Mr A. EXAMPLE')).toBe('mr_a_example');
    expect(merchantKey('..CITY MOTORS/PUNE_')).toBe('city_motors_pune');
  });

  it('fills in the name used last time', () => {
    expect(applyMerchantAliases([sms('Asha', 'Asha', 'Other')], aliases).map(t => [t.description, t.suggestedTag])).toStrictEqual([['House help', 'Bills']]);
    expect(applyMerchantAliases([sms(undefined, 'swiggy', 'Food')], aliases)[0].description).toStrictEqual('swiggy'); // quick entries untouched
  });

  it('learns renamed payees only', () => {
    expect(learnMerchantAliases([sms('Fresh Farm', 'Vegetables', 'Food')], {})).toStrictEqual({ fresh_farm: { description: 'Vegetables', tag: 'Food' } }); // renamed
    expect(learnMerchantAliases([sms('AMAZON', 'AMAZON', 'Shopping')], {})).toStrictEqual({}); // not renamed, nothing to remember
    expect(learnMerchantAliases([sms('Asha', 'House help', 'Bills')], aliases)).toStrictEqual({}); // unchanged alias, no write
    expect(learnMerchantAliases([sms('Asha', 'House help', 'Wife')], aliases)).toStrictEqual({ asha: { description: 'House help', tag: 'Wife' } }); // tag changed
  });
});

describe('category rules', () => {
  it('match without case and can change the type', () => {
    const rules = [{ match: 'zerodha', tag: 'Investment' }, { match: 'cred', tag: 'Bills', type: 'transfer' as const, description: 'Card bill' }];
    expect(matchCategoryRule('ZERODHA BROKING', rules)?.tag).toBe('Investment');
    expect(applyCategoryRules([sms('CRED CLUB', 'CRED CLUB', 'Other')], rules).map(t => [t.description, t.suggestedTag, t.transactionType])).toStrictEqual([['Card bill', 'Bills', 'transfer']]);
  });

  it('make a short key from a description', () => {
    expect(ruleKeyFromDescription('UPI-SWIGGY-12345')).toBe('swiggy');
    expect(ruleKeyFromDescription('KPN Fresh')).toBe('kpn fresh');
    expect(ruleKeyFromDescription('Payment to Uber India')).toBe('uber');
    expect(ruleKeyFromDescription('12345')).toBe('');
  });

  it('save a rule from a tag fix, unless one exists', () => {
    expect(ruleForTagFix('Swiggy dinner', 'Baby', [{ match: 'swiggy', tag: 'Food' }, { match: 'uber', tag: 'Travel' }])?.rules).toStrictEqual([{ match: 'swiggy', tag: 'Baby' }, { match: 'uber', tag: 'Travel' }]);
    expect(ruleForTagFix('Swiggy dinner', 'Food', [{ match: 'swiggy', tag: 'Food' }])).toBeUndefined(); // rule already gives this tag
  });

  it('offer other entries with the same description', () => {
    const retag = [at('2026-11-01T10:00:00', 'Milk', 'Food'), at('2026-11-02T10:00:00', 'milk ', 'Food'), at('2026-11-03T10:00:00', 'Milk', 'Baby'), { ...at('2026-11-04T10:00:00', 'Milk', 'Food'), splits: [{ tag: 'Food', amount: 50 }, { tag: 'Me', amount: 50 }] }];
    expect(entriesToRetag(retag, { id: retag[2].id, description: 'Milk', tag: 'Baby' })).toHaveLength(2); // not itself, not split entries
  });
});

describe('accounts on import', () => {
  it('match by last 4 digits', () => {
    expect(applyAccounts([{ ...sms('X', 'X', 'Other'), accountLast4: '1234' }], { hdfc: { ...bank, last4: '1234' } })[0].accountId).toBe('hdfc');
    expect(matchesLast4('1234', '234') && matchesLast4('1234', '1234') && !matchesLast4('1234', '235') && !matchesLast4(undefined, '234')).toBe(true);
  });

  it('turn a card bill payment into a transfer', () => {
    const cardAccounts = { hdfc: { ...bank, last4: '1234' }, amex: { name: 'Amex', kind: 'card' as const, currency: 'INR', last4: '9999' } };
    const cardPay = { ...sms('CRED', 'CRED', 'Bills'), rawEmailSubject: 'Rs 5000 debited from A/c XX1234 to CRED' };
    expect(applyTransferHints([cardPay], cardAccounts).map(t => [t.transactionType, t.toAccountId])).toStrictEqual([['transfer', 'amex']]);
    const cardPurchase = { ...sms('Amazon', 'Amazon', 'Shopping'), rawEmailSubject: 'Spent INR 500 on your credit card ending 9999 at Amazon', accountId: 'amex' };
    expect(applyTransferHints([cardPurchase], cardAccounts)[0].transactionType).toBe('debit');
    expect(applyTransferHints([cardPay], { hdfc: cardAccounts.hdfc })[0].transactionType).toBe('debit'); // no cards tracked
  });
});

describe('bulk edit', () => {
  const bulk = [
    at('2026-12-01T10:00:00', 'A', 'Food'),
    { ...at('2026-12-02T10:00:00', 'B', 'Food'), splits: [{ tag: 'Food', amount: 50 }, { tag: 'Me', amount: 50 }] },
    { ...at('2026-12-03T10:00:00', 'C', 'Bills'), type: 'transfer' as const, accountId: 'bank', toAccountId: 'card' },
  ];

  it('changes the tag, and skips split entries', () => {
    expect([bulkEdit(bulk, { tag: 'Bills' }).changed.map(e => e.description), bulkEdit(bulk, { tag: 'Bills' }).skipped]).toStrictEqual([['A'], 1]); // split skipped, C already Bills
  });

  it('changes the account, and skips a transfer into itself', () => {
    const toCard = bulkEdit(bulk, { accountId: 'card' });
    expect([toCard.changed.map(e => e.accountId), toCard.skipped]).toStrictEqual([['card', 'card'], 1]); // transfer into the same account skipped
    expect(bulkEdit(bulk, { accountId: '' }).changed[0].description).toBe('C'); // only C had an account
  });

  it('changes the type and drops fields that no longer apply', () => {
    const toTransfer = bulkEdit(bulk, { type: 'transfer' }).changed;
    expect(toTransfer.map(e => [e.description, e.type, e.splits])).toStrictEqual([['A', 'transfer', undefined], ['B', 'transfer', undefined]]);
    const toDebit = bulkEdit(bulk, { type: 'debit' }).changed;
    expect(toDebit.map(e => [e.description, e.type, e.toAccountId])).toStrictEqual([['C', undefined, undefined]]);
  });
});
