import { describe, expect, it } from 'vitest';
import { convertToCsv, parseCsv } from '../src/services/csv/index.ts';
import { at, entry } from './fixtures';

describe('CSV backup', () => {
  const lent = { ...at('2026-12-01T10:00:00', 'Dinner', 'Food', 1000), person: 'Ravi', personAmount: 400 };
  const hinted = [entry('2026-11-02', 10, { accountHint: { last4: '1234' } }), entry('2026-11-03', 20, { accountHint: { last4: '1234' }, accountId: 'bank' }), entry('2026-11-04', 30)];

  it('survives quotes, commas and line breaks', () => {
    const csvRows = [
      { ...at('2026-10-20T10:00:00Z', 'line one\nline two', 'Food'), id: '-Nab1' },
      { ...at('2026-10-21T10:00:00Z', 'say "hi", then pay', 'Kids, school'), id: '-Nab2' },
      { ...at('2026-10-22T10:00:00Z', 'Salary', 'Other', 90000, 'credit'), id: 'gmail-abc', tripId: 'goa' },
    ];
    for (const csv of [convertToCsv(csvRows), convertToCsv(csvRows).replace(/\n(?!line two)/g, '\r\n')]) {
      const back = parseCsv(csv);
      expect(back.map(e => [e.id, e.description, e.tag, e.type, e.tripId, e.timestamp.getTime()])).toStrictEqual(csvRows.map(e => [e.id, e.description, e.tag, e.type, e.tripId, e.timestamp.getTime()]));
    }
  });

  it('defuses spreadsheet formulas and restores the text', () => {
    // Formula injection: text that starts with = + - @ tab or CR gets a leading ' in the file. The import removes it.
    const hostile = [
      { ...at('2026-10-23T10:00:00Z', '=HYPERLINK("http://x","y")', '+Food', 12.5), id: '-Nab3', note: '@SUM(A1)', person: '-1+1' },
      { ...at('2026-10-24T10:00:00Z', "'=already quoted", "it's fine", 7), id: '-Nab4', note: '\tcmd' },
    ];
    const hostileCsv = convertToCsv(hostile);
    for (const line of hostileCsv.split('\n').slice(1)) {
      for (const cell of line.match(/"(?:[^"]|"")*"|[^,]+/g)!) expect(/^"?[=+\-@\t\r]/.test(cell)).toBe(false);
    }
    expect(hostileCsv).toContain(',12.5,'); // numbers stay numbers
    const hostileBack = parseCsv(hostileCsv);
    expect(hostileBack.map(e => [e.id, e.description, e.tag, e.note, e.person, e.amount])).toStrictEqual([['-Nab3', '=HYPERLINK("http://x","y")', '+Food', '@SUM(A1)', '-1+1', 12.5], ['-Nab4', "'=already quoted", "it's fine", 'cmd', undefined, 7]]); // the import trims optional columns
  });

  it('loads older backups', () => {
    expect(parseCsv('id,userId,amount,currency,amountINR,amountUSD,description,tag,timestamp,dateStr,timeStr,syncStatus\na,u,5,INR,5,0.06,"a ""b"", c",Food,2026-10-20T10:00:00.000Z,2026-10-20,10:00,synced')[0].description).toBe('a "b", c');
  });

  it('keeps the account hint', () => {
    const hintCsv = parseCsv(convertToCsv([hinted[0]]))[0];
    expect(hintCsv.accountHint).toStrictEqual({ last4: '1234' });
  });

  it('keeps money lent to a person', () => {
    expect(parseCsv(convertToCsv([lent]))[0].person).toStrictEqual('Ravi');
    expect(parseCsv(convertToCsv([lent]))[0].personAmount).toBe(400);
  });
});
