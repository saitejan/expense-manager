/**
 * Bank statement CSV import. The parser finds columns by their header names,
 * so most Indian bank exports work (HDFC, ICICI, SBI, Axis, Kotak).
 * The parser skips rows above the header (account details). Save an .xls statement as CSV first.
 */

import { parseCsvRows } from '../services/csv/index.ts';

export interface StatementRow {
  /** YYYY-MM-DD */
  date: string;
  description: string;
  amount: number;
  type: 'debit' | 'credit';
  /** Stable across re-imports of an overlapping statement */
  key: string;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** dd/mm/yyyy, dd-mm-yy, dd-MMM-yyyy, dd MMM yyyy, yyyy-mm-dd (Indian banks put the day first) */
export const parseStatementDate = (text: string): string | null => {
  const t = text.trim().toLowerCase();
  let y: number, m: number, d: number;
  let match = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/))) [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = t.match(/^(\d{1,2})[\s/-]([a-z]{3})[a-z]*[\s/,-]+(\d{2,4})\b/))) [d, m, y] = [Number(match[1]), MONTHS.indexOf(match[2]) + 1, Number(match[3])];
  else return null;
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > new Date(y, m, 0).getDate()) return null; // no 31 Feb
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const parseMoney = (text: string | undefined): number => {
  // Take the number itself: in "Rs. 1,299.00" the dot after "Rs" is not a decimal point
  const n = parseFloat((text || '').replace(/,/g, '').match(/\d+(?:\.\d+)?|(?<![a-z])\.\d+/i)?.[0] ?? '');
  return Number.isFinite(n) ? Math.abs(n) : 0;
};

/** "UPI-SWIGGY LIMITED-SWIGGY@ICICI-ICIC0..-1234-PAYMENT" → "SWIGGY LIMITED" */
export const cleanNarration = (text: string): string => {
  const t = text.replace(/\s+/g, ' ').trim();
  const upi = t.match(/^UPI[-/](?:P2[AM][-/]\d+[-/])?([^-/@]+)/i);
  return (upi ? upi[1].trim() : t).slice(0, 100);
};

const find = (headers: string[], pattern: RegExp, skip: RegExp = /$^/) => headers.findIndex(h => pattern.test(h) && !skip.test(h));

/** 32-bit FNV-1a, twice with different seeds: 16 hex chars */
const hash = (text: string) => {
  const fnv = (seed: number) => {
    let h = seed;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
    return h.toString(16).padStart(8, '0');
  };
  return fnv(2166136261) + fnv(0x811c9dc5 ^ 0x5bd1e995);
};

/**
 * @throws Error when no header row with a date and a description/amount column is found
 */
export const parseStatementCsv = (csv: string): StatementRow[] => {
  const rows = parseCsvRows(csv.replace(/^\uFEFF/, '').trim());
  const headerIndex = rows.findIndex(r => {
    const h = r.map(c => c.trim().toLowerCase());
    return h.some(c => /date/.test(c)) && h.some(c => /narration|description|particulars|remarks|details/.test(c));
  });
  if (headerIndex < 0) throw new Error('Could not find the header row (needs a Date and a Narration/Description column).');
  const headers = rows[headerIndex].map(c => c.trim().toLowerCase());

  const dateCol = find(headers, /date/, /value/) >= 0 ? find(headers, /date/, /value/) : find(headers, /date/);
  const descCol = find(headers, /narration|description|particulars|remarks|details/);
  const debitCol = find(headers, /withdraw|debit|\bdr\b/, /cr\b|credit/);
  const creditCol = find(headers, /deposit|credit|\bcr\b/, /dr\b|debit/);
  const amountCol = find(headers, /amount/, /withdraw|deposit|debit|credit|balance/);
  const typeCol = find(headers, /dr\s*\/\s*cr|cr\s*\/\s*dr|^type$/);
  if (debitCol < 0 && creditCol < 0 && amountCol < 0) throw new Error('Could not find withdrawal/deposit or amount columns.');

  const seen = new Map<string, number>();
  const result: StatementRow[] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const date = parseStatementDate(row[dateCol] || '');
    if (!date) continue; // footers, separators, "Opening balance" lines
    let amount = 0;
    let type: 'debit' | 'credit' = 'debit';
    const debit = debitCol >= 0 ? parseMoney(row[debitCol]) : 0;
    const credit = creditCol >= 0 ? parseMoney(row[creditCol]) : 0;
    if (debit > 0) amount = debit;
    else if (credit > 0) [amount, type] = [credit, 'credit'];
    else if (amountCol >= 0) {
      const raw = row[amountCol] || '';
      amount = parseMoney(raw);
      const marker = `${typeCol >= 0 ? row[typeCol] : ''} ${raw}`.toLowerCase();
      type = /\bcr\b|credit/.test(marker) || /^\s*\+/.test(raw) ? 'credit' : 'debit';
    }
    if (!(amount > 0)) continue;
    const description = cleanNarration(row[descCol] || '') || 'Statement entry';
    // Same day, amount and text twice is legitimate (two coffees); number the repeats
    const base = `${date}|${amount}|${type}|${(row[descCol] || '').trim()}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    result.push({ date, description, amount, type, key: hash(`${base}|${n}`) });
  }
  return result;
};
