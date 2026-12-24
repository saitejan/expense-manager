import { describe, expect, it } from 'vitest';
import { buildIcs, monthlyRule } from '../src/utils/calendar.ts';

describe('calendar export', () => {
  it('repeats on the last day of short months', () => {
    expect(monthlyRule(5)).toBe('RRULE:FREQ=MONTHLY;BYMONTHDAY=5');
    expect(monthlyRule(30)).toBe('RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1');
  });

  it('writes an all-day event', () => {
    const ics = buildIcs([{ uid: 'r1', title: 'Rent, flat', date: '2026-12-31', monthlyDay: 31 }], new Date(Date.UTC(2026, 11, 7, 10, 0, 0)));
    expect(ics).toContain('SUMMARY:Rent\\, flat\r\n');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101');
    expect(ics).toContain('DTSTAMP:20261207T100000Z');
  });

  it('a name cannot add an ICS property', () => {
    const icsHostile = buildIcs([{ uid: 'r2', title: 'Gym\r\nATTENDEE:x\rY\nZ\u0000', date: '2026-12-01' }]);
    expect(icsHostile).toContain('SUMMARY:Gym\\nATTENDEE:x\\nY\\nZ\r\n');
    expect(icsHostile.split('\r\n').some(line => line.startsWith('ATTENDEE'))).toBe(false);
  });
});
