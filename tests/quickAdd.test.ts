import { describe, expect, it } from 'vitest';
import { parseQuickEntry, suggestTagFromHistory, getFavorites } from '../src/utils/quickAdd.ts';
import { at } from './fixtures';

describe('quick entry', () => {
  const history = [
    at('2026-10-20T10:00:00', 'Swiggy dinner', 'Food', 450),
    at('2026-10-19T10:00:00', 'Milk', 'Baby', 60),
    at('2026-10-10T10:00:00', 'Milk', 'Food', 55),
    at('2026-10-05T10:00:00', 'Salary', 'Other', 90000, 'credit'),
    at('2026-10-04T10:00:00', 'Salary', 'Other', 90000, 'credit'),
  ];

  it('splits "450 swiggy" into amount and description', () => {
    expect(parseQuickEntry('450 swiggy')).toStrictEqual({ amount: '450', description: 'swiggy' });
    expect(parseQuickEntry('swiggy 450')).toStrictEqual({ amount: '450', description: 'swiggy' });
    expect(parseQuickEntry('₹1,200 rent')).toStrictEqual({ amount: '1200', description: 'rent' });
    expect(parseQuickEntry('Uber Rs. 320.50')).toStrictEqual({ amount: '320.50', description: 'Uber' });
    expect(parseQuickEntry('  99  ')).toStrictEqual({ amount: '99', description: '' });
    expect(parseQuickEntry('milk')).toStrictEqual({ amount: '', description: 'milk' });
    expect(parseQuickEntry('rspca 20')).toStrictEqual({ amount: '20', description: 'rspca' });
    expect(parseQuickEntry('450 for Swiggy')).toStrictEqual({ amount: '450', description: 'Swiggy' }); // spoken via Siri
    expect(parseQuickEntry('600 bike petrol')).toStrictEqual({ amount: '600', description: 'bike petrol' });
  });

  it('guesses the tag from past entries', () => {
    expect(suggestTagFromHistory('milk', history)).toBe('Baby'); // newest exact match wins
    expect(suggestTagFromHistory('swiggy', history)).toBe('Food'); // first-word match
    expect(suggestTagFromHistory('petrol', history)).toBeUndefined();
    const kpnHistory = [at('2026-10-15T10:00:00', 'Shopping in kpn fresh', 'Shopping'), at('2026-10-14T10:00:00', 'in mall', 'Me')];
    expect(suggestTagFromHistory('kpn', kpnHistory)).toBe('Shopping'); // whole word inside an older description
    expect(suggestTagFromHistory('in', kpnHistory)).toBe('Me'); // short word: first-word match only, no contains search
    expect(suggestTagFromHistory('kp', kpnHistory)).toBeUndefined();
  });

  it('lists frequent descriptions, without income and one-offs', () => {
    const favorites = getFavorites(history, new Date('2026-10-23T12:00:00'));
    expect(favorites.map(f => [f.description, f.tag, f.amount])).toStrictEqual([['Milk', 'Baby', 60]]); // income and one-offs excluded
  });
});
