// Assertions for the pure helpers. Run: node --experimental-strip-types scripts/selfcheck.ts
import assert from 'node:assert/strict';
import { parseQuickEntry, suggestTagFromHistory, getFavorites } from '../src/utils/quickAdd.ts';
import { getDueMonths, dueDay, MAX_CATCH_UP_MONTHS } from '../src/utils/recurring.ts';
import { pushIdTime, findPossibleDuplicate, merchantKey, applyMerchantAliases, learnMerchantAliases } from '../src/utils/transactions.ts';
import type { ParsedTransaction } from '../src/types/gmail.ts';
import { findTripIdForDate } from '../src/utils/trips.ts';
import { convertToCsv, parseCsv } from '../src/services/csv/index.ts';
import type { Expense } from '../src/types/index.ts';
import { spendSign, spendFactor, investedShare, tagShares, tagShare, buildSplits, accountBalance, accountLedger, cardCycle, billsForMonth, inOpening, manualOpeningTime, nextPayday, safeToSpend, merchantSummary, personShare, incomeShare, spendParts, personBalances } from '../src/utils/money.ts';
import { parseSearch, matchesSearch } from '../src/utils/search.ts';
import { detectRecurring } from '../src/utils/subscriptions.ts';
import { parseStatementCsv, parseStatementDate, cleanNarration } from '../src/utils/statement.ts';
import { buildIcs, monthlyRule } from '../src/utils/calendar.ts';
import { guessColumns, parseHoldings, groupHoldings, holdingGain, weightedXirr, headerNames, sheetSources, withSources } from '../src/utils/netWorth.ts';
import { defaultStatsMonth, monthSummary, spendCalendar } from '../src/utils/summary.ts';
import { matchCategoryRule, applyCategoryRules, applyAccounts, applyTransferHints, ruleKeyFromDescription, ruleForTagFix, entriesToRetag, bulkEdit, matchesLast4 } from '../src/utils/transactions.ts';
import { detectBank, isCardAlert, suggestAccounts, entriesForLast4, pickAccount, applyAlertBalances } from '../src/utils/accounts.ts';
import { extractAccountLast4, parseTransactionEmail, extractBalance, isUpcomingDebit } from '../src/services/gmail/emailParser.ts';

// Quick entry
assert.deepEqual(parseQuickEntry('450 swiggy'), { amount: '450', description: 'swiggy' });
assert.deepEqual(parseQuickEntry('swiggy 450'), { amount: '450', description: 'swiggy' });
assert.deepEqual(parseQuickEntry('₹1,200 rent'), { amount: '1200', description: 'rent' });
assert.deepEqual(parseQuickEntry('Uber Rs. 320.50'), { amount: '320.50', description: 'Uber' });
assert.deepEqual(parseQuickEntry('  99  '), { amount: '99', description: '' });
assert.deepEqual(parseQuickEntry('milk'), { amount: '', description: 'milk' });
assert.deepEqual(parseQuickEntry('rspca 20'), { amount: '20', description: 'rspca' });
assert.deepEqual(parseQuickEntry('450 for Swiggy'), { amount: '450', description: 'Swiggy' }); // spoken via Siri
assert.deepEqual(parseQuickEntry('600 bike petrol'), { amount: '600', description: 'bike petrol' });

const at = (iso: string, description: string, tag: string, amount = 100, type?: 'credit'): Expense => ({
  id: iso + description, userId: 'u', amount, currency: 'INR', amountINR: amount, amountUSD: amount / 88,
  description, tag, timestamp: new Date(iso), dateStr: iso.slice(0, 10), timeStr: '10:00', syncStatus: 'synced', type,
});
const history = [
  at('2026-10-20T10:00:00', 'Swiggy dinner', 'Food', 450),
  at('2026-10-19T10:00:00', 'Milk', 'Baby', 60),
  at('2026-10-10T10:00:00', 'Milk', 'Food', 55),
  at('2026-10-05T10:00:00', 'Salary', 'Other', 90000, 'credit'),
  at('2026-10-04T10:00:00', 'Salary', 'Other', 90000, 'credit'),
];
assert.equal(suggestTagFromHistory('milk', history), 'Baby'); // newest exact match wins
assert.equal(suggestTagFromHistory('swiggy', history), 'Food'); // first-word match
assert.equal(suggestTagFromHistory('petrol', history), undefined);
const kpnHistory = [at('2026-10-15T10:00:00', 'Shopping in kpn fresh', 'Shopping'), at('2026-10-14T10:00:00', 'in mall', 'Me')];
assert.equal(suggestTagFromHistory('kpn', kpnHistory), 'Shopping'); // whole word inside an older description
assert.equal(suggestTagFromHistory('in', kpnHistory), 'Me'); // short word: first-word match only, no contains search
assert.equal(suggestTagFromHistory('kp', kpnHistory), undefined);
const favorites = getFavorites(history, new Date('2026-10-23T12:00:00'));
assert.deepEqual(favorites.map(f => [f.description, f.tag, f.amount]), [['Milk', 'Baby', 60]]); // income and one-offs excluded

// Recurring
const rule = { startMonth: '2026-08', dayOfMonth: 31, active: true };
assert.equal(dueDay('2026-02', 31), 28);
assert.equal(dueDay('2028-02', 31), 29);
assert.equal(dueDay('2026-04', 31), 30);
assert.deepEqual(getDueMonths(rule, new Date(2026, 9, 23)), ['2026-08', '2026-09']); // Oct 31 not reached yet
assert.deepEqual(getDueMonths(rule, new Date(2026, 9, 31)), ['2026-08', '2026-09', '2026-10']);
assert.deepEqual(getDueMonths({ ...rule, dayOfMonth: 1, lastGenerated: '2026-10' }, new Date(2026, 9, 23)), []);
assert.deepEqual(getDueMonths({ ...rule, dayOfMonth: 1, lastGenerated: '2026-11', startMonth: '2026-11' }, new Date(2026, 10, 1)), []);
assert.deepEqual(getDueMonths({ startMonth: '2026-12', dayOfMonth: 5, active: true }, new Date(2027, 0, 5)), ['2026-12', '2027-01']); // year rollover
assert.deepEqual(getDueMonths({ ...rule, active: false }, new Date(2026, 9, 31)), []);
const longGap = getDueMonths({ startMonth: '2020-01', dayOfMonth: 1, active: true }, new Date(2026, 9, 23));
assert.equal(longGap.length, MAX_CATCH_UP_MONTHS);
assert.equal(longGap.at(-1), '2026-10');

// SMS push id time: a known id generated at 1700000000000 ms
const encode = (ms: number) => {
  const chars = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
  let out = '';
  for (let i = 0; i < 8; i++) { out = chars[ms % 64] + out; ms = Math.floor(ms / 64); }
  return out;
};
assert.equal(pushIdTime(encode(1700000000000) + 'abcdefghijkl'), 1700000000000);

