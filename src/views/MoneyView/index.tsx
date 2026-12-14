/**
 * Money tab: net worth (Google Sheet + accounts + manual entries), account balances,
 * credit card bills, this month's bills with a calendar export, and the shared household.
 */

import React, { useMemo, useState } from 'react';
import { TrendingUp, RefreshCw, Landmark, CreditCard, CalendarPlus, Users, Plus, Trash2, Settings2, X, ChevronRight, ChevronDown, UserRound, PieChart } from 'lucide-react';
import type { Account, Budgets, Expense, ExchangeRates, ManualAsset, NetWorthSettings, RecurringRule, SheetSource } from '../../types';
import type { Household } from '../../hooks/useHousehold';
import { formatAmount, showModal } from '../../utils';
import { convertAmount } from '../../services/exchangeRate';
import { accountBalance, accountLedger, cardCycle, billsForMonth, todayStr, safeToSpend, personBalances } from '../../utils/money';
import { callScript, findHeaderRow, headerNames, guessColumns, parseHoldings, readSources, sheetSources, withSources, groupHoldings, holdingGain, weightedXirr, MAX_HOLDINGS, MAX_SOURCES, type SheetColumns } from '../../utils/netWorth';
import { buildIcs } from '../../utils/calendar';
import { saveFile } from '../../utils/files';
import { toMonthKey } from '../../utils/recurring';
import { POPULAR_CURRENCIES } from '../../constants';

interface MoneyViewProps {
  currency: string;
  accounts: Record<string, Account>;
  expenses: Expense[];
  recurringRules: RecurringRule[];
  budgets: Budgets | null;
  exchangeRates: ExchangeRates | null;
  netWorth: NetWorthSettings | null;
  updateNetWorth: (netWorth: NetWorthSettings | null) => Promise<void>;
  exportUrl: string;
  /** Apps Script token, set in Settings */
  scriptToken: string;
  /** Sheet actions need the cloud settings, so they show only when signed in */
  isAuthenticated: boolean;
  isOnline: boolean;
  household: Household | null;
  onOpenSettings: () => void;
  onEditExpense: (id: string) => void;
  /** Opens a new entry that settles the balance with a person (in `currency`) */
  onSettle: (person: string, balance: number) => void;
}

/** Passbook rows rendered at once */
const LEDGER_LIMIT = 200;

