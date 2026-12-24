import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { convertAmount, convertToBaseAmounts, fetchExchangeRates, getExchangeRates } from '../src/services/exchangeRate';
import { calculateTotalInCurrency, getExpenseAmountInCurrency } from '../src/utils/currencyUtils';
import { formatAmount } from '../src/utils/formatting';
import { at, memoryStorage } from './fixtures';

const rates = { base: 'USD', timestamp: 0, rates: { USD: 1, INR: 80, EUR: 0.5 } };

describe('conversion', () => {
  it('stores every entry in INR and USD', () => {
    expect(convertToBaseAmounts(800, 'INR', rates)).toStrictEqual({ amountINR: 800, amountUSD: 10 });
    expect(convertToBaseAmounts(10, 'usd', rates)).toStrictEqual({ amountINR: 800, amountUSD: 10 });
    expect(convertToBaseAmounts(5, 'EUR', rates)).toStrictEqual({ amountINR: 800, amountUSD: 10 });
  });

  it('converts between any two currencies through USD', () => {
    expect(convertAmount(5, 'EUR', 'INR', rates)).toBe(800);
    expect(convertAmount(800, 'INR', 'EUR', rates)).toBe(5);
    expect(convertAmount(7, 'eur', 'EUR', rates)).toBe(7);
  });

  it('uses the stored amounts for INR and USD, and live rates for the rest', () => {
    const lunch = { ...at('2026-12-01T10:00:00', 'Lunch', 'Food', 800), amountUSD: 10 };
    expect(getExpenseAmountInCurrency(lunch, 'INR', null)).toBe(800);
    expect(getExpenseAmountInCurrency(lunch, 'USD', null)).toBe(10);
    expect(getExpenseAmountInCurrency(lunch, 'EUR', rates)).toBe(5);
    const hotel = { ...lunch, amount: 20, currency: 'EUR', amountINR: 3200, amountUSD: 40 };
    expect(calculateTotalInCurrency([lunch, hotel], 'INR', null)).toStrictEqual({ total: 4000, needsDisclaimer: false });
    expect(calculateTotalInCurrency([lunch, hotel], 'EUR', rates)).toStrictEqual({ total: 25, needsDisclaimer: true });
  });

  it('formats rupees with Indian grouping and shows paise only when there are some', () => {
    expect(formatAmount(221234, 'INR')).toBe('₹2,21,234');
    expect(formatAmount(946.2, 'INR')).toBe('₹946.20');
    expect(formatAmount(1234.5, 'USD', { whole: true })).toBe('$1,235');
  });
});

describe('exchange rate download', () => {
  const reply = (body: unknown, ok = true) => ({ ok, json: async () => body });

  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('asks once, then reads the cache', async () => {
    const fetch = vi.fn().mockResolvedValue(reply(rates));
    vi.stubGlobal('fetch', fetch);
    expect((await getExchangeRates('stats')).rates.INR).toBe(80);
    await getExchangeRates('stats');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('uses the second provider when the first one fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply({}, false)).mockResolvedValueOnce(reply({ rates: { INR: 81 } })));
    expect((await fetchExchangeRates()).rates.INR).toBe(81);
  });

  it('gives a clear error when both providers fail', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(fetchExchangeRates()).rejects.toThrow('Unable to fetch exchange rates');
  });
});
