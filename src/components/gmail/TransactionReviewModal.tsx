/**
 * Transaction Review Modal
 * Displays parsed transactions for user review before importing
 */

import React from 'react';
import { X, Calendar, AlertTriangle, Landmark, Plus } from 'lucide-react';
import type { ParsedTransaction } from '../../types/gmail';
import type { Account, TransactionType } from '../../types';
import type { AccountSuggestion } from '../../utils/accounts';

const TYPE_LABELS: Record<TransactionType, string> = { debit: 'Expense', credit: 'Income', refund: 'Refund', transfer: 'Transfer' };

interface TransactionReviewModalProps {
    isOpen: boolean;
    transactions: ParsedTransaction[];
    onClose: () => void;
    onImport: (selectedTransactions: ParsedTransaction[]) => void;
    onUpdateTransaction: (index: number, updates: Partial<ParsedTransaction>) => void;
    availableTags: string[];
    accounts: Record<string, Account>;
    /** Inbox entries (SMS, Siri, Back Tap) are removed once reviewed, selected or not */
    mode: 'gmail' | 'sms' | 'statement';
    /** Accounts that alerts name but the user has not added */
    accountSuggestions: AccountSuggestion[];
    onAddAccount: (suggestion: AccountSuggestion) => void;
    onDismissAccount: (suggestion: AccountSuggestion) => void;
}