// Duplicates
const ts = new Date('2026-10-20T20:00:00').getTime();
assert.equal(findPossibleDuplicate(450.4, ts, history)?.description, 'Swiggy dinner');
assert.equal(findPossibleDuplicate(450, ts + 3 * 24 * 3600 * 1000, history), undefined);
assert.equal(findPossibleDuplicate(451, ts, history), undefined);

// Remembered payee names
assert.equal(merchantKey('Mr K. KAMALAKANNAN'), 'mr_k_kamalakannan');
assert.equal(merchantKey('..KHT MOTORS/MAHAD_'), 'kht_motors_mahad');
const sms = (merchantName: string | undefined, description: string, suggestedTag: string): ParsedTransaction => ({
  emailId: description, amount: 100, currency: 'INR', description, suggestedTag, transactionType: 'debit',
  timestamp: 0, merchantName, rawEmailSubject: '', source: 'sms',
});
const aliases = { shanthi: { description: 'Maid salary', tag: 'Bills' } };
assert.deepEqual(applyMerchantAliases([sms('Shanthi', 'Shanthi', 'Other')], aliases).map(t => [t.description, t.suggestedTag]), [['Maid salary', 'Bills']]);
assert.deepEqual(applyMerchantAliases([sms(undefined, 'swiggy', 'Food')], aliases)[0].description, 'swiggy'); // quick entries untouched
assert.deepEqual(learnMerchantAliases([sms('Kailas Sahu', 'Vegetables', 'Food')], {}), { kailas_sahu: { description: 'Vegetables', tag: 'Food' } }); // renamed
assert.deepEqual(learnMerchantAliases([sms('AMAZON', 'AMAZON', 'Shopping')], {}), {}); // not renamed, nothing to remember
assert.deepEqual(learnMerchantAliases([sms('Shanthi', 'Maid salary', 'Bills')], aliases), {}); // unchanged alias, no write
assert.deepEqual(learnMerchantAliases([sms('Shanthi', 'Maid salary', 'Wife')], aliases), { shanthi: { description: 'Maid salary', tag: 'Wife' } }); // tag changed

// Trips
const trips = { goa: { name: 'Goa', startDate: '2026-12-10', endDate: '2026-12-15', currency: 'INR' } };
assert.equal(findTripIdForDate(trips, '2026-12-15'), 'goa');
assert.equal(findTripIdForDate(trips, '2026-12-16'), '');

// CSV backup round trip: quotes, commas and line breaks survive; income and trip kept
const csvRows = [
  { ...at('2026-10-20T10:00:00Z', 'line one\nline two', 'Food'), id: '-Nab1' },
  { ...at('2026-10-21T10:00:00Z', 'say "hi", then pay', 'Kids, school'), id: '-Nab2' },
  { ...at('2026-10-22T10:00:00Z', 'Salary', 'Other', 90000, 'credit'), id: 'gmail-abc', tripId: 'goa' },
];
for (const csv of [convertToCsv(csvRows), convertToCsv(csvRows).replace(/\n(?!line two)/g, '\r\n')]) {
  const back = parseCsv(csv);
  assert.deepEqual(back.map(e => [e.id, e.description, e.tag, e.type, e.tripId, e.timestamp.getTime()]),
    csvRows.map(e => [e.id, e.description, e.tag, e.type, e.tripId, e.timestamp.getTime()]));
}
// Formula injection: text that starts with = + - @ tab or CR gets a leading ' in the file. The import removes it.
const hostile = [
  { ...at('2026-10-23T10:00:00Z', '=HYPERLINK("http://x","y")', '+Food', 12.5), id: '-Nab3', note: '@SUM(A1)', person: '-1+1' },
  { ...at('2026-10-24T10:00:00Z', "'=already quoted", "it's fine", 7), id: '-Nab4', note: '\tcmd' },
];
const hostileCsv = convertToCsv(hostile);
for (const line of hostileCsv.split('\n').slice(1)) {
  for (const cell of line.match(/"(?:[^"]|"")*"|[^,]+/g)!) assert.ok(!/^"?[=+\-@\t\r]/.test(cell), cell);
}
assert.ok(hostileCsv.includes(',12.5,')); // numbers stay numbers
const hostileBack = parseCsv(hostileCsv);
assert.deepEqual(hostileBack.map(e => [e.id, e.description, e.tag, e.note, e.person, e.amount]),
  [['-Nab3', '=HYPERLINK("http://x","y")', '+Food', '@SUM(A1)', '-1+1', 12.5], ['-Nab4', "'=already quoted", "it's fine", 'cmd', undefined, 7]]); // the import trims optional columns
// Backups made before the parser change still load
assert.equal(parseCsv('id,userId,amount,currency,amountINR,amountUSD,description,tag,timestamp,dateStr,timeStr,syncStatus\na,u,5,INR,5,0.06,"a ""b"", c",Food,2026-10-20T10:00:00.000Z,2026-10-20,10:00,synced')[0].description, 'a "b", c');

// What counts as spending
assert.equal(spendSign({}), 1);
assert.equal(spendSign({ type: 'refund' }), -1);
assert.equal(spendFactor({ tag: 'Food', amount: 100 }), 1);
assert.equal(spendFactor({ tag: 'Food', amount: 100, type: 'refund' }), -1);
assert.equal(spendFactor({ tag: 'Food', amount: 100, type: 'credit' }), 0);
assert.equal(spendFactor({ tag: 'Bills', amount: 100, type: 'transfer' }), 0);
assert.equal(spendFactor({ tag: 'Investment', amount: 100 }), 0);
assert.equal(spendFactor({ tag: 'Investment', amount: 100, type: 'refund' }), 0); // refunded investment was never spending
assert.equal(spendFactor({ tag: 'Food', amount: 1000, splits: [{ tag: 'Food', amount: 500 }, { tag: 'Investment', amount: 500 }] }), 0.5);
assert.equal(spendFactor({ tag: 'Investment', amount: 1000, splits: [{ tag: 'Investment', amount: 700 }, { tag: 'Food', amount: 300 }] }), 0.3);
assert.equal(investedShare({ tag: 'Investment', amount: 1000, splits: [{ tag: 'Investment', amount: 700 }, { tag: 'Food', amount: 300 }] }), 0.7);
assert.equal(investedShare({ tag: 'Investment', amount: 100, type: 'credit' }), 0);
assert.deepEqual(tagShares({ tag: 'Food', amount: 100 }), [['Food', 1]]);
const split = { tag: 'Food', amount: 1000, splits: [{ tag: 'Food', amount: 700 }, { tag: 'Baby', amount: 300 }] };
assert.deepEqual(tagShares(split), [['Food', 0.7], ['Baby', 0.3]]);
assert.equal(tagShare(split, 'Baby'), 0.3);
assert.equal(tagShare(split, 'Travel'), 0);
assert.deepEqual(buildSplits('Food', 1000, [{ tag: 'Baby', amount: '300' }]), [{ tag: 'Food', amount: 700 }, { tag: 'Baby', amount: 300 }]);
assert.equal(typeof buildSplits('Food', 1000, [{ tag: 'Baby', amount: '1000' }]), 'string'); // nothing left for Food: refuse, don't drop the split
assert.deepEqual(buildSplits('Food', 1000, [{ tag: 'Baby', amount: '' }]), undefined);
assert.equal(typeof buildSplits('Food', 100, [{ tag: 'Baby', amount: '150' }]), 'string');
assert.deepEqual(buildSplits('Food', 100, [{ tag: 'Baby', amount: '20' }, { tag: 'Baby', amount: '30' }]), [{ tag: 'Food', amount: 50 }, { tag: 'Baby', amount: 50 }]);

