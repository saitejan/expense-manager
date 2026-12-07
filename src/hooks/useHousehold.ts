/**
 * Shared household view (like Fold "Spaces"). Each member publishes monthly totals to households/{id}.
 * Members never publish transactions. Anyone who knows the id can join,
 * so the app shows the id as an invite code to share privately. The Firebase rules also require the allowedUsers list.
 */

import { useEffect, useRef, useState, useCallback } from 'react';
import { ref, onValue, off, update, type Database } from 'firebase/database';
import type { Expense } from '../types';
import { HOUSEHOLD_PATH } from '../constants';
import { spendFactor, spendSign, spendParts, investedShare, incomeShare } from '../utils/money';
import { toMonthKey, addMonths } from '../utils/recurring';

export interface MonthSummary {
  /** INR: every expense stores amountINR, so members with different currencies add up */
  spent: number;
  income: number;
  invested?: number;
  tags?: { tag: string; amount: number }[];
}

export interface Household {
  name: string;
  /** Uid of the creator. Only the owner can remove other members. Older households have none. */
  owner?: string;
  members: Record<string, { name: string }>;
  summaries: Record<string, Record<string, MonthSummary>>;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** This and last month's totals in INR */
export const summarize = (expenses: Expense[], today: Date): Record<string, MonthSummary> => {
  const months = [toMonthKey(today), addMonths(toMonthKey(today), -1)];
  const result: Record<string, MonthSummary> = {};
  for (const month of months) {
    const inMonth = expenses.filter(e => e.dateStr.startsWith(month));
    const byTag = new Map<string, number>();
    let spent = 0;
    for (const e of inMonth) {
      const amount = e.amountINR || 0;
      spent += spendFactor(e) * amount;
      // Clamp tags to the 60 characters that the rules allow
      for (const [tag, share] of spendParts(e)) byTag.set(tag.slice(0, 60), (byTag.get(tag.slice(0, 60)) || 0) + spendSign(e) * amount * share);
    }
    result[month] = {
      spent: round(spent),
      income: round(inMonth.reduce((s, e) => s + incomeShare(e) * (e.amountINR || 0), 0)),
      invested: round(inMonth.reduce((s, e) => s + investedShare(e) * (e.amountINR || 0), 0)),
      tags: [...byTag].filter(([, a]) => round(a) !== 0).sort(([, a], [, b]) => b - a).slice(0, 12).map(([tag, amount]) => ({ tag, amount: round(amount) })),
    };
  }
  return result;
};

/** 28 random lower-case letters and digits (over 100 bits) */
export const newHouseholdId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(18)), b => b.toString(36).padStart(2, '0')).join('').slice(0, 28);

interface UseHouseholdParams {
  db: Database | null;
  user: { uid: string; displayName?: string | null; email?: string | null } | null;
  householdId: string | null;
  updateHouseholdId: (id: string | null) => Promise<void>;
  /** Synced expenses only: pending ones publish once they sync */
  expenses: Expense[];
}

export const useHousehold = ({ db, user, householdId, updateHouseholdId, expenses }: UseHouseholdParams) => {
  const [household, setHousehold] = useState<Household | null>(null);
  const lastPublished = useRef('');
  const memberName = (user?.displayName || user?.email?.split('@')[0] || 'Member').slice(0, 60);

  useEffect(() => {
    if (!db || !householdId) return;
    const node = ref(db, HOUSEHOLD_PATH(householdId));
    onValue(node, snap => {
      const data = snap.val();
      setHousehold(data ? { name: data.name, ...(data.owner ? { owner: data.owner } : {}), members: data.members || {}, summaries: data.summaries || {} } : null);
    }, error => {
      // Rules refuse the read after the owner removes this member. "Leave" then clears the id.
      console.error('Error loading household:', error);
      setHousehold(null);
    });
    return () => { off(node); setHousehold(null); };
  }, [db, householdId]);

  // Publish this user's totals whenever they change
  useEffect(() => {
    if (!db || !user || !householdId || !household?.members[user.uid]) return;
    const summary = summarize(expenses, new Date());
    const json = JSON.stringify(summary);
    if (json === lastPublished.current) return;
    lastPublished.current = json;
    const updates: Record<string, MonthSummary> = {};
    for (const [month, s] of Object.entries(summary)) updates[`summaries/${user.uid}/${month}`] = s;
    update(ref(db, HOUSEHOLD_PATH(householdId)), updates).catch(error => {
      lastPublished.current = '';
      console.error('Error publishing household summary:', error);
    });
  }, [db, user, householdId, household, expenses]);

  const create = useCallback(async (name: string) => {
    if (!db || !user) return;
    const id = newHouseholdId();
    await update(ref(db, HOUSEHOLD_PATH(id)), { name: name.trim().slice(0, 60), owner: user.uid, [`members/${user.uid}`]: { name: memberName } });
    await updateHouseholdId(id);
  }, [db, user, memberName, updateHouseholdId]);

  /** @throws Error when the code is wrong (no such household) or the account is not allowed */
  const join = useCallback(async (id: string) => {
    if (!db || !user) return;
    await update(ref(db, `${HOUSEHOLD_PATH(id.trim())}/members/${user.uid}`), { name: memberName });
    await updateHouseholdId(id.trim());
  }, [db, user, memberName, updateHouseholdId]);

  const leave = useCallback(async () => {
    if (!db || !user || !householdId) return;
    await update(ref(db, HOUSEHOLD_PATH(householdId)), { [`members/${user.uid}`]: null, [`summaries/${user.uid}`]: null });
    lastPublished.current = '';
    await updateHouseholdId(null);
  }, [db, user, householdId, updateHouseholdId]);

  /** Owner only (rules check it): removes another member and their totals */
  const removeMember = useCallback(async (uid: string) => {
    if (!db || !householdId) return;
    await update(ref(db, HOUSEHOLD_PATH(householdId)), { [`members/${uid}`]: null, [`summaries/${uid}`]: null });
  }, [db, householdId]);

  return { household, householdId, create, join, leave, removeMember };
};
