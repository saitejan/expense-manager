/**
 * Auto-categorize rules: "contains zomato → Food". The rules apply to quick entries, pasted SMS
 * and Gmail/SMS/statement imports. The first matching rule wins.
 */

import React, { useState } from 'react';
import { Wand2, Trash2, ArrowUp } from 'lucide-react';
import type { CategoryRule, TransactionType } from '../../types';
import { showModal } from '../../utils';

interface CategoryRuleSettingsProps {
  rules: CategoryRule[];
  tags: string[];
  onSave: (rules: CategoryRule[]) => Promise<void>;
}

const TYPE_LABELS: Record<TransactionType, string> = { debit: 'Expense', credit: 'Income', refund: 'Refund', transfer: 'Transfer' };

export const CategoryRuleSettings: React.FC<CategoryRuleSettingsProps> = ({ rules, tags, onSave }) => {
  const [match, setMatch] = useState('');
  const [tag, setTag] = useState(tags[0]);
  const [description, setDescription] = useState('');
  const [type, setType] = useState<TransactionType | ''>('');

  // Not awaited: offline, RTDB queues the write and the promise waits for the server
  const save = (next: CategoryRule[]) =>
    onSave(next).catch((error: Error) => showModal('Rules', `Could not save: ${error.message}`));

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!match.trim() || !tag) {
      showModal('Invalid Rule', 'Enter the text to look for and pick a tag.');
      return;
    }
    const rule: CategoryRule = {
      match: match.trim().slice(0, 60),
      tag,
      ...(description.trim() ? { description: description.trim().slice(0, 200) } : {}),
      ...(type ? { type } : {}),
    };
    save([...rules, rule]);
    setMatch('');
    setDescription('');
    setType('');
  };

  const move = (index: number) => {
    const next = [...rules];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    save(next);
  };

  const inputClass = 'w-full p-2 border border-gray-300 rounded-lg focus:ring-indigo-500 focus:border-indigo-500 text-sm';

  return (
    <div className="border-b pb-6 border-gray-100">
      <h3 className="text-xl font-semibold mb-1 text-indigo-700 flex items-center gap-2"><Wand2 className="w-5 h-5" /> Auto-Categorize Rules</h3>
      <p className="text-xs text-gray-500 mb-3">
        When a payee or description contains the text, use this tag. Applies to quick add, pasted SMS and imports. First match wins.
      </p>

      {rules.length > 0 && (
        <ul className="space-y-2 mb-4">
          {rules.map((rule, i) => (
            <li key={`${rule.match}-${i}`} className="flex items-center gap-2 p-3 border border-gray-200 rounded-lg">
              <div className="flex-1 min-w-0 text-sm">
                <span className="font-semibold text-gray-800">"{rule.match}"</span>
                <span className="text-gray-500"> → {rule.tag}{rule.type ? ` · ${TYPE_LABELS[rule.type]}` : ''}{rule.description ? ` · renamed "${rule.description}"` : ''}</span>
              </div>
              {i > 0 && (
                <button onClick={() => move(i)} className="p-1 text-gray-500" aria-label={`Move "${rule.match}" up`}>
                  <ArrowUp className="w-4 h-4" />
                </button>
              )}
              <button onClick={() => save(rules.filter((_, j) => j !== i))} className="p-1 text-red-400 hover:text-red-600" aria-label={`Delete rule "${rule.match}"`}>
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleAdd} className="space-y-2 p-3 bg-gray-50 rounded-lg">
        <div className="grid grid-cols-2 gap-2">
          <input type="text" value={match} onChange={(e) => setMatch(e.target.value)} placeholder="Contains, e.g. zomato" maxLength={60} className={inputClass} aria-label="Text to match" />
          <select value={tag} onChange={(e) => setTag(e.target.value)} className={inputClass} aria-label="Tag">
            {tags.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Rename to (optional)" maxLength={200} className={inputClass} aria-label="New description" />
          <select value={type} onChange={(e) => setType(e.target.value as TransactionType | '')} className={inputClass} aria-label="Type">
            <option value="">Keep type</option>
            {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <button type="submit" className="w-full px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700">
          Add Rule
        </button>
      </form>
    </div>
  );
};