// Accounts and cards
const entry = (dateStr: string, amount: number, extra: Partial<Expense> = {}): Expense => ({
  ...at(`${dateStr}T10:00:00`, 'x', 'Food', amount), id: `${dateStr}-${amount}-${extra.type || ''}`, ...extra,
});
const bank = { name: 'HDFC', kind: 'bank' as const, currency: 'INR', openingBalance: 10000, openingDate: '2026-11-01' };
const card = { name: 'Amex', kind: 'card' as const, currency: 'INR', openingBalance: 0, openingDate: '2026-10-01', statementDay: 20, dueDay: 8 };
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
assert.equal(accountBalance('bank', bank, ledger, null), 10000 - 500 + 50000 - 1000);
assert.equal(accountBalance('card', card, ledger, null), -(2000 + 1000 - 200 + 700 - 1000));
assert.equal(accountBalance('bank', { ...bank, openingBalance: undefined }, ledger, null), null);
// Passbook: newest first, the last balance equals accountBalance, entries before openingDate left out
const bankLedger = accountLedger('bank', bank, ledger, null);
assert.deepEqual(bankLedger.map(r => [r.effect, r.balance]), [[-1000, 58500], [50000, 59500], [-500, 9500]]);
assert.deepEqual(accountLedger('card', card, ledger, null).map(r => r.balance), [-2500, -3500, -2800, -3000, -2000]);
assert.equal(accountLedger('card', card, ledger, null)[0].balance, accountBalance('card', card, ledger, null));
assert.deepEqual(accountLedger('bank', { ...bank, openingBalance: undefined }, ledger, null).map(r => r.balance), [null, null, null, null]); // untracked: all entries, no balance
const cycle = cardCycle('card', card, ledger, null, '2026-12-05')!;
assert.deepEqual(cycle, { statementDate: '2026-11-20', dueDate: '2026-12-08', due: 1800, cycleSpend: 700, overdue: false });
assert.equal(cardCycle('card', card, ledger, null, '2026-12-10')!.overdue, true);
// Amount owed set after the statement: the payment and spend before it are already in that amount
const card2 = { ...card, openingBalance: 3000, openingDate: '2026-11-25' };
const card2Ledger = [
  entry('2026-11-23', 400, { accountId: 'card2' }),
  entry('2026-11-24', 1000, { accountId: 'bank', toAccountId: 'card2', type: 'transfer' }),
  entry('2026-11-28', 200, { accountId: 'card2' }),
];
assert.deepEqual([cardCycle('card2', card2, card2Ledger, null, '2026-12-05')!.due, cardCycle('card2', card2, card2Ledger, null, '2026-12-05')!.cycleSpend], [3000, 200]);
const bills = billsForMonth(
  [{ id: 'r1', description: 'Rent', amount: 20000, currency: 'INR', tag: 'Bills', dayOfMonth: 31, startMonth: '2026-01', active: true, createdAt: 0 }],
  { card }, [...ledger, entry('2026-11-30', 20000, { id: 'rec-r1-2026-11' })], null, '2026-12-10'
);
assert.deepEqual(bills.map(b => [b.title, b.date, b.status, b.amount]), [['Amex bill', '2026-12-08', 'overdue', 1800], ['Rent', '2026-12-31', 'upcoming', 20000]]);
assert.equal(billsForMonth([], { card }, ledger, null, '2026-11-10')[0].status, 'paid'); // nothing owed on the Oct 20 statement

// Search
const now = new Date(2026, 11, 7); // Mon 7 Dec 2026
assert.deepEqual(parseSearch('swiggy last month', now), { words: ['swiggy'], numbers: [], from: '2026-11-01', to: '2026-11-30' });
assert.deepEqual(parseSearch('>500 uber', now), { words: ['uber'], numbers: [], minAmount: 500 });
assert.deepEqual(parseSearch('about 1,000', now), { words: [], numbers: [], minAmount: 900, maxAmount: 1100 });
assert.deepEqual(parseSearch('nov', now), { words: [], numbers: [], from: '2026-11-01', to: '2026-11-30' });
assert.deepEqual(parseSearch('december', now).from, '2026-12-01');
assert.deepEqual(parseSearch('mar', now).from, '2026-03-01');
assert.deepEqual(parseSearch('decathlon', now).words, ['decathlon']);
assert.deepEqual(parseSearch('this week', now), { words: [], numbers: [], from: '2026-12-07', to: '2026-12-07' });
assert.deepEqual(parseSearch('flat 302', now), { words: ['flat'], numbers: [302] });
const q = parseSearch('swiggy last month', now);
assert.equal(matchesSearch(q, { amount: 450, dateStr: '2026-11-20' }, 'swiggy dinner food'), true);
assert.equal(matchesSearch(q, { amount: 450, dateStr: '2026-12-01' }, 'swiggy dinner food'), false);
assert.equal(matchesSearch(parseSearch('302', now), { amount: 5000, dateStr: '2026-12-01' }, 'flat 302 maintenance'), true);
assert.equal(matchesSearch(parseSearch('450', now), { amount: 450.4, dateStr: '2026-12-01' }, 'swiggy'), true);

// Subscription detection
const monthly = (desc: string, months: string[], amount: number) => months.map(m => ({ ...at(`${m}-05T10:00:00`, desc, 'Bills', amount), id: desc + m }));
const subs = detectRecurring([
  ...monthly('Netflix', ['2026-09', '2026-10', '2026-11', '2026-12'], 649),
  ...monthly('Swiggy', ['2026-10', '2026-11'], 400), // only 2 months
  ...monthly('Electricity', ['2026-09', '2026-10', '2026-11'], 1200).map((e, i) => ({ ...e, amount: [800, 1200, 2000][i] })), // amount varies
  ...monthly('Gym', ['2026-08', '2026-09', '2026-11'], 1500), // gap in October
], [], new Date(2026, 11, 7));
assert.deepEqual(subs.map(s => [s.description, s.amount, s.dayOfMonth, s.months]), [['Netflix', 649, 5, 4]]);
assert.deepEqual(detectRecurring(monthly('Netflix', ['2026-10', '2026-11', '2026-12'], 649), [{ id: 'x', description: 'netflix', amount: 649, currency: 'INR', tag: 'Bills', dayOfMonth: 5, startMonth: '2026-01', active: true, createdAt: 0 }], new Date(2026, 11, 7)), []);
assert.deepEqual(detectRecurring(monthly('Netflix', ['2026-09', '2026-10', '2026-11'], 649), [], new Date(2026, 11, 7)).length, 1); // not paid yet this month

