import { describe, expect, it } from 'vitest';
import { parseStatementCsv, parseStatementDate, cleanNarration } from '../src/utils/statement.ts';

describe('bank statement CSV', () => {
  it('reads Indian date formats', () => {
    expect(parseStatementDate('05/11/26')).toBe('2026-11-05');
    expect(parseStatementDate('05-Nov-2026')).toBe('2026-11-05');
    expect(parseStatementDate('5 Nov 2026')).toBe('2026-11-05');
    expect(parseStatementDate('2026-11-05')).toBe('2026-11-05');
    expect(parseStatementDate('Opening Balance')).toBeNull();
  });

  it('finds the payee in a UPI narration', () => {
    expect(cleanNarration('UPI-SWIGGY LIMITED-SWIGGY@ICICI-ICIC0DC0099-123456789012-PAYMENT')).toBe('SWIGGY LIMITED');
  });

  it('reads separate withdrawal and deposit columns', () => {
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
    expect(stmt.map(r => [r.date, r.description, r.amount, r.type])).toStrictEqual([
      ['2026-11-01', 'SWIGGY LIMITED', 450, 'debit'], ['2026-11-01', 'SWIGGY LIMITED', 450, 'debit'], ['2026-11-03', 'SALARY NOV', 100000, 'credit'],
    ]);
    expect(stmt[0].key).not.toBe(stmt[1].key); // two identical orders stay two entries
    expect(parseStatementCsv(hdfc)[1].key).toBe(stmt[1].key); // re-import gives the same ids
  });

  it('reads one amount column with a Dr/Cr marker', () => {
    const kotak = 'Sl. No.,Transaction Date,Value Date,Description,Chq / Ref No.,Amount,Dr / Cr,Balance\n1,05-11-2026,05-11-2026,Amazon,ref,"1,299.00",DR,100\n2,06-11-2026,06-11-2026,Refund Amazon,ref,299.00,CR,399';
    expect(parseStatementCsv(kotak).map(r => [r.date, r.amount, r.type])).toStrictEqual([['2026-11-05', 1299, 'debit'], ['2026-11-06', 299, 'credit']]);
  });

  it('refuses a file without a header row', () => {
    expect(() => parseStatementCsv('a,b\n1,2')).toThrow();
  });

  it('reads amounts that start with "Rs."', () => {
    const rows = parseStatementCsv('Date,Description,Amount,Dr/Cr\n05/11/26,Amazon,"Rs. 1,299.00",DR\n06/11/26,Refund,Rs.450.50,CR');
    expect(rows.map(r => [r.amount, r.type])).toStrictEqual([[1299, 'debit'], [450.5, 'credit']]);
  });

  it('refuses a date that does not exist', () => {
    expect(parseStatementDate('31/02/2026')).toBeNull();
    expect(parseStatementDate('29/02/2028')).toBe('2028-02-29');
  });
});