/** One account's entries, newest first, each with the balance after it */
const Passbook: React.FC<{
  accountId: string;
  account: Account;
  expenses: Expense[];
  exchangeRates: ExchangeRates | null;
  onClose: () => void;
  onEdit: (id: string) => void;
}> = ({ accountId, account, expenses, exchangeRates, onClose, onEdit }) => {
  const rows = useMemo(() => accountLedger(accountId, account, expenses, exchangeRates), [accountId, account, expenses, exchangeRates]);
  const isCard = account.kind === 'card';
  // A card shows what is owed: the negative balance, sign flipped
  const showBalance = (balance: number) => (isCard ? `${formatAmount(-balance, account.currency)} owed` : formatAmount(balance, account.currency));
  return (
    <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="passbook-title" className="bg-white rounded-t-2xl sm:rounded-lg shadow-xl max-w-lg w-full max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between">
          <div className="min-w-0">
            <h2 id="passbook-title" className="text-lg font-bold text-gray-900 truncate">{account.name}</h2>
            <p className="text-xs text-gray-500">
              {rows.length} entr{rows.length === 1 ? 'y' : 'ies'}
              {account.openingBalance !== undefined && ` since ${account.openingDate}${account.openingTime ? ` ${account.openingTime}` : ''} · opening ${showBalance(isCard ? -account.openingBalance : account.openingBalance)}`}
            </p>
          </div>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600" aria-label="Close"><X size={22} /></button>
        </div>
        <ul className="flex-1 overflow-y-auto divide-y divide-gray-100 px-4 pb-[env(safe-area-inset-bottom)]">
          {rows.length === 0 && <li className="py-6 text-center text-sm text-gray-500">No entries on this account yet.</li>}
          {rows.slice(0, LEDGER_LIMIT).map(({ expense, effect, balance }) => (
            <li key={expense.id}>
              <button onClick={() => onEdit(expense.id)} className="w-full py-2.5 flex items-center gap-3 text-left">
                <span className="w-12 shrink-0 text-xs text-gray-500">{new Date(`${expense.dateStr}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                <span className="flex-1 min-w-0 truncate text-sm text-gray-800">{expense.description}</span>
                <span className="text-right">
                  <span className={`block text-sm font-semibold ${effect < 0 ? 'text-red-600' : 'text-green-600'}`}>{effect > 0 ? '+' : ''}{formatAmount(effect, account.currency)}</span>
                  {balance !== null && <span className="block text-xs text-gray-500">{showBalance(balance)}</span>}
                </span>
              </button>
            </li>
          ))}
          {rows.length > LEDGER_LIMIT && <li className="py-3 text-center text-xs text-gray-500">Showing the latest {LEDGER_LIMIT}. Filter by this account on Transactions to see more.</li>}
        </ul>
      </div>
    </div>
  );
};

const card = 'mb-4 p-4 border border-gray-200 rounded-xl';
const inputClass = 'w-full p-2 border border-gray-300 rounded-lg focus:ring-indigo-500 focus:border-indigo-500 text-sm';
const STATUS_CLASS = { paid: 'bg-green-100 text-green-700', upcoming: 'bg-gray-100 text-gray-700', overdue: 'bg-red-100 text-red-700' };

/** Slice colours. The *-500 text colours have dark-mode overrides in index.css. */
const SLICE_CLASS = ['text-indigo-500', 'text-pink-500', 'text-amber-500', 'text-teal-500', 'text-purple-500', 'text-orange-500', 'text-cyan-500', 'text-gray-400'];

/** Donut of positive values. Slices after the 7th merge into "Other". Plain SVG keeps Recharts out of the main chunk. */
/** Gain or loss with its percent of the invested amount, e.g. "+₹1,200 (+12.5%)" */
const GainText: React.FC<{ gain: number; percent: number | null; currency: string }> = ({ gain, percent, currency }) => {
  const sign = gain >= 0 ? '+' : '';
  return (
    <span className={`block text-xs ${gain >= 0 ? 'text-green-600' : 'text-red-600'}`}>
      {sign}{formatAmount(gain, currency, { whole: true })}{percent !== null && ` (${sign}${percent.toFixed(1)}%)`}
    </span>
  );
};

const Donut: React.FC<{ slices: [string, number][]; label: string }> = ({ slices, label }) => {
  const positive = slices.filter(([, v]) => v > 0);
  const shown: [string, number][] = positive.length > SLICE_CLASS.length
    ? [...positive.slice(0, SLICE_CLASS.length - 1), ['Other', positive.slice(SLICE_CLASS.length - 1).reduce((s, [, v]) => s + v, 0)]]
    : positive;
  const total = shown.reduce((s, [, v]) => s + v, 0);
  if (total <= 0) return null;
  const pcts = shown.map(([, v]) => (v / total) * 100);
  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 42 42" className="w-24 h-24 shrink-0 -rotate-90" role="img" aria-label={`${label}: ${shown.map(([n, v]) => `${n} ${Math.round((v / total) * 100)}%`).join(', ')}`}>
        {/* r = 15.915 gives a circumference of 100, so dash lengths are percentages */}
        {shown.map(([name], i) => (
          <circle key={name} cx="21" cy="21" r="15.915" fill="none" stroke="currentColor" strokeWidth="6"
            strokeDasharray={`${pcts[i]} ${100 - pcts[i]}`} strokeDashoffset={-pcts.slice(0, i).reduce((s, p) => s + p, 0)} className={SLICE_CLASS[i]} />
        ))}
      </svg>
      <ul className="flex-1 min-w-0 space-y-0.5 text-xs" aria-hidden="true">
        {shown.map(([name, value], i) => (
          <li key={name} className="flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full shrink-0 bg-current ${SLICE_CLASS[i]}`} />
            <span className="flex-1 min-w-0 truncate text-gray-700">{name}</span>
            <span className="text-gray-900 font-medium">{Math.round((value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** Tiny line chart of the saved monthly net worth */
const Sparkline: React.FC<{ values: number[] }> = ({ values }) => {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const range = Math.max(...values) - min || 1;
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${30 - ((v - min) / range) * 28 - 1}`).join(' ');
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="w-full h-10 mt-2" role="img" aria-label="Net worth trend">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" className="text-indigo-500" />
    </svg>
  );
};

/** Connect Google Sheet tabs through the Apps Script and pick the columns of each */
const SheetSetup: React.FC<{
  exportUrl: string;
  token: string;
  netWorth: NetWorthSettings | null;
  currency: string;
  onSave: (settings: NetWorthSettings) => Promise<void>;
  onCancel: () => void;
}> = ({ exportUrl, token, netWorth, currency, onSave, onCancel }) => {
  const [sources, setSources] = useState<SheetSource[]>(() => sheetSources(netWorth));
  const [tabs, setTabs] = useState<string[]>(() => sources.map(s => s.sheet));
  /** Cells of each loaded tab */
  const [values, setValues] = useState<Record<string, unknown[][]>>({});
  const [sheetCurrency, setSheetCurrency] = useState(netWorth?.currency || currency);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      showModal('Google Sheet', (error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const readTab = async (sheet: string) => {
    const body = await callScript(exportUrl, token, { action: 'read', sheet });
    const rows = body.values as unknown[][];
    if (findHeaderRow(rows) < 0) throw new Error(`No header row found in "${sheet}".`);
    return rows;
  };

  /** Loads the tab list and the cells of the ticked tabs */
  const loadTabs = () => run(async () => {
    const body = await callScript(exportUrl, token, { action: 'sheets' });
    setTabs(body.sheets as string[]);
    const loaded = await Promise.all(sources.filter(s => !values[s.sheet]).map(async s => [s.sheet, await readTab(s.sheet)] as const));
    setValues(prev => ({ ...prev, ...Object.fromEntries(loaded) }));
  });

  const toggle = (sheet: string) => {
    if (sources.some(s => s.sheet === sheet)) {
      setSources(prev => prev.filter(s => s.sheet !== sheet));
      return;
    }
    if (sources.length >= MAX_SOURCES) {
      showModal('Google Sheet', `Pick at most ${MAX_SOURCES} tabs.`);
      return;
    }
    run(async () => {
      const rows = values[sheet] || await readTab(sheet);
      setValues(prev => ({ ...prev, [sheet]: rows }));
      setSources(prev => [...prev, { sheet, ...guessColumns(headerNames(rows)) }]);
    });
  };

  const update = (sheet: string, change: Partial<SheetSource>) =>
    setSources(prev => prev.map(s => (s.sheet === sheet ? { ...s, ...change } : s)));

  const previews = sources.map(s => (values[s.sheet] ? parseHoldings(values[s.sheet], s) : null));

  const save = () => run(async () => {
    if (sources.length === 0) throw new Error('Tick at least one tab.');
    const missing = sources[previews.findIndex(p => !p?.length)];
    if (missing) throw new Error(`Tab "${missing.sheet}" gives no rows. Load it, then pick a value column, or an invested and a gain column.`);
    await onSave({
      ...withSources({ ...(netWorth || {}), currency: sheetCurrency }, sources),
      holdings: previews.flatMap(p => p!).slice(0, MAX_HOLDINGS),
      fetchedAt: Date.now(),
    });
  });

  const select = (source: SheetSource, label: string, key: keyof SheetColumns, optional = true) => (
    <label className="text-xs text-gray-600">
      {label}
      <select value={source[key] || ''} onChange={(e) => update(source.sheet, { [key]: e.target.value || undefined })} className={`${inputClass} mt-1`}>
        {optional && <option value="">None</option>}
        {headerNames(values[source.sheet]).map(h => <option key={h} value={h}>{h}</option>)}
      </select>
    </label>
  );

  if (!exportUrl || !token) {
    return <p className="text-sm text-gray-600">Set the Google Sheets Web App URL and the script token in Settings first. The same Apps Script reads your sheet.</p>;
  }

  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs text-gray-500">
        Reads tabs of the spreadsheet your export script is bound to (e.g. the INDmoney export).
        The script uses the token from Settings.
      </p>
      <button onClick={loadTabs} disabled={busy} className="px-3 py-1.5 text-sm font-semibold text-indigo-700 bg-indigo-50 rounded-lg disabled:opacity-50">Load tabs</button>
      {tabs.length > 0 && (
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
          <legend className="sr-only">Tabs to read</legend>
          {tabs.map(t => (
            <label key={t} className="flex items-center gap-1.5 text-sm text-gray-700">
              <input type="checkbox" checked={sources.some(s => s.sheet === t)} onChange={() => toggle(t)} disabled={busy} />
              {t}
            </label>
          ))}
        </fieldset>
      )}
      {sources.map((source, i) => (
        <div key={source.sheet} className="p-3 space-y-2 border border-gray-100 rounded-lg">
          <p className="text-xs font-semibold text-gray-800">{source.sheet}</p>
          {values[source.sheet] ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                {select(source, 'Name column (none = tab name)', 'nameColumn')}
                {select(source, 'Value column', 'valueColumn')}
                {select(source, 'Group column (none = tab name)', 'groupColumn')}
                {select(source, 'Invested column', 'investedColumn')}
                {select(source, 'Gain column (value = invested + gain)', 'gainColumn')}
                {select(source, 'Member column (family)', 'memberColumn')}
                {select(source, 'XIRR column', 'xirrColumn')}
                {select(source, 'Note column (small line)', 'noteColumn')}
                <label className="text-xs text-gray-600">
                  Rows to read (blank = all)
                  <input type="number" inputMode="numeric" min="1" value={source.rows ?? ''} className={`${inputClass} mt-1`}
                    onChange={(e) => update(source.sheet, { rows: parseInt(e.target.value, 10) > 0 ? parseInt(e.target.value, 10) : undefined })} />
                </label>
              </div>
              <p className="text-xs text-gray-600">
                {previews[i]!.length} rows · total {formatAmount(previews[i]!.reduce((s, h) => s + h.value, 0), sheetCurrency)}
                {previews[i]![0] && ` · e.g. ${previews[i]![0].name}: ${formatAmount(previews[i]![0].value, sheetCurrency)}`}
              </p>
            </>
          ) : (
            <p className="text-xs text-gray-500">Tap Load tabs to read this tab.</p>
          )}
        </div>
      ))}
      {sources.length > 0 && (
        <label className="block text-xs text-gray-600">
          Values in all tabs are in
          <select value={sheetCurrency} onChange={(e) => setSheetCurrency(e.target.value)} className={`${inputClass} mt-1`}>
            {POPULAR_CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
          </select>
        </label>
      )}
      <div className="flex gap-2">
        <button onClick={onCancel} className="flex-1 py-2 text-sm font-medium text-gray-700 bg-gray-100 rounded-lg">Cancel</button>
        <button onClick={save} disabled={busy || sources.length === 0} className="flex-[2] py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg disabled:opacity-50">Save</button>
      </div>
    </div>
  );
};

export const MoneyView: React.FC<MoneyViewProps> = ({
  currency, accounts, expenses, recurringRules, budgets, exchangeRates, netWorth, updateNetWorth, exportUrl, scriptToken, isAuthenticated, isOnline, household, onOpenSettings, onEditExpense, onSettle,
}) => {
  /** Account whose passbook is open */
  const [ledgerId, setLedgerId] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  /** Show the sheet holdings of one family member. '' shows all. */
  const [member, setMember] = useState('');
  /** Sheet group whose holdings are open in the list */
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [manualDraft, setManualDraft] = useState<{ name: string; kind: ManualAsset['kind']; value: string; currency: string } | null>(null);
  const today = todayStr();

  const toCurrency = (amount: number, from: string) =>
    from === currency || !exchangeRates ? amount : convertAmount(amount, from, currency, exchangeRates);

  const accountRows = useMemo(() => Object.entries(accounts)
    .filter(([, a]) => !a.closed)
    .map(([id, account]) => ({
      id,
      account,
      balance: accountBalance(id, account, expenses, exchangeRates),
      cycle: cardCycle(id, account, expenses, exchangeRates, today),
    })), [accounts, expenses, exchangeRates, today]);

  const bills = useMemo(() => billsForMonth(recurringRules, accounts, expenses, exchangeRates, today), [recurringRules, accounts, expenses, exchangeRates, today]);

  const safe = useMemo(() => safeToSpend(
    expenses, bills, budgets, currency, exchangeRates, new Date(),
    (amount, from, to) => (from === to || !exchangeRates ? amount : convertAmount(amount, from, to, exchangeRates))
  ), [expenses, bills, budgets, currency, exchangeRates]);
  const shortDate = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

  const members = [...new Set((netWorth?.holdings || []).map(h => h.member).filter(Boolean))] as string[];
  const holdings = useMemo(
    () => (netWorth?.holdings || []).filter(h => !member || h.member === member),
    [netWorth, member]
  );
  const gain = holdingGain(holdings);
  const xirr = weightedXirr(holdings);
  const xirrByGroup = useMemo(
    () => new Map(groupHoldings(holdings).map(([group]) => [group, weightedXirr(holdings.filter(h => (h.group || 'Investments') === group))])),
    [holdings]
  );
  /** All members' totals (the member filter does not apply: the split compares members) */
  const byMember = useMemo(() => {
    const totals = new Map<string, number>();
    for (const h of netWorth?.holdings || []) totals.set(h.member || 'Unknown', (totals.get(h.member || 'Unknown') || 0) + h.value);
    return [...totals].sort(([, a], [, b]) => b - a);
  }, [netWorth]);
  const people = useMemo(() => personBalances(expenses, currency, exchangeRates), [expenses, currency, exchangeRates]);

  /** Gain per sheet group, in the user's currency, and as a percent of the invested amount */
  const groupGains = useMemo(() => {
    const result = new Map<string, { gain: number; percent: number | null }>();
    for (const [group] of groupHoldings(holdings)) {
      const g = holdingGain(holdings.filter(h => (h.group || 'Investments') === group));
      if (g) result.set(group, { gain: toCurrency(g.gain, netWorth!.currency), percent: g.invested > 0 ? g.gain / g.invested * 100 : null });
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdings, currency, exchangeRates]);

  /** Accounts and manual assets in the user's currency. The member filter covers sheet holdings only. */
  const otherParts = useMemo(() => {
    const result: [string, number][] = [];
    const banks = accountRows.filter(r => r.account.kind !== 'card' && r.balance !== null);
    if (banks.length) result.push(['Bank, cash & wallets', banks.reduce((s, r) => s + toCurrency(r.balance!, r.account.currency), 0)]);
    const cards = accountRows.filter(r => r.account.kind === 'card' && r.balance !== null);
    if (cards.length) result.push(['Credit cards owed', cards.reduce((s, r) => s + toCurrency(r.balance!, r.account.currency), 0)]);
    for (const m of Object.values(netWorth?.manual || {})) result.push([m.name, (m.kind === 'liability' ? -1 : 1) * toCurrency(m.value, m.currency)]);
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [netWorth, accountRows, currency, exchangeRates]);

  /**
   * Net worth parts in the user's currency. Accounts and manual assets have no member,
   * so a member filter shows that member's sheet holdings only.
   */
  const parts = useMemo(() => [
    ...groupHoldings(holdings).map(([group, value]): [string, number] => [group, toCurrency(value, netWorth!.currency)]),
    ...(member ? [] : otherParts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [netWorth, holdings, member, otherParts, currency, exchangeRates]);

  const total = parts.reduce((s, [, v]) => s + v, 0);
  const history = Object.entries(netWorth?.history || {}).sort(([a], [b]) => a.localeCompare(b)).slice(-12);
  const previous = history.filter(([m]) => m < toMonthKey(new Date())).at(-1);

  /** Saves settings and this month's net worth (history uses the sheet's currency) */
  const saveNetWorth = async (next: NetWorthSettings) => {
    const sheetTotal = (next.holdings || []).reduce((s, h) => s + h.value, 0);
    // All holdings from the sheet plus the other parts: the member filter does not change the history
    const others = otherParts.reduce((s, [, v]) => s + v, 0);
    const totalInSheetCurrency = sheetTotal + (exchangeRates && next.currency !== currency ? convertAmount(others, currency, next.currency, exchangeRates) : others);
    await updateNetWorth({ ...next, history: { ...(next.history || {}), [toMonthKey(new Date())]: Math.round(totalInSheetCurrency) } });
  };

  const sources = sheetSources(netWorth);
  const refresh = async () => {
    if (!netWorth || sources.length === 0) return;
    setRefreshing(true);
    try {
      const holdings = await readSources(exportUrl, scriptToken, sources);
      await saveNetWorth({ ...withSources(netWorth, sources), holdings, fetchedAt: Date.now() });
    } catch (error) {
      showModal('Net Worth', `Could not refresh: ${(error as Error).message}`);
    } finally {
      setRefreshing(false);
    }
  };

  const saveManual = () => {
    if (!manualDraft) return;
    const value = parseFloat(manualDraft.value);
    if (!manualDraft.name.trim() || !(value >= 0)) {
      showModal('Invalid Entry', 'Enter a name and a value of 0 or more.');
      return;
    }
    const entry: ManualAsset = { name: manualDraft.name.trim().slice(0, 60), kind: manualDraft.kind, value, currency: manualDraft.currency };
    // Not awaited: offline, RTDB queues the write and the promise waits for the server
    updateNetWorth({ currency, ...(netWorth || {}), manual: { ...(netWorth?.manual || {}), [`m${Date.now().toString(36)}`]: entry } })
      .catch((error: Error) => showModal('Net Worth', `Could not save: ${error.message}`));
    setManualDraft(null);
  };

  const deleteManual = (id: string) => {
    const manual = { ...(netWorth?.manual || {}) };
    delete manual[id];
    updateNetWorth({ ...netWorth!, manual }).catch((error: Error) => showModal('Net Worth', `Could not delete: ${error.message}`));
  };

  const exportCalendar = async () => {
    const events = [
      ...recurringRules.filter(r => r.active).map(r => ({
        uid: `rec-${r.id}`,
        title: `${r.description} (${formatAmount(r.amount, r.currency)})`,
        date: `${toMonthKey(new Date())}-${String(Math.min(r.dayOfMonth, 28)).padStart(2, '0')}`,
        monthlyDay: r.dayOfMonth,
        description: 'Recurring payment from Money Track',
      })),
      ...Object.entries(accounts).filter(([, a]) => !a.closed && a.kind === 'card' && (a.dueDay || a.statementDay)).map(([id, a]) => ({
        uid: `card-${id}`,
        title: `${a.name} bill due`,
        date: `${toMonthKey(new Date())}-${String(Math.min(a.dueDay || a.statementDay!, 28)).padStart(2, '0')}`,
        monthlyDay: a.dueDay || a.statementDay!,
        description: 'Credit card bill from Money Track',
      })),
    ];
    if (events.length === 0) {
      showModal('No Bills', 'Add recurring expenses or credit cards with a due day first.');
      return;
    }
    try {
      await saveFile(new File([buildIcs(events)], 'moneytrack-bills.ics', { type: 'text/calendar' }));
    } catch (error) {
      showModal('Calendar', `Could not create the file: ${(error as Error).message}`);
    }
  };

  const thisMonth = toMonthKey(new Date());
  const householdRows = household
    ? Object.entries(household.members).map(([uid, m]) => ({ name: m.name, ...(household.summaries[uid]?.[thisMonth] || { spent: 0, income: 0 }) }))
    : [];
  const householdTags = new Map<string, number>();
  for (const row of householdRows) for (const t of row.tags || []) householdTags.set(t.tag, (householdTags.get(t.tag) || 0) + t.amount);
  const inr = (amount: number) => toCurrency(amount, 'INR');

  return (
    <div className="px-4 py-4 bg-white sm:rounded-xl sm:shadow-lg">
      <h2 className="text-xl font-bold text-gray-800 mb-3">Money</h2>

      {/* Net worth */}
      <section className="mb-4 p-4 bg-gradient-to-r from-indigo-500 to-purple-600 rounded-xl text-white">
        <div className="flex items-center justify-between text-sm">
          <span className="opacity-90 flex items-center gap-1"><TrendingUp className="w-4 h-4" /> Net worth</span>
          <div className="flex items-center gap-3">
            {isAuthenticated && sources.length > 0 && (
              <button onClick={refresh} disabled={refreshing || !isOnline} aria-label="Refresh from Google Sheet" className="disabled:opacity-50">
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            )}
            {isAuthenticated && <button onClick={() => setSetupOpen(v => !v)} aria-label="Net worth setup"><Settings2 className="w-4 h-4" /></button>}
          </div>
        </div>
        <p className="text-3xl font-extrabold mt-1">{formatAmount(total, currency, { whole: true })}</p>
        {gain && (
          <p className="text-xs opacity-90">
            Investments {gain.gain >= 0 ? '+' : ''}{formatAmount(toCurrency(gain.gain, netWorth!.currency), currency, { whole: true })}
            {gain.invested > 0 && ` (${gain.gain >= 0 ? '+' : ''}${(gain.gain / gain.invested * 100).toFixed(1)}%)`}
            {' '}on {formatAmount(toCurrency(gain.invested, netWorth!.currency), currency, { whole: true })} invested
          </p>
        )}
        {/* History stores the total of all members, so the change only compares like with like when no filter is set */}
        {previous && !member && (
          <p className="text-xs opacity-90">
            {(() => {
              const change = total - toCurrency(previous[1], netWorth!.currency);
              return `${change >= 0 ? '+' : ''}${formatAmount(change, currency, { whole: true })} since ${previous[0]}`;
            })()}
          </p>
        )}
        {netWorth?.fetchedAt && <p className="text-xs opacity-75">Sheet updated {new Date(netWorth.fetchedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>}
        <div className="text-white/90"><Sparkline values={history.map(([, v]) => v)} /></div>
        {members.length > 1 && (
          <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label="Family member">
            {['', ...members].map(m => (
              <button key={m || 'all'} onClick={() => setMember(m)} aria-pressed={member === m}
                className={`max-w-[10rem] truncate px-2 py-0.5 text-xs rounded-full ${member === m ? 'bg-white text-indigo-700 font-semibold' : 'bg-white/20'}`}>
                {m || 'Everyone'}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Safe to spend */}
      <section className={card} aria-label="Safe to spend">
        <p className="text-xs text-gray-500">Safe to spend</p>
        <p className={`text-sm font-semibold ${safe.left < 0 ? 'text-red-600' : 'text-gray-900'}`}>
          {safe.left < 0
            ? `Over by ${formatAmount(-safe.left, safe.currency, { whole: true })} until ${safe.payday ? 'payday' : 'month end'} (${shortDate(safe.until)})`
            : `${formatAmount(safe.left, safe.currency, { whole: true })} left · ${formatAmount(safe.perDay, safe.currency, { whole: true })}/day until ${safe.payday ? 'payday' : 'month end'} (${shortDate(safe.until)})`}
        </p>
        <p className="text-xs text-gray-500">{budgets?.total ? 'Budget left this month' : "This month's income less spending"}, less recurring bills not paid yet.</p>
      </section>

      {setupOpen && isAuthenticated && (
        <section className={card}>
          <h3 className="text-sm font-bold text-gray-800 mb-2">Google Sheet</h3>
          <SheetSetup
            exportUrl={exportUrl}
            token={scriptToken}
            netWorth={netWorth}
            currency={currency}
            onSave={async (settings) => { await saveNetWorth(settings); setSetupOpen(false); }}
            onCancel={() => setSetupOpen(false)}
          />
        </section>
      )}

      <section className={card}>
        {parts.length === 0 ? (
          <p className="text-sm text-gray-600">
            Connect your Google Sheet (gear icon above), add accounts with a balance in Settings, or add assets below.
          </p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {parts.map(([name, value]) => {
              const groupGain = groupGains.get(name);
              const inGroup = holdings.filter(h => (h.group || 'Investments') === name);
              const rows = openGroup === name ? [...inGroup].sort((a, b) => b.value - a.value) : [];
              return (
                <li key={name} className="py-2 text-sm">
                  <button onClick={() => inGroup.length > 0 && setOpenGroup(openGroup === name ? null : name)} disabled={inGroup.length === 0}
                    aria-expanded={inGroup.length > 0 ? openGroup === name : undefined}
                    className="w-full flex justify-between text-left disabled:cursor-default">
                    <span className="text-gray-700 flex items-center gap-1">
                      {inGroup.length > 0 && <ChevronDown className={`w-3 h-3 text-gray-400 transition-transform ${openGroup === name ? 'rotate-180' : ''}`} />}
                      {name}
                    </span>
                    <span className="text-right">
                      <span className={`font-semibold ${value < 0 ? 'text-red-600' : 'text-gray-900'}`}>{formatAmount(value, currency, { whole: true })}</span>
                      {groupGain && <GainText gain={groupGain.gain} percent={groupGain.percent} currency={currency} />}
                    </span>
                  </button>
                  {rows.length > 0 && (
                    <ul className="mt-2 ml-4 pl-2 border-l border-gray-100 space-y-1">
                      {rows.map((h, i) => (
                        <li key={i} className="flex justify-between gap-2 text-xs">
                          <span className="min-w-0 text-gray-600">
                            <span className="block truncate">{h.name}</span>
                            {!member && h.member && <span className="block text-gray-400 truncate">{h.member}</span>}
                            {h.note && <span className="block text-gray-400 truncate">{h.note}</span>}
                          </span>
                          <span className="text-right shrink-0">
                            <span className="text-gray-900">{formatAmount(toCurrency(h.value, netWorth!.currency), currency, { whole: true })}</span>
                            {h.invested !== undefined && (
                              <GainText gain={toCurrency(h.value - h.invested, netWorth!.currency)} percent={h.invested > 0 ? (h.value - h.invested) / h.invested * 100 : null} currency={currency} />
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {Object.entries(netWorth?.manual || {}).length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {Object.entries(netWorth!.manual!).map(([id, m]) => (
              <button key={id} onClick={() => showModal('Remove Entry', `Remove "${m.name}"?`, true, () => deleteManual(id))} className="flex items-center gap-1 px-2 py-1 text-xs text-gray-600 bg-gray-100 rounded-full">
                {m.name} <Trash2 className="w-3 h-3" />
              </button>
            ))}
          </div>
        )}
        {manualDraft ? (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <input type="text" value={manualDraft.name} onChange={(e) => setManualDraft({ ...manualDraft, name: e.target.value })} placeholder="e.g. Gold, Flat, Car loan" maxLength={60} className={`${inputClass} col-span-2`} aria-label="Name" />
            <select value={manualDraft.kind} onChange={(e) => setManualDraft({ ...manualDraft, kind: e.target.value as ManualAsset['kind'] })} className={inputClass} aria-label="Asset or liability">
              <option value="asset">Asset</option>
              <option value="liability">Liability (loan)</option>
            </select>
            <input type="number" inputMode="decimal" min="0" value={manualDraft.value} onChange={(e) => setManualDraft({ ...manualDraft, value: e.target.value })} placeholder="Value" className={inputClass} aria-label="Value" />
            <select value={manualDraft.currency} onChange={(e) => setManualDraft({ ...manualDraft, currency: e.target.value })} className={inputClass} aria-label="Currency">
              {POPULAR_CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
            </select>
            <div className="flex gap-2">
              <button onClick={() => setManualDraft(null)} className="flex-1 py-2 text-sm text-gray-700 bg-gray-100 rounded-lg">Cancel</button>
              <button onClick={saveManual} className="flex-1 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg">Add</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setManualDraft({ name: '', kind: 'asset', value: '', currency })} className="mt-3 flex items-center gap-1 text-sm font-medium text-indigo-600">
            <Plus className="w-4 h-4" /> Add asset or loan
          </button>
        )}
      </section>

      {/* Allocation of the sheet holdings */}
      {holdings.length > 0 && (
        <section className={card} aria-label="Allocation">
          <h3 className="text-sm font-bold text-gray-800 mb-2 flex items-center gap-1"><PieChart className="w-4 h-4 text-indigo-500" /> Allocation{member ? `: ${member}` : ''}</h3>
          <Donut slices={groupHoldings(holdings)} label="Allocation by group" />
          {xirr !== null && (
            <div className="mt-3 text-xs text-gray-600">
              <p>
                <span className="font-semibold text-gray-900">XIRR {xirr.toFixed(1)}%</span>
                {[...xirrByGroup].filter(([, x]) => x !== null).map(([group, x]) => ` · ${group} ${x!.toFixed(1)}%`).join('')}
              </p>
              <p className="text-gray-500">Value-weighted mean of each holding's XIRR. An estimate, not a true portfolio XIRR.</p>
            </div>
          )}
          {members.length > 1 && (
            <div className="mt-3 pt-3 border-t border-gray-100">
              <p className="text-xs text-gray-500 mb-2">By member</p>
              <Donut slices={byMember} label="Allocation by member" />
            </div>
          )}
        </section>
      )}

      {/* Money lent and borrowed */}
      {people.length > 0 && (
        <section className={card} aria-label="People">
          <h3 className="text-sm font-bold text-gray-800 mb-2 flex items-center gap-1"><UserRound className="w-4 h-4 text-indigo-500" /> People</h3>
          <ul className="divide-y divide-gray-100">
            {people.map(({ person, balance }) => (
              <li key={person} className="flex items-center gap-2 py-2 text-sm">
                <span className="flex-1 min-w-0 truncate text-gray-800">{person}</span>
                <span className={`text-right font-semibold ${balance > 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {formatAmount(Math.abs(balance), currency)}
                  <span className="block text-xs font-normal text-gray-500">{balance > 0 ? 'owes you' : 'you owe'}</span>
                </span>
                <button onClick={() => onSettle(person, balance)} className="px-2 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 rounded-lg" aria-label={`Settle with ${person}`}>
                  Settle
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Accounts and cards */}
      <section className={card}>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-bold text-gray-800 flex items-center gap-1"><Landmark className="w-4 h-4 text-indigo-500" /> Accounts</h3>
          <button onClick={onOpenSettings} className="text-xs font-medium text-indigo-600">Manage</button>
        </div>
        {accountRows.length === 0 ? (
          <p className="text-sm text-gray-600">No accounts yet. Add bank accounts and cards in Settings.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {accountRows.map(({ id, account, balance, cycle }) => (
              <li key={id} className="py-2.5">
                <button onClick={() => setLedgerId(id)} className="w-full flex justify-between items-baseline gap-2 text-left" aria-label={`${account.name}: show entries`}>
                  <span className="text-sm font-medium text-gray-800 flex items-center gap-1 min-w-0">
                    {account.kind === 'card' && <CreditCard className="w-4 h-4 text-gray-400 shrink-0" />}
                    <span className="truncate">{account.name}</span>
                  </span>
                  <span className="flex items-center gap-1">
                    {balance === null
                      ? <span className="text-xs text-gray-400">Set a balance to track</span>
                      : <span className={`text-sm font-bold ${balance < 0 ? 'text-red-600' : 'text-gray-900'}`}>
                        {account.kind === 'card' ? `${formatAmount(Math.max(0, -balance), account.currency)} owed` : formatAmount(balance, account.currency)}
                      </span>}
                    <ChevronRight className="w-4 h-4 text-gray-400 self-center" />
                  </span>
                </button>
                {account.kind === 'card' && (
                  <div className="mt-1 text-xs text-gray-500 space-y-1">
                    {account.creditLimit && balance !== null && (
                      <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden" role="progressbar" aria-label={`${account.name} limit used`} aria-valuenow={Math.round((-balance / account.creditLimit) * 100)} aria-valuemin={0} aria-valuemax={100}>
                        <div className={`h-full ${-balance / account.creditLimit > 0.8 ? 'bg-red-500' : 'bg-indigo-500'}`} style={{ width: `${Math.min(1, Math.max(0, -balance / account.creditLimit)) * 100}%` }} />
                      </div>
                    )}
                    {cycle ? (
                      <p className={cycle.overdue ? 'text-red-600 font-semibold' : ''}>
                        {cycle.due > 0 ? `${formatAmount(cycle.due, account.currency)} due ${cycle.dueDate}${cycle.overdue ? ' (overdue)' : ''}` : `Statement ${cycle.statementDate} paid`}
                        {` · ${formatAmount(cycle.cycleSpend, account.currency)} on the next bill`}
                      </p>
                    ) : (
                      <p>Add the statement and due day in Settings to see bills.</p>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {ledgerId && accounts[ledgerId] && (
        <Passbook
          accountId={ledgerId}
          account={accounts[ledgerId]}
          expenses={expenses}
          exchangeRates={exchangeRates}
          onClose={() => setLedgerId(null)}
          onEdit={onEditExpense}
        />
      )}

      {/* Bills */}
      <section className={card}>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-bold text-gray-800">Bills this month</h3>
          <button onClick={exportCalendar} className="flex items-center gap-1 text-xs font-medium text-indigo-600">
            <CalendarPlus className="w-4 h-4" /> Add to Calendar
          </button>
        </div>
        {bills.length === 0 ? (
          <p className="text-sm text-gray-600">No recurring expenses or card bills this month.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {bills.map(bill => (
              <li key={bill.key} className="flex items-center gap-2 py-2 text-sm">
                <span className="w-12 text-xs text-gray-500">{new Date(`${bill.date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                <span className="flex-1 min-w-0 truncate text-gray-800">{bill.title}</span>
                <span className="font-semibold text-gray-900">{formatAmount(bill.amount, bill.currency)}</span>
                <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${STATUS_CLASS[bill.status]}`}>{bill.status}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-gray-500">"Add to Calendar" saves a file your phone's Calendar imports, with a 9 AM reminder on each due day.</p>
      </section>

      {/* Household */}
      {household && (
        <section className={card}>
          <h3 className="text-sm font-bold text-gray-800 mb-2 flex items-center gap-1"><Users className="w-4 h-4 text-indigo-500" /> {household.name}: this month</h3>
          <p className="text-2xl font-extrabold text-gray-900">{formatAmount(inr(householdRows.reduce((s, r) => s + r.spent, 0)), currency, { whole: true })}</p>
          <ul className="mt-2 divide-y divide-gray-100">
            {householdRows.map(row => (
              <li key={row.name} className="flex justify-between py-1.5 text-sm">
                <span className="text-gray-700">{row.name}</span>
                <span className="text-gray-900">
                  {formatAmount(inr(row.spent), currency, { whole: true })}
                  {row.income > 0 && <span className="text-green-600"> · +{formatAmount(inr(row.income), currency, { whole: true })}</span>}
                </span>
              </li>
            ))}
          </ul>
          {householdTags.size > 0 && (
            <p className="mt-2 text-xs text-gray-600">
              {[...householdTags].sort(([, a], [, b]) => b - a).slice(0, 5).map(([tag, amount]) => `${tag} ${formatAmount(inr(amount), currency, { whole: true })}`).join(' · ')}
            </p>
          )}
        </section>
      )}
    </div>
  );
};
