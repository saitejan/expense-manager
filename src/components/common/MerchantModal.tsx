/**
 * One merchant's spending: totals, the last 6 months and its entries. Tapping an entry opens it for editing.
 */

import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import type { Expense, ExchangeRates } from '../../types';
import { formatAmount } from '../../utils';
import { merchantSummary } from '../../utils/money';
import { TransactionList } from './TransactionList';

/** Entries rendered at once */
const ENTRY_LIMIT = 200;

interface MerchantModalProps {
  /** merchantKey of the description */
  merchant: string;
  title: string;
  /** All entries, newest first */
  expenses: Expense[];
  currency: string;
  exchangeRates: ExchangeRates | null;
  onClose: () => void;
  onEdit: (id: string) => void;
}

export const MerchantModal: React.FC<MerchantModalProps> = ({ merchant, title, expenses, currency, exchangeRates, onClose, onEdit }) => {
  const summary = useMemo(() => merchantSummary(expenses, merchant, currency, exchangeRates, new Date()), [expenses, merchant, currency, exchangeRates]);
  const max = Math.max(...summary.months.map(m => m.spent), 1);
  return (
    <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="merchant-title" className="bg-white rounded-t-2xl sm:rounded-lg shadow-xl max-w-lg w-full max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between">
          <h2 id="merchant-title" className="text-lg font-bold text-gray-900 truncate">{title}</h2>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600" aria-label="Close"><X size={22} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 pb-[env(safe-area-inset-bottom)]">
          <dl className="grid grid-cols-3 gap-2 py-3 text-center">
            <div><dt className="text-xs text-gray-500">Spent</dt><dd className="text-sm font-bold text-gray-900">{formatAmount(summary.spent, currency, { whole: true })}</dd></div>
            <div><dt className="text-xs text-gray-500">Entries</dt><dd className="text-sm font-bold text-gray-900">{summary.entries.length}</dd></div>
            <div><dt className="text-xs text-gray-500">Average</dt><dd className="text-sm font-bold text-gray-900">{formatAmount(summary.average, currency, { whole: true })}</dd></div>
          </dl>
          {summary.income > 0 && <p className="-mt-1 mb-2 text-center text-xs text-green-600">Income +{formatAmount(summary.income, currency, { whole: true })}</p>}
          <ul className="flex items-end gap-2 h-28 mb-4" aria-label="Spending in the last 6 months">
            {summary.months.map(m => (
              <li key={m.month} className="flex-1 h-full flex flex-col justify-end items-center gap-1" aria-label={`${m.month}: ${formatAmount(m.spent, currency, { whole: true })}`}>
                <div className="w-full flex-1 flex items-end">
                  <div className="w-full bg-indigo-500 rounded-t" style={{ height: `${(Math.max(0, m.spent) / max) * 100}%` }} />
                </div>
                <span className="text-xs text-gray-500">{new Date(`${m.month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' })}</span>
              </li>
            ))}
          </ul>
          <TransactionList expenses={summary.entries.slice(0, ENTRY_LIMIT)} currency={currency} exchangeRates={exchangeRates} onEdit={onEdit} />
          {summary.entries.length > ENTRY_LIMIT && <p className="py-3 text-center text-xs text-gray-500">Showing the latest {ENTRY_LIMIT}. Search for this name on Transactions to see more.</p>}
        </div>
      </div>
    </div>
  );
};