export const TransactionReviewModal: React.FC<TransactionReviewModalProps> = ({
    isOpen,
    transactions,
    onClose,
    onImport,
    onUpdateTransaction,
    availableTags,
    accounts,
    mode,
    accountSuggestions,
    onDismissAccount,
    onAddAccount,
}) => {
    const accountOptions = Object.entries(accounts).filter(([, a]) => !a.closed);
    const selectClass = 'px-2 py-1 text-sm bg-white border border-gray-300 rounded-lg';
    if (!isOpen) return null;

    const selectedCount = transactions.filter(t => t.selected).length;
    const batchLast4 = new Set(transactions.filter(t => !t.accountId).map(t => t.accountLast4));
    const suggestions = accountSuggestions.filter(s => batchLast4.has(s.last4));
    const hasInvalidSelection = transactions.some(t => t.selected && !(t.amount > 0 && t.description.trim()));

    const handleToggleSelect = (index: number) => {
        onUpdateTransaction(index, { selected: !transactions[index].selected });
    };

    const handleSelectAll = () => {
        const allSelected = transactions.every(t => t.selected);
        transactions.forEach((_, index) => {
            onUpdateTransaction(index, { selected: !allSelected });
        });
    };

    const handleImport = () => {
        const selected = transactions.filter(t => t.selected);
        onImport(selected);
    };

    const formatDate = (timestamp: number) => {
        const date = new Date(timestamp);
        return date.toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
        });
    };

    return (
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50 sm:p-4">
            <div role="dialog" aria-modal="true" aria-labelledby="review-title" className="bg-white rounded-t-2xl sm:rounded-lg shadow-xl max-w-4xl w-full max-h-[92vh] flex flex-col">
                {/* Header */}
                <div className="px-4 py-3 sm:p-6 border-b border-gray-200 flex items-center justify-between">
                    <div>
                        <h2 id="review-title" className="text-xl sm:text-2xl font-bold text-gray-900">Review</h2>
                        <p className="text-sm text-gray-500 mt-1">
                            {transactions.length} transaction{transactions.length !== 1 ? 's' : ''} found • {selectedCount} selected
                        </p>
                    </div>
                    <button
                        onClick={onClose}
                        className="text-gray-400 hover:text-gray-600 transition-colors"
                    >
                        <X size={24} />
                    </button>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-3 sm:p-6">
                    {suggestions.length > 0 && (
                        <div className="mb-3 p-3 bg-indigo-50 border border-indigo-100 rounded-lg">
                            <p className="text-sm font-semibold text-indigo-900 flex items-center gap-1"><Landmark size={16} /> Accounts found in your alerts</p>
                            <ul className="mt-2 space-y-1">
                                {suggestions.map(s => (
                                    <li key={s.last4} className="flex items-center gap-2 text-sm">
                                        <span className="flex-1 min-w-0 truncate text-gray-800">{s.name} · {s.count} alert{s.count !== 1 ? 's' : ''}</span>
                                        <button onClick={() => onAddAccount(s)} className="flex items-center gap-1 px-2 py-1 text-xs font-semibold text-indigo-700 bg-white border border-indigo-200 rounded-lg" aria-label={`Add account ${s.name}`}>
                                            <Plus size={14} /> Add
                                        </button>
                                        <button onClick={() => onDismissAccount(s)} className="px-2 py-1 text-xs font-medium text-gray-600" aria-label={`Not mine: hide ${s.name}`}>
                                            Not mine
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                    {transactions.length === 0 ? (
                        <div className="text-center py-12">
                            <p className="text-gray-500">No new transactions found</p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {transactions.map((transaction, index) => (
                                <div
                                    key={transaction.emailId}
                                    className={`border rounded-lg p-4 transition-all ${transaction.selected
                                        ? 'border-blue-500 bg-blue-50'
                                        : 'border-gray-200 bg-white'
                                        }`}
                                >
                                    <div className="flex items-start gap-3">
                                        {/* Checkbox */}
                                        <input
                                            type="checkbox"
                                            checked={transaction.selected || false}
                                            onChange={() => handleToggleSelect(index)}
                                            className="mt-1 w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                                        />

                                        {/* Content */}
                                        <div className="flex-1">
                                            <div className="flex flex-col sm:flex-row gap-2">
                                                <input
                                                    type="text"
                                                    value={transaction.description}
                                                    onChange={(e) => onUpdateTransaction(index, { description: e.target.value })}
                                                    aria-label="Description"
                                                    className="flex-1 min-w-0 px-2 py-1.5 text-base font-semibold text-gray-900 bg-white border border-gray-300 rounded-lg"
                                                />
                                                <div className="flex gap-2">
                                                    <div className={`flex items-center gap-1 px-2 border rounded-lg bg-white ${transaction.transactionType === 'debit' ? 'border-gray-300' : 'border-green-300'}`}>
                                                        <span className={`text-sm font-bold ${transaction.transactionType === 'debit' ? 'text-red-600' : transaction.transactionType === 'transfer' ? 'text-gray-500' : 'text-green-600'}`}>
                                                            {transaction.transactionType === 'debit' ? '-' : transaction.transactionType === 'transfer' ? '' : '+'}{transaction.currency}
                                                        </span>
                                                        <input
                                                            type="number"
                                                            inputMode="decimal"
                                                            min="0"
                                                            step="0.01"
                                                            value={transaction.amount || ''}
                                                            onChange={(e) => onUpdateTransaction(index, { amount: parseFloat(e.target.value) || 0 })}
                                                            aria-label="Amount"
                                                            placeholder="Amount"
                                                            className="w-24 py-1.5 text-base font-bold bg-transparent outline-none"
                                                        />
                                                    </div>
                                                    <select
                                                        value={transaction.suggestedTag}
                                                        onChange={(e) => onUpdateTransaction(index, { suggestedTag: e.target.value })}
                                                        aria-label="Tag"
                                                        className="flex-1 sm:flex-none px-2 py-1.5 text-base bg-white border border-gray-300 rounded-lg"
                                                    >
                                                        {[...new Set([transaction.suggestedTag, ...availableTags])].map(tag => (
                                                            <option key={tag} value={tag}>{tag}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                            </div>

                                            {/* Details */}
                                            <div className="flex flex-wrap gap-4 mt-2 text-sm text-gray-600">
                                                <div className="flex items-center gap-1">
                                                    <Calendar size={14} />
                                                    <span>{formatDate(transaction.timestamp)}</span>
                                                </div>
                                                <select
                                                    value={transaction.transactionType}
                                                    onChange={(e) => onUpdateTransaction(index, { transactionType: e.target.value as TransactionType })}
                                                    aria-label="Type"
                                                    className={selectClass}
                                                >
                                                    {Object.entries(TYPE_LABELS).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
                                                </select>
                                                {accountOptions.length > 0 && (
                                                    <select
                                                        value={transaction.accountId || ''}
                                                        onChange={(e) => onUpdateTransaction(index, { accountId: e.target.value || undefined })}
                                                        aria-label="Account"
                                                        className={selectClass}
                                                    >
                                                        <option value="">No account</option>
                                                        {accountOptions.map(([id, a]) => <option key={id} value={id}>{a.name}</option>)}
                                                    </select>
                                                )}
                                                {transaction.transactionType === 'transfer' && accountOptions.length > 0 && (
                                                    <select
                                                        value={transaction.toAccountId || ''}
                                                        onChange={(e) => onUpdateTransaction(index, { toAccountId: e.target.value || undefined })}
                                                        aria-label="Transfer to account"
                                                        className={selectClass}
                                                    >
                                                        <option value="">To: not tracked</option>
                                                        {accountOptions.filter(([id]) => id !== transaction.accountId).map(([id, a]) => <option key={id} value={id}>To: {a.name}</option>)}
                                                    </select>
                                                )}
                                            </div>

                                            {transaction.upcoming && (
                                                <p className="mt-2 text-xs font-medium text-amber-700 flex items-center gap-1">
                                                    <AlertTriangle size={14} /> Upcoming debit notice, not a payment yet. The real debit alert comes later.
                                                </p>
                                            )}

                                            {transaction.duplicateOf && (
                                                <p className="mt-2 text-xs font-medium text-amber-700 flex items-center gap-1">
                                                    <AlertTriangle size={14} /> Possible duplicate of {transaction.duplicateOf}
                                                </p>
                                            )}

                                            {/* Source text */}
                                            <p className={`text-xs text-gray-400 mt-2 ${mode === 'sms' ? 'line-clamp-3' : 'truncate'}`}>
                                                {mode === 'sms' ? 'Received' : mode === 'statement' ? 'Statement' : 'From'}: {transaction.rawEmailSubject}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-6 border-t border-gray-200 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
                    <div>
                        <button
                            onClick={handleSelectAll}
                            className="text-blue-600 hover:text-blue-700 font-medium"
                        >
                            {transactions.every(t => t.selected) ? 'Deselect All' : 'Select All'}
                        </button>
                        <p className="text-xs text-gray-500 mt-1">
                            Renamed payees are remembered.{mode === 'sms' && ' Unselected entries are discarded.'}
                        </p>
                    </div>
                    <div className="flex gap-3 w-full sm:w-auto">
                        <button
                            onClick={onClose}
                            className="flex-1 sm:flex-none px-6 py-3 sm:py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={handleImport}
                            disabled={hasInvalidSelection || (selectedCount === 0 && mode !== 'sms')}
                            className="flex-[2] sm:flex-none px-6 py-3 sm:py-2 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {selectedCount === 0 ? 'Discard All' : `Import ${selectedCount} Transaction${selectedCount !== 1 ? 's' : ''}`}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
