/**
 * Bank accounts, cards, cash and wallets. Each balance starts from an opening balance.
 * Imports from bank/card alerts pick the account by its last 4 digits.
 */

import React, { useState } from 'react';
import { Landmark, Trash2, FileUp, Pencil, Star, Plus } from 'lucide-react';
import type { Account, AccountKind } from '../../types';
import { POPULAR_CURRENCIES } from '../../constants';
import { showModal } from '../../utils';
import type { AccountSuggestion } from '../../utils/accounts';
import { manualOpeningTime, todayStr } from '../../utils/money';

interface AccountSettingsProps {
  accounts: Record<string, Account>;
  currency: string;
  onSave: (accounts: Record<string, Account>) => Promise<void>;
  /** Opens a CSV statement for review into this account */
  onImportStatement: (accountId: string) => void;
  /** New entries start with this account when nothing better fits */
  defaultAccountId: string;
  onSetDefault: (id: string | null) => Promise<void>;
  /** Accounts that past alerts name but the user has not added */
  suggestions: AccountSuggestion[];
  onAddSuggestion: (suggestion: AccountSuggestion) => void;
  /** Hides the suggestion on this device */
  onDismissSuggestion: (suggestion: AccountSuggestion) => void;
}

const KINDS: { kind: AccountKind; label: string }[] = [
  { kind: 'bank', label: 'Bank account' },
  { kind: 'card', label: 'Credit card' },
  { kind: 'cash', label: 'Cash' },
  { kind: 'wallet', label: 'Wallet' },
];

interface Draft {
  name: string;
  kind: AccountKind;
  currency: string;
  last4: string;
  openingBalance: string;
  openingDate: string;
  creditLimit: string;
  statementDay: string;
  dueDay: string;
  closed: boolean;
}

const emptyDraft = (currency: string): Draft => ({
  name: '', kind: 'bank', currency, last4: '', openingBalance: '', openingDate: new Date().toLocaleDateString('en-CA'),
  creditLimit: '', statementDay: '', dueDay: '', closed: false,
});

const toDraft = (a: Account): Draft => ({
  name: a.name, kind: a.kind, currency: a.currency, last4: a.last4 || '',
  openingBalance: a.openingBalance === undefined ? '' : String(a.openingBalance), openingDate: a.openingDate || '',
  creditLimit: a.creditLimit ? String(a.creditLimit) : '', statementDay: a.statementDay ? String(a.statementDay) : '',
  dueDay: a.dueDay ? String(a.dueDay) : '', closed: !!a.closed,
});

/** @returns the account, or an error message */
const fromDraft = (d: Draft): Account | string => {
  if (!d.name.trim()) return 'Enter a name.';
  if (d.last4 && !/^\d{4}$/.test(d.last4)) return 'Last 4 digits must be exactly 4 digits.';
  const day = (text: string) => (text ? parseInt(text, 10) : undefined);
  const statementDay = day(d.statementDay);
  const dueDay = day(d.dueDay);
  if ([statementDay, dueDay].some(n => n !== undefined && !(n >= 1 && n <= 31))) return 'Days must be between 1 and 31.';
  const opening = d.openingBalance.trim() === '' ? undefined : parseFloat(d.openingBalance);
  if (opening !== undefined && Number.isNaN(opening)) return 'Opening balance must be a number.';
  // Without a date, every past entry would count again on top of the opening balance
  if (opening !== undefined && !d.openingDate) return 'Pick the date the balance is from.';
  const limit = parseFloat(d.creditLimit);
  const isCard = d.kind === 'card';
  return {
    name: d.name.trim().slice(0, 60),
    kind: d.kind,
    currency: d.currency,
    ...(d.last4 ? { last4: d.last4 } : {}),
    ...(opening !== undefined ? { openingBalance: opening, openingDate: d.openingDate } : {}),
    ...(isCard && limit > 0 ? { creditLimit: limit } : {}),
    ...(isCard && statementDay ? { statementDay } : {}),
    ...(isCard && dueDay ? { dueDay } : {}),
    ...(d.closed ? { closed: true } : {}),
  };
};