// Bank statement CSV
assert.equal(parseStatementDate('05/11/26'), '2026-11-05');
assert.equal(parseStatementDate('05-Nov-2026'), '2026-11-05');
assert.equal(parseStatementDate('5 Nov 2026'), '2026-11-05');
assert.equal(parseStatementDate('2026-11-05'), '2026-11-05');
assert.equal(parseStatementDate('Opening Balance'), null);
assert.equal(cleanNarration('UPI-SWIGGY LIMITED-SWIGGY@ICICI-ICIC0DC0099-123456789012-PAYMENT'), 'SWIGGY LIMITED');
const hdfc = [
  'HDFC BANK Ltd.,,,,,,',
  'Account No : 50100123456789,,,,,,',
  'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
  '01/11/26,UPI-SWIGGY LIMITED-SWIGGY@ICICI-ICIC0DC0099-1234-PAYMENT,0000123,01/11/26,450.00,,"9,550.00"',
  '01/11/26,UPI-SWIGGY LIMITED-SWIGGY@ICICI-ICIC0DC0099-1234-PAYMENT,0000123,01/11/26,450.00,,"9,100.00"',
  '03/11/26,SALARY NOV,0000124,03/11/26,,"1,00,000.00","1,09,100.00"',
  ',,,,,,',
  'STATEMENT SUMMARY,,,,,,',
].join('\n');
const stmt = parseStatementCsv(hdfc);
assert.deepEqual(stmt.map(r => [r.date, r.description, r.amount, r.type]), [
  ['2026-11-01', 'SWIGGY LIMITED', 450, 'debit'], ['2026-11-01', 'SWIGGY LIMITED', 450, 'debit'], ['2026-11-03', 'SALARY NOV', 100000, 'credit'],
]);
assert.notEqual(stmt[0].key, stmt[1].key); // two identical orders stay two entries
assert.equal(parseStatementCsv(hdfc)[1].key, stmt[1].key); // re-import gives the same ids
const kotak = 'Sl. No.,Transaction Date,Value Date,Description,Chq / Ref No.,Amount,Dr / Cr,Balance\n1,05-11-2026,05-11-2026,Amazon,ref,"1,299.00",DR,100\n2,06-11-2026,06-11-2026,Refund Amazon,ref,299.00,CR,399';
assert.deepEqual(parseStatementCsv(kotak).map(r => [r.date, r.amount, r.type]), [['2026-11-05', 1299, 'debit'], ['2026-11-06', 299, 'credit']]);
assert.throws(() => parseStatementCsv('a,b\n1,2'));

// Calendar
assert.equal(monthlyRule(5), 'RRULE:FREQ=MONTHLY;BYMONTHDAY=5');
assert.equal(monthlyRule(30), 'RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1');
const ics = buildIcs([{ uid: 'r1', title: 'Rent, flat', date: '2026-12-31', monthlyDay: 31 }], new Date(Date.UTC(2026, 11, 7, 10, 0, 0)));
assert.ok(ics.includes('SUMMARY:Rent\\, flat\r\n'));
assert.ok(ics.includes('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101'));
assert.ok(ics.includes('DTSTAMP:20261207T100000Z'));
// A line break or control character in a name cannot start a new ICS property
const icsHostile = buildIcs([{ uid: 'r2', title: 'Gym\r\nATTENDEE:x\rY\nZ\u0000', date: '2026-12-01' }]);
assert.ok(icsHostile.includes('SUMMARY:Gym\\nATTENDEE:x\\nY\\nZ\r\n'));
assert.ok(!icsHostile.split('\r\n').some(line => line.startsWith('ATTENDEE')));

// Net worth sheet
const sheet = [
  ['INDmoney export', '', ''],
  ['Instrument Name', 'Asset Class', 'Current Value'],
  ['Parag Parikh Flexi Cap', 'Mutual Funds', 250000.5],
  ['HDFC Bank', 'Stocks', '₹1,20,000'],
  ['Loan', 'Liabilities', '(50,000)'],
  ['Total', '', 320000.5],
  ['', '', ''],
];
const cols = guessColumns(sheet[1] as string[]);
assert.deepEqual(cols, { nameColumn: 'Instrument Name', valueColumn: 'Current Value', groupColumn: 'Asset Class', investedColumn: undefined, gainColumn: undefined, memberColumn: undefined, xirrColumn: undefined, noteColumn: undefined });
const holdings = parseHoldings(sheet, { sheet: 'Holdings', ...cols });
assert.deepEqual(holdings.map(h => [h.name, h.group, h.value]), [['Parag Parikh Flexi Cap', 'Mutual Funds', 250000.5], ['HDFC Bank', 'Stocks', 120000], ['Loan', 'Liabilities', -50000]]);
assert.deepEqual(groupHoldings(holdings)[0], ['Mutual Funds', 250000.5]);
// INDmoney "indmoney" tab layout
const ind = [
  ['investment', 'asset_type', 'invested_manual', 'invested_amount', 'market_value', 'total_pnl', 'pnl_per', 'xirr', 'total_units', 'unit_price', 'broker', 'investment_date', 'member', 'member_id', 'asset_class', 'isin', 'symbol'],
  ['Nippon India Small Cap Fund - Direct Plan - Growth Plan', 'Mutual Fund', '', '273,042.43', '422,059.64', 149017.21, 54.58, 20.21, 2051.569, 205.73, '', '2018-12-05', 'Member', 1, 'Indian Equity', 'INF204K01K15', 3598],
];
const indCols = guessColumns(ind[0] as string[]);
assert.deepEqual(indCols, { nameColumn: 'investment', valueColumn: 'market_value', groupColumn: 'asset_type', investedColumn: 'invested_amount', gainColumn: 'total_pnl', memberColumn: 'member', xirrColumn: 'xirr', noteColumn: undefined });
const indHoldings = parseHoldings([...ind, ['Car', 'Vehicles', '', '', 500000, '', '', '', '', '', '', '', 'Spouse', 2, '', '', '']], { sheet: 'indmoney', ...indCols });
assert.deepEqual(indHoldings.map(h => [h.group, h.value, h.invested, h.member]), [['Mutual Fund', 422059.64, 273042.43, 'Member'], ['Vehicles', 500000, undefined, 'Spouse']]);
// The vehicle has no invested amount, so only the fund counts toward the gain
assert.deepEqual(holdingGain(indHoldings), { invested: 273042.43, gain: 422059.64 - 273042.43 });
assert.equal(holdingGain([{ name: 'Car', value: 1 }]), null);
assert.deepEqual(indHoldings.map(h => h.xirr), [20.21, undefined]);
// XIRR weighted by value: (10 × 100 + 20 × 300) / 400 = 17.5. No XIRR or no value: left out.
assert.equal(weightedXirr([{ name: 'A', value: 100, xirr: 10 }, { name: 'B', value: 300, xirr: 20 }, { name: 'C', value: 500 }, { name: 'D', value: 0, xirr: 99 }]), 17.5);
assert.equal(weightedXirr([{ name: 'C', value: 500 }]), null);
// Money lent tab: only the Total row, no name column. Invested = total, gain = interest, value = both.
const lentSheet = [
  ['sno', 'total', '-', '-', '-', '-', '-', 'interest_total', 'interest_per_day'],
  ['Total', '5,00,000', '-', '-', '', '', '', 42000, 123.456],
  [1, 200000, 'A', '-', '', '', '', 20000, 60],
];
assert.deepEqual(headerNames(lentSheet), ['sno', 'total', '-', 'interest_total', 'interest_per_day']); // repeats dropped
const lentSource = { sheet: 'Interest amounts', investedColumn: 'total', gainColumn: 'interest_total', noteColumn: 'interest_per_day', rows: 1 };
assert.deepEqual(parseHoldings(lentSheet, lentSource), [{ name: 'Interest amounts', value: 542000, group: 'Interest amounts', invested: 500000, note: 'interest_per_day: 123.46' }]);
assert.equal(parseHoldings(lentSheet, { ...lentSource, rows: undefined }).length, 2); // blank rows = all
assert.equal(parseHoldings(lentSheet, { ...lentSource, nameColumn: 'sno', rows: undefined }).length, 1); // a name column drops the Total row
assert.deepEqual(parseHoldings(lentSheet, { sheet: 'x', valueColumn: 'total', gainColumn: 'interest_total', rows: 1 })[0].invested, 458000); // invested = value − gain
assert.deepEqual(parseHoldings(lentSheet, { sheet: 'x', investedColumn: 'total' }), []); // no value and no gain: no rows
// Settings from the single-tab version become one source; saving drops the old fields
const legacy = { sheet: 'indmoney', nameColumn: 'investment', valueColumn: 'market_value', currency: 'INR' };
assert.deepEqual(sheetSources(legacy), [{ sheet: 'indmoney', nameColumn: 'investment', valueColumn: 'market_value' }]);
assert.deepEqual(withSources(legacy, sheetSources(legacy)), { currency: 'INR', sources: [{ sheet: 'indmoney', nameColumn: 'investment', valueColumn: 'market_value' }] });
assert.deepEqual(sheetSources(null), []);

