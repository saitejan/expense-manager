import { describe, expect, it } from 'vitest';
import { guessColumns, parseHoldings, groupHoldings, holdingGain, weightedXirr, headerNames, sheetSources, withSources } from '../src/utils/netWorth.ts';

describe('net worth sheet', () => {
  it('guesses the columns and reads the rows', () => {
    const sheet = [
      ['INDmoney export', '', ''],
      ['Instrument Name', 'Asset Class', 'Current Value'],
      ['Example Flexi Cap', 'Mutual Funds', 250000.5],
      ['HDFC Bank', 'Stocks', '₹1,20,000'],
      ['Loan', 'Liabilities', '(50,000)'],
      ['Total', '', 320000.5],
      ['', '', ''],
    ];
    const cols = guessColumns(sheet[1] as string[]);
    expect(cols).toStrictEqual({ nameColumn: 'Instrument Name', valueColumn: 'Current Value', groupColumn: 'Asset Class', investedColumn: undefined, gainColumn: undefined, memberColumn: undefined, xirrColumn: undefined, noteColumn: undefined });
    const holdings = parseHoldings(sheet, { sheet: 'Holdings', ...cols });
    expect(holdings.map(h => [h.name, h.group, h.value])).toStrictEqual([['Example Flexi Cap', 'Mutual Funds', 250000.5], ['HDFC Bank', 'Stocks', 120000], ['Loan', 'Liabilities', -50000]]);
    expect(groupHoldings(holdings)[0]).toStrictEqual(['Mutual Funds', 250000.5]);
  });

  it('reads an INDmoney export', () => {
    const ind = [
      ['investment', 'asset_type', 'invested_manual', 'invested_amount', 'market_value', 'total_pnl', 'pnl_per', 'xirr', 'total_units', 'unit_price', 'broker', 'investment_date', 'member', 'member_id', 'asset_class', 'isin', 'symbol'],
      ['Example Small Cap Fund - Direct Plan', 'Mutual Fund', '', '100,000.40', '150,000.60', 50000.2, 50, 12.5, 1000, 150, '', '2020-01-01', 'Member', 1, 'Indian Equity', 'INF000000000', 1],
    ];
    const indCols = guessColumns(ind[0] as string[]);
    expect(indCols).toStrictEqual({ nameColumn: 'investment', valueColumn: 'market_value', groupColumn: 'asset_type', investedColumn: 'invested_amount', gainColumn: 'total_pnl', memberColumn: 'member', xirrColumn: 'xirr', noteColumn: undefined });
    const indHoldings = parseHoldings([...ind, ['Car', 'Vehicles', '', '', 500000, '', '', '', '', '', '', '', 'Spouse', 2, '', '', '']], { sheet: 'indmoney', ...indCols });
    expect(indHoldings.map(h => [h.group, h.value, h.invested, h.member])).toStrictEqual([['Mutual Fund', 150000.6, 100000.4, 'Member'], ['Vehicles', 500000, undefined, 'Spouse']]);
    // The vehicle has no invested amount, so only the fund counts toward the gain
    expect(holdingGain(indHoldings)).toStrictEqual({ invested: 100000.4, gain: 150000.6 - 100000.4 });
    expect(holdingGain([{ name: 'Car', value: 1 }])).toBeNull();
    expect(indHoldings.map(h => h.xirr)).toStrictEqual([12.5, undefined]);
  });

  it('weights XIRR by value', () => {
    // XIRR weighted by value: (10 × 100 + 20 × 300) / 400 = 17.5. No XIRR or no value: left out.
    expect(weightedXirr([{ name: 'A', value: 100, xirr: 10 }, { name: 'B', value: 300, xirr: 20 }, { name: 'C', value: 500 }, { name: 'D', value: 0, xirr: 99 }])).toBe(17.5);
    expect(weightedXirr([{ name: 'C', value: 500 }])).toBeNull();
  });

  it('reads a tab whose only row is its total', () => {
    const lentSheet = [
      ['sno', 'total', '-', '-', '-', '-', '-', 'interest_total', 'interest_per_day'],
      ['Total', '5,00,000', '-', '-', '', '', '', 42000, 123.456],
      [1, 200000, 'A', '-', '', '', '', 20000, 60],
    ];
    expect(headerNames(lentSheet)).toStrictEqual(['sno', 'total', '-', 'interest_total', 'interest_per_day']); // repeats dropped
    const lentSource = { sheet: 'Interest amounts', investedColumn: 'total', gainColumn: 'interest_total', noteColumn: 'interest_per_day', rows: 1 };
    expect(parseHoldings(lentSheet, lentSource)).toStrictEqual([{ name: 'Interest amounts', value: 542000, group: 'Interest amounts', invested: 500000, note: 'interest_per_day: 123.46' }]);
    expect(parseHoldings(lentSheet, { ...lentSource, rows: undefined })).toHaveLength(2); // blank rows = all
    expect(parseHoldings(lentSheet, { ...lentSource, nameColumn: 'sno', rows: undefined })).toHaveLength(1); // a name column drops the Total row
    expect(parseHoldings(lentSheet, { sheet: 'x', valueColumn: 'total', gainColumn: 'interest_total', rows: 1 })[0].invested).toStrictEqual(458000); // invested = value − gain
    expect(parseHoldings(lentSheet, { sheet: 'x', investedColumn: 'total' })).toStrictEqual([]); // no value and no gain: no rows
  });

  it('upgrades settings from the single-tab version', () => {
    const legacy = { sheet: 'indmoney', nameColumn: 'investment', valueColumn: 'market_value', currency: 'INR' };
    expect(sheetSources(legacy)).toStrictEqual([{ sheet: 'indmoney', nameColumn: 'investment', valueColumn: 'market_value' }]);
    expect(withSources(legacy, sheetSources(legacy))).toStrictEqual({ currency: 'INR', sources: [{ sheet: 'indmoney', nameColumn: 'investment', valueColumn: 'market_value' }] });
    expect(sheetSources(null)).toStrictEqual([]);
  });

  it('reads values that start with "Rs."', () => {
    const rows = [['Name', 'Value'], ['Gold', 'Rs. 1,20,000.50'], ['Loan', '-Rs.5,000']];
    expect(parseHoldings(rows, { sheet: 'x', nameColumn: 'Name', valueColumn: 'Value' }).map(h => h.value)).toStrictEqual([120000.5, -5000]);
  });
});
