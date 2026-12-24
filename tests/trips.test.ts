import { describe, expect, it } from 'vitest';
import { findTripIdForDate } from '../src/utils/trips.ts';

describe('trips', () => {
  it('finds the trip that covers a date', () => {
    const trips = { goa: { name: 'Goa', startDate: '2026-12-10', endDate: '2026-12-15', currency: 'INR' } };
    expect(findTripIdForDate(trips, '2026-12-15')).toBe('goa');
    expect(findTripIdForDate(trips, '2026-12-16')).toBe('');
  });
});