// Rules and account matching on import
const rules = [{ match: 'zerodha', tag: 'Investment' }, { match: 'cred', tag: 'Bills', type: 'transfer' as const, description: 'Card bill' }];
assert.equal(matchCategoryRule('ZERODHA BROKING', rules)?.tag, 'Investment');
assert.deepEqual(applyCategoryRules([sms('CRED CLUB', 'CRED CLUB', 'Other')], rules).map(t => [t.description, t.suggestedTag, t.transactionType]), [['Card bill', 'Bills', 'transfer']]);
assert.equal(extractAccountLast4('Rs.450 debited from A/c XX1234 on 01-11-26'), '1234');
assert.equal(extractAccountLast4('Spent INR 1062.1 on your card ending 5678 at KHT'), '5678');
assert.equal(extractAccountLast4('Your a/c no. ****9012 is credited'), '9012');
assert.equal(applyAccounts([{ ...sms('X', 'X', 'Other'), accountLast4: '1234' }], { hdfc: { ...bank, last4: '1234' } })[0].accountId, 'hdfc');
assert.equal(parseTransactionEmail({ id: '1', subject: 'Refund', body: 'Rs.299 refund credited to your A/c XX1234 by Amazon', date: 0 })?.transactionType ?? 'unparsed', 'refund');
assert.notEqual(parseTransactionEmail({ id: '2', subject: 'Alert', body: 'Rs.450 debited from A/c XX1234 to SWIGGY. Refund policy applies.', date: 0 })?.transactionType, 'refund');
const cardAccounts = { hdfc: { ...bank, last4: '1234' }, amex: { name: 'Amex', kind: 'card' as const, currency: 'INR', last4: '9999' } };
const cardPay = { ...sms('CRED', 'CRED', 'Bills'), rawEmailSubject: 'Rs 5000 debited from A/c XX1234 to CRED' };
assert.deepEqual(applyTransferHints([cardPay], cardAccounts).map(t => [t.transactionType, t.toAccountId]), [['transfer', 'amex']]);
const cardPurchase = { ...sms('Amazon', 'Amazon', 'Shopping'), rawEmailSubject: 'Spent INR 500 on your credit card ending 9999 at Amazon', accountId: 'amex' };
assert.equal(applyTransferHints([cardPurchase], cardAccounts)[0].transactionType, 'debit');
assert.equal(applyTransferHints([cardPay], { hdfc: cardAccounts.hdfc })[0].transactionType, 'debit'); // no cards tracked

// Accounts from alerts
assert.equal(detectBank('Rs.450 debited from HDFC Bank A/c XX1234'), 'HDFC Bank');
assert.equal(detectBank('Alert', 'ICICI Bank <alerts@icicibank.com>'), 'ICICI Bank'); // sender first
assert.equal(detectBank('Axis Bank: INR 450 debited to swiggy@okhdfcbank'), 'Axis Bank'); // UPI ids do not count
assert.equal(detectBank('State Bank of India: Rs 450 debited'), 'SBI');
assert.equal(detectBank('Your SBI Card ending 1234 was used'), 'SBI Card');
assert.equal(detectBank('Rs 450 debited from A/c XX1234'), undefined);
assert.equal(isCardAlert('Spent INR 500 on your credit card ending 9999'), true);
assert.equal(isCardAlert('Rs 500 spent on Debit Card XX1234'), false);
assert.equal(isCardAlert('Rs 500 debited from A/c XX1234'), false);
const billPaid = 'Rs.15000.00 debited from a/c **1234 on 05-12-26 towards HDFC Bank Credit Card payment. -HDFC Bank';
assert.equal(isCardAlert(billPaid), false); // a bank account paying the card bill
assert.equal(isCardAlert('Payment of Rs 5000 received towards your credit card account XX9999'), true);
// One card-like alert does not turn a bank account into a card: most alerts decide
assert.equal(suggestAccounts([{ last4: '1234', card: true }, { last4: '1234' }, { last4: '1234' }], {})[0].kind, 'bank');
assert.equal(suggestAccounts([{ last4: '1234', card: true }, { last4: '1234', card: true }, { last4: '1234' }], {})[0].kind, 'card');
const hints = [{ last4: '1234', bank: 'HDFC Bank' }, { last4: '1234' }, { last4: '9999', card: true }, { last4: '5555', bank: 'SBI' }, { last4: '12a4' }];
assert.deepEqual(suggestAccounts(hints, { sbi: { ...bank, last4: '5555' } }), [
  { last4: '1234', name: 'HDFC Bank ••1234', kind: 'bank', count: 2 },
  { last4: '9999', name: 'Card ••9999', kind: 'card', count: 1 },
]); // 5555 already has an account; bad digits skipped
const hinted = [entry('2026-11-02', 10, { accountHint: { last4: '1234' } }), entry('2026-11-03', 20, { accountHint: { last4: '1234' }, accountId: 'bank' }), entry('2026-11-04', 30)];
assert.deepEqual(entriesForLast4(hinted, '1234').map(e => e.amount), [10]);
const hintCsv = parseCsv(convertToCsv([hinted[0]]))[0];
assert.deepEqual(hintCsv.accountHint, { last4: '1234' });

