/**
 * Plain-language transaction search: "swiggy last month", ">500", "about 2000", "uber nov".
 * Date words and amounts become filters; the other words must all appear in the entry's text.
 */

export interface SearchQuery {
  /** Lower-case words that must all appear */
  words: string[];
  /** Bare numbers: match the amount (±1) or appear in the text */
  numbers: number[];
  minAmount?: number;
  maxAmount?: number;
  /** YYYY-MM-DD, inclusive */
  from?: string;
  to?: string;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const ymd = (d: Date) => d.toLocaleDateString('en-CA');
const day = (y: number, m: number, d: number) => ymd(new Date(y, m, d));

/** "this month", "last week", … → [from, to] */
const PHRASES: Record<string, (now: Date) => [string, string]> = {
  today: now => [ymd(now), ymd(now)],
  yesterday: now => { const d = day(now.getFullYear(), now.getMonth(), now.getDate() - 1); return [d, d]; },
  'this week': now => [day(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)), ymd(now)],
  'last week': now => {
    const monday = now.getDate() - ((now.getDay() + 6) % 7);
    return [day(now.getFullYear(), now.getMonth(), monday - 7), day(now.getFullYear(), now.getMonth(), monday - 1)];
  },
  'this month': now => [day(now.getFullYear(), now.getMonth(), 1), ymd(now)],
  'last month': now => [day(now.getFullYear(), now.getMonth() - 1, 1), day(now.getFullYear(), now.getMonth(), 0)],
  'this year': now => [day(now.getFullYear(), 0, 1), ymd(now)],
  'last year': now => [day(now.getFullYear() - 1, 0, 1), day(now.getFullYear() - 1, 11, 31)],
};

const AMOUNT = String.raw`(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)`;
const parseNumber = (text: string) => parseFloat(text.replace(/,/g, ''));

export const parseSearch = (text: string, now: Date): SearchQuery => {
  let rest = ` ${text.toLowerCase()} `;
  const query: SearchQuery = { words: [], numbers: [] };

  for (const [phrase, range] of Object.entries(PHRASES)) {
    if (rest.includes(` ${phrase} `)) {
      [query.from, query.to] = range(now);
      rest = rest.replace(` ${phrase} `, ' ');
    }
  }

  // ">500", "<= 1,000", "above 500", "under 200"
  rest = rest.replace(new RegExp(String.raw`(?:(>=?|<=?)|\b(over|above|under|below|more than|less than))\s*${AMOUNT}`, 'g'), (_, op, word, amount) => {
    const value = parseNumber(amount);
    if ((op || '').startsWith('>') || ['over', 'above', 'more than'].includes(word)) query.minAmount = value;
    else query.maxAmount = value;
    return ' ';
  });

  // "~500", "about 500", "around 500": ±10%
  rest = rest.replace(new RegExp(String.raw`(?:~|\babout\b|\baround\b)\s*${AMOUNT}`, 'g'), (_, amount) => {
    const value = parseNumber(amount);
    query.minAmount = value * 0.9;
    query.maxAmount = value * 1.1;
    return ' ';
  });

  for (const token of rest.split(/\s+/).filter(Boolean)) {
    const month = MONTHS.indexOf(token.slice(0, 3));
    // "nov" or "november", but not "mart" or "decathlon"
    if (month >= 0 && /^[a-z]+$/.test(token) && (token.length === 3 || new Date(2000, month).toLocaleString('en-US', { month: 'long' }).toLowerCase() === token) && !query.from) {
      // Most recent such month, this year or last
      const year = month <= now.getMonth() ? now.getFullYear() : now.getFullYear() - 1;
      query.from = day(year, month, 1);
      query.to = day(year, month + 1, 0);
    } else if (/^\d[\d,]*(\.\d+)?$/.test(token)) {
      query.numbers.push(parseNumber(token));
    } else {
      query.words.push(token);
    }
  }
  return query;
};

/**
 * @param text - Lower-case searchable text of the entry (description, note, tag, account)
 */
export const matchesSearch = (
  query: SearchQuery,
  /** convertedAmount: in the user's currency, for ">500"; bare numbers also match the entry's own amount */
  entry: { amount: number; convertedAmount?: number; dateStr: string },
  text: string
): boolean => {
  const compared = entry.convertedAmount ?? entry.amount;
  if (query.from && entry.dateStr < query.from) return false;
  if (query.to && entry.dateStr > query.to) return false;
  if (query.minAmount !== undefined && compared < query.minAmount) return false;
  if (query.maxAmount !== undefined && compared > query.maxAmount) return false;
  if (!query.words.every(w => text.includes(w))) return false;
  return query.numbers.every(n => Math.abs(entry.amount - n) <= 1 || text.includes(String(n)));
};

/** True when the search sets its own dates, so the period chips should not narrow it further */
export const hasDateFilter = (query: SearchQuery) => !!query.from;
