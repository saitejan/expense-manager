/**
 * Create, join or leave a shared household. Members see each other's monthly totals only.
 */

import React, { useState } from 'react';
import { Users, Copy } from 'lucide-react';
import type { Household } from '../../hooks/useHousehold';
import { showModal } from '../../utils';

interface HouseholdSettingsProps {
  isAuthenticated: boolean;
  isOnline: boolean;
  householdId: string | null;
  household: Household | null;
  userId: string | null;
  onCreate: (name: string) => Promise<void>;
  onJoin: (code: string) => Promise<void>;
  onLeave: () => Promise<void>;
  /** Owner only: removes another member */
  onRemove: (uid: string) => Promise<void>;
}

export const HouseholdSettings: React.FC<HouseholdSettingsProps> = ({ isAuthenticated, isOnline, householdId, household, userId, onCreate, onJoin, onLeave, onRemove }) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      showModal('Household', `${failure}: ${(error as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(householdId!);
      showModal('Invite Code Copied', 'Send it privately. Anyone with this code (and access to this app) can join and see the household totals.');
    } catch {
      showModal('Invite Code', householdId!);
    }
  };

  const inputClass = 'w-full p-2 border border-gray-300 rounded-lg focus:ring-indigo-500 focus:border-indigo-500 text-sm';
  const disabled = busy || !isOnline;

  return (
    <div className="border-b pb-6 border-gray-100">
      <h3 className="text-xl font-semibold mb-1 text-indigo-700 flex items-center gap-2"><Users className="w-5 h-5" /> Household</h3>
      <p className="text-xs text-gray-500 mb-3">
        See combined monthly spending with your partner or family. Only totals per month and tag are shared, never individual transactions.
      </p>

      {!isAuthenticated ? (
        <p className="text-sm text-gray-600">Sign in to share a household.</p>
      ) : householdId ? (
        <div className="space-y-3">
          <p className="text-sm text-gray-800">
            <span className="font-semibold">{household?.name || 'Household'}</span>
            {household && ` · ${Object.values(household.members).map(m => m.name).join(', ')}`}
          </p>
          {household?.owner && household.owner === userId && Object.keys(household.members).length > 1 && (
            <ul className="text-sm divide-y divide-gray-100">
              {Object.entries(household.members).filter(([uid]) => uid !== userId).map(([uid, m]) => (
                <li key={uid} className="flex items-center justify-between py-1">
                  <span className="text-gray-700 truncate">{m.name}</span>
                  <button
                    onClick={() => showModal('Remove Member', `Remove ${m.name} and their totals from the household? They can join again with the invite code.`, true, () => run(() => onRemove(uid), 'Could not remove'))}
                    disabled={disabled}
                    className="px-2 py-0.5 text-xs font-semibold text-red-600 bg-red-50 rounded disabled:opacity-50"
                    aria-label={`Remove ${m.name}`}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <button onClick={copyCode} className="flex-1 flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-indigo-700 bg-indigo-50 rounded-lg">
              <Copy className="w-4 h-4" /> Copy invite code
            </button>
            <button
              onClick={() => showModal('Leave Household', 'Your totals are removed from the household. Your own data stays.', true, () => run(onLeave, 'Could not leave'))}
              disabled={disabled}
              className="px-4 py-2 text-sm font-semibold text-red-600 bg-red-50 rounded-lg disabled:opacity-50"
            >
              Leave
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) run(() => onCreate(name), 'Could not create'); }} className="flex gap-2">
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Household name, e.g. Home" maxLength={60} className={inputClass} aria-label="Household name" />
            <button type="submit" disabled={disabled || !name.trim()} className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg disabled:opacity-50">Create</button>
          </form>
          <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) run(() => onJoin(code), 'Could not join (check the code)'); }} className="flex gap-2">
            <input type="text" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Invite code" autoCapitalize="none" autoComplete="off" className={inputClass} aria-label="Invite code" />
            <button type="submit" disabled={disabled || !code.trim()} className="px-4 py-2 text-sm font-semibold text-indigo-700 bg-indigo-50 rounded-lg disabled:opacity-50">Join</button>
          </form>
        </div>
      )}
    </div>
  );
};