// Account a new entry starts with
const accs = { hdfc: bank, amex: { ...card }, old: { ...bank, closed: true } };
const used = [
  { ...at('2026-11-05T10:00:00', 'Swiggy', 'Food'), accountId: 'amex' },
  { ...at('2026-11-04T10:00:00', 'Zomato', 'Food'), accountId: 'hdfc' },
  { ...at('2026-11-03T10:00:00', 'Rent', 'Bills'), accountId: 'old' },
];
assert.equal(pickAccount('swiggy ', 'Other', used, accs, 'hdfc'), 'amex'); // same description
assert.equal(pickAccount('Dominos', 'Food', used, accs, 'hdfc'), 'amex'); // latest for the tag
assert.equal(pickAccount('Rent', 'Bills', used, accs, 'hdfc'), 'hdfc'); // closed account skipped, default
assert.equal(pickAccount('', 'Food', used, accs, 'hdfc'), 'hdfc'); // blank form: default, not the tag
assert.equal(pickAccount('', 'Food', used, accs, 'old'), ''); // closed default

// Rule from a tag fix
assert.equal(ruleKeyFromDescription('UPI-SWIGGY-12345'), 'swiggy');
assert.equal(ruleKeyFromDescription('KPN Fresh'), 'kpn fresh');
assert.equal(ruleKeyFromDescription('Payment to Uber India'), 'uber');
assert.equal(ruleKeyFromDescription('12345'), '');
assert.deepEqual(ruleForTagFix('Swiggy dinner', 'Baby', [{ match: 'swiggy', tag: 'Food' }, { match: 'uber', tag: 'Travel' }])?.rules, [{ match: 'swiggy', tag: 'Baby' }, { match: 'uber', tag: 'Travel' }]);
assert.equal(ruleForTagFix('Swiggy dinner', 'Food', [{ match: 'swiggy', tag: 'Food' }]), undefined); // rule already gives this tag
const retag = [at('2026-11-01T10:00:00', 'Milk', 'Food'), at('2026-11-02T10:00:00', 'milk ', 'Food'), at('2026-11-03T10:00:00', 'Milk', 'Baby'), { ...at('2026-11-04T10:00:00', 'Milk', 'Food'), splits: [{ tag: 'Food', amount: 50 }, { tag: 'Me', amount: 50 }] }];
assert.equal(entriesToRetag(retag, { id: retag[2].id, description: 'Milk', tag: 'Baby' }).length, 2); // not itself, not split entries

// Balance from alerts ("Avl Bal")
assert.equal(extractBalance('Avl Bal: INR 12,345.67'), 12345.67);
assert.equal(extractBalance('Avl bal Rs.5,000'), 5000);
assert.equal(extractBalance('Available balance is Rs 1,234.50.'), 1234.5);
assert.equal(extractBalance('A/c bal: Rs 1,23,456.78'), 123456.78); // Indian grouping
assert.equal(extractBalance('Bal:Rs.500'), 500);
assert.equal(extractBalance('Avl Bal: -123'), -123);
assert.equal(extractBalance('Avl. Bal INR -1,234.00'), -1234);
assert.equal(extractBalance('Avbl Bal: Rs.-50'), -50);
assert.equal(extractBalance('Avl Bal-Rs.1,234.56'), 1234.56); // dash before the currency: separator
assert.equal(extractBalance('Avl Bal - Rs.1,234.56'), 1234.56);
assert.equal(extractBalance('Avl Bal:-INR 50'), 50);
assert.equal(extractBalance('Clr Bal -123'), -123);
assert.equal(extractBalance('Avl Lmt: INR 50,000'), undefined); // card limit
assert.equal(extractBalance('Maintain a minimum balance of Rs 10000'), undefined);
assert.equal(extractBalance('Rs 500 paid at Balaji Stores'), undefined);
const balanceSms = parseTransactionEmail({ id: 'b', subject: 'Alert', body: 'Rs.450 debited from A/c XX1234 to SWIGGY on 01-12-26. Avl Bal: INR 9,550.00', date: 0 });
assert.deepEqual([balanceSms?.amount, balanceSms?.balanceAfter], [450, 9550]);

// Opening balance with a time of day: later entries on the same day still count
const timed = { ...bank, openingBalance: 1000, openingDate: '2026-12-01', openingTime: '10:00' };
const sameDay = [
  { ...entry('2026-12-01', 100, { accountId: 'bank' }), timeStr: '09:00' }, // in the opening balance
  { ...entry('2026-12-01', 30, { accountId: 'bank' }), timeStr: '11:00' },
  entry('2026-12-02', 50, { accountId: 'bank' }),
];
assert.equal(inOpening({ dateStr: '2026-12-01', timeStr: '10:00' }, timed), true);
assert.equal(inOpening({ dateStr: '2026-12-01', timeStr: '23:00' }, { openingDate: '2026-12-01' }), true); // no time: whole day
assert.equal(accountBalance('bank', timed, sameDay, null), 1000 - 30 - 50);
assert.deepEqual(accountLedger('bank', timed, sameDay, null).map(r => r.balance), [920, 970]);
const alertAccounts = { bank: timed, card, wallet: { name: 'Paytm', kind: 'wallet' as const, currency: 'INR' } };
const alertAt = (accountId: string, balance: number, dateStr: string, timeStr: string, currency = 'INR') => ({ accountId, balance, currency, dateStr, timeStr });
assert.equal(applyAlertBalances(alertAccounts, [alertAt('bank', 5, '2026-12-01', '09:59')]), null); // older alert
assert.equal(applyAlertBalances(alertAccounts, [alertAt('card', 5, '2026-12-05', '09:00')]), null); // card: limit, not balance
assert.equal(applyAlertBalances(alertAccounts, [alertAt('bank', 5, '2026-12-05', '09:00', 'USD')]), null); // other currency
assert.equal(applyAlertBalances(alertAccounts, [alertAt('nope', 5, '2026-12-05', '09:00')]), null);
const newest = applyAlertBalances(alertAccounts, [alertAt('bank', 700, '2026-12-01', '12:00'), alertAt('bank', 650, '2026-12-01', '18:00'), alertAt('bank', 900, '2026-12-01', '11:00'), alertAt('wallet', 40, '2026-11-30', '08:00')])!;
assert.deepEqual([newest.bank.openingBalance, newest.bank.openingDate, newest.bank.openingTime], [650, '2026-12-01', '18:00']); // newest wins, in any order
assert.equal(newest.wallet.openingBalance, 40); // untracked account starts tracking
// Balance typed by hand: dated today = as of now; an older date = end of that day
const now1530 = new Date('2026-12-07T15:30:00');
const typed = { ...bank, openingBalance: 500, openingDate: '2026-12-07' };
assert.equal(manualOpeningTime(undefined, typed, now1530), '15:30');
assert.equal(manualOpeningTime(undefined, { ...typed, openingDate: '2026-12-06' }, now1530), undefined);
assert.equal(manualOpeningTime({ ...typed, openingTime: '09:00' }, { ...typed, name: 'Renamed' }, now1530), '09:00'); // same balance and date
assert.equal(manualOpeningTime({ ...typed, openingTime: '09:00' }, { ...typed, openingBalance: 600 }, now1530), '15:30');
assert.equal(manualOpeningTime({ ...typed, openingDate: '2026-12-01', openingTime: '09:00' }, { ...typed, openingDate: '2026-12-02' }, now1530), undefined);
assert.equal(accountBalance('bank', { ...typed, openingTime: '15:30' }, [{ ...entry('2026-12-07', 40, { accountId: 'bank' }), timeStr: '16:00' }], null), 460);
assert.equal(accountBalance('bank', newest.bank, [...sameDay, { ...entry('2026-12-01', 20, { accountId: 'bank' }), timeStr: '19:00' }], null), 650 - 20 - 50);

