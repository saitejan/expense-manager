// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { configure, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { LOCAL_STORAGE_KEY } from '../src/constants';
import { parseCsv } from '../src/services/csv';

// Stats and Money load on demand, which can take over the default second on a busy machine
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const tab = (name: string) => within(screen.getByRole('navigation')).getByRole('button', { name });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00'), toFake: ['Date'] });
  // jsdom has none of these
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ base: 'USD', rates: { USD: 1, INR: 88 } }) }));
  // No Firebase settings here, so the app must fall back to local-only mode (and logs why)
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  localStorage.clear();
  localStorage.setItem('moneytrack_currency', 'INR');
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(parseCsv(readFileSync('docs/demo-data.csv', 'utf8'))));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const openApp = async () => {
  render(<App />);
  await screen.findByRole('heading', { name: 'Transactions' });
  fireEvent.click(await screen.findByRole('button', { name: 'Maybe later' })); // the donation prompt
};

describe('app without an account', () => {
  it('starts empty on this device', async () => {
    localStorage.clear();
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Continue with Local Storage/ }));
    expect(await screen.findByText('No expenses found for this filter.')).toBeTruthy();
  });

  it('shows the entries and the month total', async () => {
    await openApp();
    expect(screen.getByText('Spent this month').parentElement?.parentElement?.textContent).toContain('₹34,635');
    expect(screen.getAllByText('Swiggy dinner')).toHaveLength(2);
  });

  it('shows the statistics, and clears the picked category when the period changes', async () => {
    await openApp();
    fireEvent.click(tab('Stats'));
    expect((await screen.findByRole('heading', { name: /December 2026 Total/ })).textContent).toContain('₹34,635');
    fireEvent.click(screen.getByRole('button', { name: 'Chart View' }));
    for (const period of ['Daily', 'Yearly', 'Monthly']) {
      fireEvent.click(screen.getByRole('button', { name: period }));
      expect(screen.getByText(`${period} Expense Trend`)).toBeTruthy();
    }
  });

  it('shows who owes money, and opens the settings', async () => {
    await openApp();
    fireEvent.click(tab('Money'));
    expect(screen.getByRole('region', { name: 'People' }).textContent).toContain('Ravi₹600owes you');
    fireEvent.click(tab('Settings'));
    expect(screen.getByRole('button', { name: /Backup \(47\)/ })).toBeTruthy();
  });

  it('opens the sign-in screen when this device already has entries, and goes back', async () => {
    await openApp();
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    fireEvent.click(await screen.findByRole('button', { name: /Continue with Local Storage/ }));
    expect(screen.getAllByText('Swiggy dinner')).toHaveLength(2);
  });

  it('adds an entry', async () => {
    await openApp();
    fireEvent.click(tab('Add'));
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '250' } });
    fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Coffee beans' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(screen.getByText('Coffee beans')).toBeTruthy());
    expect(localStorage.getItem(LOCAL_STORAGE_KEY)).toContain('Coffee beans');
  });
});