export const AccountSettings: React.FC<AccountSettingsProps> = ({
  accounts, currency, onSave, onImportStatement, defaultAccountId, onSetDefault, suggestions, onAddSuggestion, onDismissSuggestion,
}) => {
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(currency));
  // A new account starts in the preferred currency, also after the user changes that currency
  const [seenCurrency, setSeenCurrency] = useState(currency);
  if (seenCurrency !== currency) {
    setSeenCurrency(currency);
    if (!draft.name) setDraft({ ...draft, currency });
  }
  const [editingId, setEditingId] = useState<string | null>(null);
  const set = (field: keyof Draft, value: string | boolean) => setDraft(prev => ({ ...prev, [field]: value }));

  // Not awaited: offline, RTDB queues the write and the promise waits for the server
  const save = (next: Record<string, Account>) =>
    onSave(next).catch((error: Error) => showModal('Accounts', `Could not save: ${error.message}`));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const account = fromDraft(draft);
    if (typeof account === 'string') {
      showModal('Invalid Account', account);
      return;
    }
    const id = editingId || `a${Date.now().toString(36)}`;
    const openingTime = manualOpeningTime(editingId ? accounts[editingId] : undefined, account, new Date());
    if (openingTime) account.openingTime = openingTime;
    save({ ...accounts, [id]: account });
    setDraft(emptyDraft(currency));
    setEditingId(null);
  };

  const handleDelete = (id: string) => {
    showModal('Delete Account', `Delete "${accounts[id].name}"? Its entries stay but lose the account. To keep history, edit it and mark it closed instead.`, true, () => {
      const rest = { ...accounts };
      delete rest[id];
      save(rest);
      if (id === defaultAccountId) onSetDefault(null).catch(() => {});
    });
  };

  const inputClass = 'w-full p-2 border border-gray-300 rounded-lg focus:ring-indigo-500 focus:border-indigo-500 text-sm';
  const isCard = draft.kind === 'card';
  const sorted = Object.entries(accounts).sort(([, a], [, b]) => Number(!!a.closed) - Number(!!b.closed) || a.name.localeCompare(b.name));

  return (
    <div className="border-b pb-6 border-gray-100">
      <h3 className="text-xl font-semibold mb-1 text-indigo-700 flex items-center gap-2"><Landmark className="w-5 h-5" /> Accounts & Cards</h3>
      <p className="text-xs text-gray-500 mb-3">
        Pick an account on each entry. Bank and card alerts that mention the last 4 digits are matched automatically.
        Set an opening balance to see balances and card bills on the Money tab.
      </p>

      {suggestions.length > 0 && (
        <div className="mb-4 p-3 bg-indigo-50 border border-indigo-100 rounded-lg">
          <p className="text-sm font-semibold text-indigo-900">Found in your alerts</p>
          <ul className="mt-2 space-y-1">
            {suggestions.map(s => (
              <li key={s.last4} className="flex items-center gap-2 text-sm">
                <span className="flex-1 min-w-0 truncate text-gray-800">{s.name} · {s.count} alert{s.count !== 1 ? 's' : ''}</span>
                <button onClick={() => onAddSuggestion(s)} className="flex items-center gap-1 px-2 py-1 text-xs font-semibold text-indigo-700 bg-white border border-indigo-200 rounded-lg" aria-label={`Add account ${s.name}`}>
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
                <button onClick={() => onDismissSuggestion(s)} className="px-2 py-1 text-xs font-medium text-gray-600" aria-label={`Not mine: hide ${s.name}`}>
                  Not mine
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {sorted.length > 0 && (
        <ul className="space-y-2 mb-4">
          {sorted.map(([id, a]) => (
            <li key={id} className={`flex items-center gap-2 p-3 border border-gray-200 rounded-lg ${a.closed ? 'opacity-60' : ''}`}>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-gray-800 truncate">{a.name}{a.closed && ' (closed)'}{id === defaultAccountId && <span className="ml-1 text-xs font-medium text-amber-700">Default</span>}</p>
                <p className="text-xs text-gray-500">
                  {KINDS.find(k => k.kind === a.kind)?.label} · {a.currency}{a.last4 ? ` · ••${a.last4}` : ''}
                  {a.kind === 'card' && a.statementDay ? ` · statement day ${a.statementDay}, due ${a.dueDay || a.statementDay}` : ''}
                </p>
              </div>
              {!a.closed && (
                <button
                  onClick={() => onSetDefault(id === defaultAccountId ? null : id).catch((error: Error) => showModal('Accounts', `Could not save: ${error.message}`))}
                  aria-pressed={id === defaultAccountId}
                  aria-label={`Default account: ${a.name}`}
                  title={id === defaultAccountId ? 'Default account (tap to clear)' : 'Set as default account'}
                  className={`p-1 ${id === defaultAccountId ? 'text-amber-500' : 'text-gray-400 hover:text-amber-500'}`}
                >
                  <Star className="w-4 h-4" fill={id === defaultAccountId ? 'currentColor' : 'none'} />
                </button>
              )}
              <button onClick={() => onImportStatement(id)} className="p-1 text-gray-500 hover:text-indigo-600" aria-label={`Import statement into ${a.name}`} title="Import CSV statement">
                <FileUp className="w-4 h-4" />
              </button>
              <button onClick={() => { setDraft(toDraft(a)); setEditingId(id); }} className="p-1 text-gray-500 hover:text-indigo-600" aria-label={`Edit ${a.name}`}>
                <Pencil className="w-4 h-4" />
              </button>
              <button onClick={() => handleDelete(id)} className="p-1 text-red-400 hover:text-red-600" aria-label={`Delete ${a.name}`}>
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleSubmit} className="space-y-3 p-3 bg-gray-50 rounded-lg">
        <p className="text-sm font-semibold text-gray-700">{editingId ? `Edit ${accounts[editingId]?.name}` : 'Add account'}</p>
        <div className="grid grid-cols-2 gap-2">
          <input type="text" value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="Name, e.g. HDFC Savings" maxLength={60} className={`${inputClass} col-span-2`} aria-label="Account name" />
          <select value={draft.kind} onChange={(e) => set('kind', e.target.value)} className={inputClass} aria-label="Account type">
            {KINDS.map(k => <option key={k.kind} value={k.kind}>{k.label}</option>)}
          </select>
          <select value={draft.currency} onChange={(e) => set('currency', e.target.value)} className={inputClass} aria-label="Currency">
            {POPULAR_CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
          </select>
          {draft.kind !== 'cash' && (
            <input type="text" inputMode="numeric" maxLength={4} value={draft.last4} onChange={(e) => set('last4', e.target.value.replace(/\D/g, ''))} placeholder="Last 4 digits" className={inputClass} aria-label="Last 4 digits" />
          )}
          <input type="number" inputMode="decimal" step="0.01" value={draft.openingBalance} onChange={(e) => set('openingBalance', e.target.value)} placeholder={isCard ? 'Amount owed now' : 'Balance now'} className={inputClass} aria-label={isCard ? 'Amount owed' : 'Opening balance'} />
          {draft.openingBalance !== '' && (
            <label className="col-span-2 text-xs text-gray-600">
              {draft.openingDate === todayStr()
                ? 'Balance as of now (entries added later today count on top of it)'
                : 'Balance as of (end of day; entries up to that day are already in it)'}
              <input type="date" value={draft.openingDate} onChange={(e) => set('openingDate', e.target.value)} className={`${inputClass} mt-1`} />
            </label>
          )}
          {isCard && (
            <>
              <input type="number" inputMode="decimal" min="0" value={draft.creditLimit} onChange={(e) => set('creditLimit', e.target.value)} placeholder="Credit limit" className={inputClass} aria-label="Credit limit" />
              <input type="number" inputMode="numeric" min="1" max="31" value={draft.statementDay} onChange={(e) => set('statementDay', e.target.value)} placeholder="Statement day" className={inputClass} aria-label="Statement day of month" />
              <input type="number" inputMode="numeric" min="1" max="31" value={draft.dueDay} onChange={(e) => set('dueDay', e.target.value)} placeholder="Due day" className={inputClass} aria-label="Due day of month" />
            </>
          )}
        </div>
        {editingId && (
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <input type="checkbox" checked={draft.closed} onChange={(e) => set('closed', e.target.checked)} />
            Closed (keeps history, hidden from pickers)
          </label>
        )}
        <div className="flex gap-2">
          {editingId && (
            <button type="button" onClick={() => { setDraft(emptyDraft(currency)); setEditingId(null); }} className="flex-1 px-4 py-2 text-sm font-medium text-gray-700 bg-gray-200 rounded-lg">
              Cancel
            </button>
          )}
          <button type="submit" className="flex-[2] px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700">
            {editingId ? 'Save Account' : 'Add Account'}
          </button>
        </div>
      </form>
    </div>
  );
};