// Payday and safe to spend
const dec10 = new Date('2026-12-10T12:00:00');
const salary = ['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01'].map(d => at(`${d}T09:00:00`, 'ACME payroll', 'Other', 100000, 'credit'));
const decSpend = [at('2026-12-03T10:00:00', 'Groceries', 'Food', 20000), at('2026-12-04T10:00:00', 'SIP', 'Investment', 10000)];
assert.equal(nextPayday(salary, dec10), '2027-01-01'); // paid this month already
assert.equal(nextPayday(['2026-09-25', '2026-10-25', '2026-11-25'].map(d => at(`${d}T09:00:00`, 'ACME', 'Other', 50000, 'credit')), dec10), '2026-12-25');
assert.equal(nextPayday(salary.slice(2), dec10), null); // 2 months: not regular yet
const monthBills = [
  { key: 'rec-r1', title: 'Rent', amount: 20000, currency: 'INR', date: '2026-12-31', status: 'upcoming' as const },
  { key: 'rec-r2', title: 'Gym', amount: 999, currency: 'INR', date: '2026-12-02', status: 'paid' as const },
  { key: 'card-amex', title: 'Amex bill', amount: 5000, currency: 'INR', date: '2026-12-08', status: 'overdue' as const },
];
const same = (amount: number) => amount;
assert.deepEqual(safeToSpend([...salary, ...decSpend], monthBills, null, 'INR', null, dec10, same),
  { left: 50000, perDay: 2272.73, days: 22, until: '2027-01-01', payday: true, currency: 'INR' }); // 100000 - 20000 - 10000 invested - 20000 rent
assert.equal(safeToSpend([...salary, ...decSpend], monthBills, { currency: 'INR', total: 40000 }, 'INR', null, dec10, same).left, 0); // 40000 - 20000 - 20000
const noPayday = safeToSpend(decSpend, monthBills, null, 'INR', null, dec10, same);
// Salary late in the month: count from the last payday, not from the 1st
const lateSalary = ['2026-09-30', '2026-10-30', '2026-11-30'].map(d => at(`${d}T09:00:00`, 'ACME payroll', 'Other', 100000, 'credit'));
const dec7 = new Date('2026-12-07T10:00:00');
const sinceNov = [at('2026-11-15T10:00:00', 'Old spend', 'Food', 7000), at('2026-12-03T10:00:00', 'Groceries', 'Food', 5000)];
assert.deepEqual(safeToSpend([...lateSalary, ...sinceNov], [], null, 'INR', null, dec7, same),
  { left: 95000, perDay: 4130.43, days: 23, until: '2026-12-30', payday: true, currency: 'INR' });
assert.deepEqual([noPayday.until, noPayday.days, noPayday.payday, noPayday.left, noPayday.perDay], ['2026-12-31', 22, false, -50000, 0]);

// Merchant summary
const shop = [
  at('2026-12-05T10:00:00', 'Swiggy', 'Food', 300),
  { ...at('2026-12-06T10:00:00', 'Swiggy', 'Food', 100), type: 'refund' as const },
  at('2026-11-05T10:00:00', 'swiggy ', 'Food', 200),
  at('2026-01-05T10:00:00', 'Swiggy', 'Food', 1000), // older than 6 months: in the totals, not the chart
  at('2026-12-05T11:00:00', 'Zomato', 'Food', 999),
];
const swiggy = merchantSummary(shop, merchantKey('Swiggy'), 'INR', null, dec10);
assert.deepEqual([swiggy.entries.length, swiggy.spent, swiggy.average, swiggy.income], [4, 1400, 350, 0]);
assert.deepEqual(swiggy.months.map(m => [m.month, m.spent]), [['2026-07', 0], ['2026-08', 0], ['2026-09', 0], ['2026-10', 0], ['2026-11', 200], ['2026-12', 200]]);

// Bulk edit
const bulk = [
  at('2026-12-01T10:00:00', 'A', 'Food'),
  { ...at('2026-12-02T10:00:00', 'B', 'Food'), splits: [{ tag: 'Food', amount: 50 }, { tag: 'Me', amount: 50 }] },
  { ...at('2026-12-03T10:00:00', 'C', 'Bills'), type: 'transfer' as const, accountId: 'bank', toAccountId: 'card' },
];
assert.deepEqual([bulkEdit(bulk, { tag: 'Bills' }).changed.map(e => e.description), bulkEdit(bulk, { tag: 'Bills' }).skipped], [['A'], 1]); // split skipped, C already Bills
const toCard = bulkEdit(bulk, { accountId: 'card' });
assert.deepEqual([toCard.changed.map(e => e.accountId), toCard.skipped], [['card', 'card'], 1]); // transfer into the same account skipped
assert.equal(bulkEdit(bulk, { accountId: '' }).changed[0].description, 'C'); // only C had an account
const toTransfer = bulkEdit(bulk, { type: 'transfer' }).changed;
assert.deepEqual(toTransfer.map(e => [e.description, e.type, e.splits]), [['A', 'transfer', undefined], ['B', 'transfer', undefined]]);
const toDebit = bulkEdit(bulk, { type: 'debit' }).changed;
assert.deepEqual(toDebit.map(e => [e.description, e.type, e.toAccountId]), [['C', undefined, undefined]]);

