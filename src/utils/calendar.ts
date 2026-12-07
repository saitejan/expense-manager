/**
 * Bill reminders as an .ics file. iPhone web apps get no background time, and push needs a server.
 * So the reminders go to the phone's Calendar, which sends its own alerts.
 */

export interface CalendarEvent {
  /** Stable: a re-import updates the event and does not duplicate it (in apps that honour UID) */
  uid: string;
  title: string;
  /** YYYY-MM-DD of the first occurrence */
  date: string;
  /** Repeat monthly on this day; 29-31 fall back to the month's last day */
  monthlyDay?: number;
  description?: string;
}

/** RFC 5545 TEXT: escapes the backslash, ";", "," and line breaks (CRLF, CR or LF). Other control characters could start a new property, so they go. */
// eslint-disable-next-line no-control-regex
const escape = (text: string) => text.replace(/[\\;,]/g, m => `\\${m}`).replace(/\r\n?|\n/g, '\\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
const compact = (date: string) => date.replace(/-/g, '');

const nextDay = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d + 1).toLocaleDateString('en-CA');
};

export const monthlyRule = (day: number) =>
  day <= 28
    ? `RRULE:FREQ=MONTHLY;BYMONTHDAY=${day}`
    : `RRULE:FREQ=MONTHLY;BYMONTHDAY=${Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1`;

export const buildIcs = (events: CalendarEvent[], now = new Date()): string => {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Money Track//Bills//EN', 'CALSCALE:GREGORIAN'];
  for (const event of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.uid}@moneytrack`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(event.date)}`,
      `DTEND;VALUE=DATE:${compact(nextDay(event.date))}`,
      `SUMMARY:${escape(event.title)}`,
      ...(event.description ? [`DESCRIPTION:${escape(event.description)}`] : []),
      ...(event.monthlyDay ? [monthlyRule(event.monthlyDay)] : []),
      // 9 AM on the day
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(event.title)}`, 'TRIGGER;RELATED=START:PT9H', 'END:VALARM',
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
};
