import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from './fixtures';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

const base64url = (text: string) => Buffer.from(text, 'utf8').toString('base64url');

describe('Gmail download', () => {
  it('keeps the rupee sign in the message body', async () => {
    vi.stubGlobal('localStorage', memoryStorage());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        payload: {
          headers: [{ name: 'Subject', value: 'Alert' }, { name: 'Date', value: 'Tue, 01 Dec 2026 10:00:00 +0530' }],
          parts: [{ mimeType: 'text/plain', body: { data: base64url('₹450 debited to Café') } }],
        },
      }),
    }));
    const { fetchGmailMessageById, setGmailToken } = await import('../src/services/gmail/gmailService');
    setGmailToken('test-token');
    expect(await fetchGmailMessageById('m1')).toMatchObject({ subject: 'Alert', body: '₹450 debited to Café', date: Date.UTC(2026, 11, 1, 4, 30) });
  });
});