// Money lent and borrowed
const lent = { ...at('2026-12-01T10:00:00', 'Dinner', 'Food', 1000), person: 'Ravi', personAmount: 400 };
assert.equal(spendFactor(lent), 0.6); // Ravi owes 400 of 1000
assert.equal(spendFactor({ ...lent, personAmount: undefined }), 0); // absent = full amount
const lentSplit = { ...lent, splits: [{ tag: 'Food', amount: 500 }, { tag: 'Investment', amount: 500 }] };
assert.deepEqual(spendParts(lentSplit), [['Food', 0.3]]); // the lent part comes off first, then the shares
assert.equal(investedShare(lentSplit), 0.3);
const back = { ...at('2026-12-05T10:00:00', 'Ravi UPI', 'Other', 1000, 'credit'), person: 'ravi ', personAmount: 400 };
assert.deepEqual([incomeShare(back), spendFactor(back)], [0.6, 0]); // 400 is repayment, 600 income
assert.equal(personShare({ ...lent, type: 'refund' }), 0); // refunds and transfers ignore the person
assert.equal(personShare({ ...lent, personAmount: 5000 }), 1); // clamped to the amount
const owes = { ...at('2026-12-06T10:00:00', 'Cab', 'Travel', 300), person: 'Asha' };
const borrowed = { ...at('2026-12-07T10:00:00', 'From Asha', 'Other', 500, 'credit'), person: 'Asha' };
assert.deepEqual(personBalances([lent, back, owes, borrowed], 'INR', null), [{ person: 'Asha', balance: -200 }]); // Ravi settled
assert.deepEqual(parseCsv(convertToCsv([lent]))[0].person, 'Ravi');
assert.equal(parseCsv(convertToCsv([lent]))[0].personAmount, 400);

// Month summary
assert.deepEqual(defaultStatsMonth(new Date(2026, 0, 5)), { year: 2025, month: 11 }); // Jan 5 → last December
assert.deepEqual(defaultStatsMonth(new Date(2026, 0, 8)), { year: 2026, month: 0 });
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
const dec = monthSummary(monthRows, '2026-12', e => e.amount, { '2026-11': 10000, '2026-12': 12500 });
assert.deepEqual([dec.spent, dec.prevSpent, dec.change, dec.income, dec.invested, dec.saved, dec.netWorthChange], [1500, 3000, -50, 5000, 1000, 2500, 2500]);
assert.deepEqual(dec.merchants, [{ name: 'Dinner', spent: 600 }, { name: 'Swiggy ', spent: 500 }, { name: 'Uber', spent: 400 }]);
assert.deepEqual(dec.tagChange, { tag: 'Bills', spent: 0, prevSpent: 2000 });
assert.equal(monthSummary(monthRows, '2026-11', e => e.amount).change, null); // no October spending

// Spending calendar: December 2026 starts on a Tuesday
const cal = spendCalendar('2026-12', new Map([['2026-12-01', 10], ['2026-12-02', 20], ['2026-12-03', 30], ['2026-12-04', 40], ['2026-12-05', 50], ['2026-12-06', -5]]));
assert.equal(cal[0], null);
assert.equal(cal.length, 1 + 31);
assert.deepEqual(cal.slice(1, 8).map(c => c!.bucket), [1, 2, 3, 4, 5, 0, 0]); // a refund day counts as no spending
assert.deepEqual(spendCalendar('2026-12', new Map([['2026-12-09', 7]]))[9], { date: '2026-12-09', day: 9, amount: 7, bucket: 5 }); // a single spending day is the busiest day

// ReDoS: the parser reads only the start of a long hostile email, so this returns quickly
const hostileBody = 'Rs.450 debited from A/c XX1234 at ' + 'a '.repeat(200_000) + 'x';
assert.equal(parseTransactionEmail({ id: 'h', subject: 'debited '.repeat(100_000), body: hostileBody, date: 0 })?.amount, 450);

console.log('selfcheck ok');

// Real bank SMS formats sent by the iPhone Shortcut
const smsParse = (text: string) => parseTransactionEmail({ id: 's', subject: text, body: text, date: 0 });
assert.equal(smsParse('Update! INR 85,000.00 deposited in HDFC Bank A/c XX1234 on 01-DEC-26 for NEFT Cr-ACME CORP SALARY.')?.transactionType, 'credit');
assert.equal(smsParse('ICICI Bank Acct XX234 debited for Rs 1,200.00 on 07-Dec-26; UBER INDIA credited. UPI:634512345678.')?.accountLast4, '234');
assert.equal(smsParse('Your A/c XX1234 credited with 500 reward points. Redeem now!'), null);
assert.equal(smsParse('Dear SBI UPI User, ur A/cX1234 debited by Rs.99.00 on 07Dec26 transfer to NETFLIX Ref No 634512345678. -SBI')?.description, 'NETFLIX');
assert.equal(smsParse('Sent Rs.250.00 From HDFC Bank A/C *1234 To ZOMATO On 07/12/26 Ref 634512345678')?.amount, 250);
assert.ok(matchesLast4('1234', '234') && matchesLast4('1234', '1234') && !matchesLast4('1234', '235') && !matchesLast4(undefined, '234'));
// Pre-debit notices (SIP, insurance, NACH / Indian Clearing Corp) are flagged, not selected
assert.ok(isUpcomingDebit('Pre-debit Notification: Rs.5000.00 will be debited from your A/c XX1234 on 10-12-26 towards SIP'));
assert.ok(isUpcomingDebit('Indian Clearing Corporation: Rs 10,000 shall be debited from A/c XX1234 on 07-12-26 for mandate UMRN'));
assert.ok(isUpcomingDebit('Your premium of Rs.24,000 for policy 123456 is due on 15/12/2026.'));
assert.ok(!isUpcomingDebit('Rs.5000.00 debited from A/c XX1234 on 10-12-26 towards NACH INDIAN CLEARING CORP. Avl Bal Rs.40,000.00'));
assert.ok(!isUpcomingDebit('Thank you for the payment of Rs 24,000 towards policy 123456. Next premium due date 15/12/2027.'));
const preDebit = smsParse('Pre-debit Notification: Rs.5000.00 will be debited from your A/c XX1234 on 10-12-26 towards SIP');
assert.ok(preDebit?.upcoming && preDebit.selected === false);
// "ac xx222" (no slash): the account, not the payee; the payee follows "towards"
const acNotice = smsParse('Pre-debit: Rs.500 will be debited from ac xx222 on 10-12-2026 towards sip');
assert.deepEqual([acNotice?.description, acNotice?.accountLast4, acNotice?.upcoming], ['sip', '222', true]);
assert.equal(extractAccountLast4('AC repair 1500 paid'), undefined);
// SBI "has a debit by NACH" with a long masked account and the balance
const sbiNach = smsParse('Dear Customer, Your A/C XXXXX105560 has a debit by NACH of Rs 10,000.00 on 07/12/26. Avl Bal Rs 2,04,692.89. Download YONO - SBI');
assert.deepEqual([sbiNach?.amount, sbiNach?.description, sbiNach?.accountLast4, sbiNach?.balanceAfter, sbiNach?.transactionType], [10000, 'NACH', '5560', 204692.89, 'debit']);
assert.equal(smsParse('Dear Customer, Your A/C XXXXX105560 has a credit by NEFT of Rs 5,000.00 on 07/12/26. Avl Bal Rs 2,09,692.89 -SBI')?.transactionType, 'credit');
