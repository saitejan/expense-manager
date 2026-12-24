import { describe, expect, it } from 'vitest';
import { parseSearch, matchesSearch } from '../src/utils/search.ts';

describe('search', () => {
  const now = new Date(2026, 11, 7); // Mon 7 Dec 2026

  it('reads dates, amounts and words', () => {
    expect(parseSearch('swiggy last month', now)).toStrictEqual({ words: ['swiggy'], numbers: [], from: '2026-11-01', to: '2026-11-30' });
    expect(parseSearch('>500 uber', now)).toStrictEqual({ words: ['uber'], numbers: [], minAmount: 500 });
    expect(parseSearch('about 1,000', now)).toStrictEqual({ words: [], numbers: [], minAmount: 900, maxAmount: 1100 });
    expect(parseSearch('nov', now)).toStrictEqual({ words: [], numbers: [], from: '2026-11-01', to: '2026-11-30' });
    expect(parseSearch('december', now).from).toStrictEqual('2026-12-01');
    expect(parseSearch('mar', now).from).toStrictEqual('2026-03-01');
    expect(parseSearch('decathlon', now).words).toStrictEqual(['decathlon']);
    expect(parseSearch('this week', now)).toStrictEqual({ words: [], numbers: [], from: '2026-12-07', to: '2026-12-07' });
    expect(parseSearch('flat 302', now)).toStrictEqual({ words: ['flat'], numbers: [302] });
  });

  it('matches entries', () => {
    const q = parseSearch('swiggy last month', now);
    expect(matchesSearch(q, { amount: 450, dateStr: '2026-11-20' }, 'swiggy dinner food')).toBe(true);
    expect(matchesSearch(q, { amount: 450, dateStr: '2026-12-01' }, 'swiggy dinner food')).toBe(false);
    expect(matchesSearch(parseSearch('302', now), { amount: 5000, dateStr: '2026-12-01' }, 'flat 302 maintenance')).toBe(true);
    expect(matchesSearch(parseSearch('450', now), { amount: 450.4, dateStr: '2026-12-01' }, 'swiggy')).toBe(true);
  });
});
