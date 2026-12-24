/**
 * Custom hook for managing expense state and filtering logic
 * Consolidates all expense-related state, computed values, and handlers
 */

import { useState, useMemo, useCallback, useRef } from 'react';
import type { Database } from 'firebase/database';
import type { User } from 'firebase/auth';
import type { Account, CategoryRule, Expense, FormState, FilterMode, AnnualTotal, ExchangeRates, Trip, ViewType } from '../types';
import { TAGS, PAGINATION_SIZE } from '../constants';
import { timestampToDate } from '../utils';
import { errorMessage } from '../utils/errors';
import { parseQuickEntry } from '../utils/quickAdd';
import { findTripIdForDate } from '../utils/trips';
import { compressImage } from '../utils/image';
import { parseTransactionEmail } from '../services/gmail/emailParser';
import { guessTag } from '../services/gmail/tagMapper';
import { getReceipt, updateExpensesInFirebase, deleteExpensesFromFirebase } from '../services/firebase/database';
import { spendFactor, hasTag, investedShare, incomeShare, buildSplits } from '../utils/money';
import { defaultStatsMonth } from '../utils/summary';
import { parseSearch, matchesSearch, hasDateFilter } from '../utils/search';
import { findPossibleDuplicate, matchCategoryRule, ruleForTagFix, entriesToRetag, matchesLast4 } from '../utils/transactions';
import type { AlertBalance } from '../utils/accounts';
import { extractAccountLast4 } from '../services/gmail/emailParser';

type ExpenseInput = Omit<Expense, 'id' | 'syncStatus'>;

const createEmptyForm = (currency: string, trips: Record<string, Trip>): FormState => {
  // Local date, not toISOString(): in India the UTC date is still "yesterday" until 05:30
  const date = new Date().toLocaleDateString('en-CA');
  return {
    amount: '',
    description: '',
    tag: TAGS[0],
    date,
    time: new Date().toTimeString().substring(0, 5),
    currency,
    type: 'debit',
    tripId: findTripIdForDate(trips, date),
    accountId: '',
    toAccountId: '',
    note: '',
    splits: [],
    person: '',
    personAmount: '',
  };
};


interface UseExpensesParams {
  expenses: Expense[];
  pendingExpenses: Expense[];
  setPendingExpenses: React.Dispatch<React.SetStateAction<Expense[]>>;
  currency: string;
  isOnline: boolean;
  isAuthenticated: boolean;
  db: Database | null;
  user: User | null;
  setLoading: React.Dispatch<React.SetStateAction<boolean>>;
  setView: React.Dispatch<React.SetStateAction<ViewType>>;
  saveAllExpensesToLocalStorage: (expenses: Expense[], pending: Expense[]) => void;
  addExpenseToFirebase: (db: Database, userId: string, expense: ExpenseInput, customId?: string, receipt?: string) => Promise<string>;
  updateExpenseInFirebase: (db: Database, userId: string, id: string, expense: ExpenseInput, receipt?: string | null) => Promise<void>;
  deleteExpenseFromFirebase: (db: Database, userId: string, id: string) => Promise<void>;
  showModal: (title: string, message: string, confirm?: boolean, onConfirm?: () => void, onCancel?: () => void) => void;
  exchangeRates: ExchangeRates | null;
  trips: Record<string, Trip>;
  accounts: Record<string, Account>;
  categoryRules: CategoryRule[];
  updateCategoryRules: (rules: CategoryRule[]) => Promise<void>;
  /** A new entry from a pasted alert with a balance ("Avl Bal") was saved */
  onAlertBalance?: (alert: AlertBalance) => void;
}

export const useExpenses = ({
  expenses,
  pendingExpenses,
  setPendingExpenses,
  currency,
  isOnline,
  isAuthenticated,
  db,
  user,
  setLoading,
  setView,
  saveAllExpensesToLocalStorage,
  addExpenseToFirebase,
  updateExpenseInFirebase,
  deleteExpenseFromFirebase,
  showModal,
  exchangeRates,
  trips,
  accounts,
  categoryRules,
  updateCategoryRules,
  onAlertBalance,
}: UseExpensesParams) => {
  // Filter states
  // Days 1-7 start on last month: its summary is the useful one
  const [filterYear, setFilterYear] = useState(() => defaultStatsMonth(new Date()).year);
  const [filterMonth, setFilterMonth] = useState(() => defaultStatsMonth(new Date()).month);
  const [filterMode, setFilterMode] = useState<FilterMode>('current');
  const [selectedMonths, setSelectedMonths] = useState<string[]>([
    `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`
  ]);
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [searchText, setSearchText] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  /** '' = all accounts */
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGINATION_SIZE);

  // Form state
  const [form, setForm] = useState<FormState>(() => createEmptyForm(currency, trips));
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  // undefined = keep current receipt, null = remove it, string = new compressed photo
  const [receiptDraft, setReceiptDraft] = useState<string | null | undefined>(undefined);
  const [receiptViewUrl, setReceiptViewUrl] = useState<string | null>(null);
  /**
   * Balance from the alert pasted into the form and the account its last 4 digits matched.
   * Applied when the new entry is saved with that account.
   */
  const pastedBalanceRef = useRef<{ balance: number; accountId: string } | undefined>(undefined);

  // Trips and the preferred currency load from Firebase after the form exists; a new expense should still get them
  const [tripsSeen, setTripsSeen] = useState(trips);
  if (tripsSeen !== trips) {
    setTripsSeen(trips);
    if (!editingExpenseId) setForm(prev => ({ ...prev, tripId: findTripIdForDate(trips, prev.date) }));
  }
  const [currencySeen, setCurrencySeen] = useState(currency);
  if (currencySeen !== currency) {
    setCurrencySeen(currency);
    if (!editingExpenseId) setForm(prev => (prev.amount ? prev : { ...prev, currency }));
  }

  // Computed: All expenses combined
  const allExpenses = useMemo(() => {
    return [...expenses, ...pendingExpenses].sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  }, [expenses, pendingExpenses]);

  // Computed: Entries that affect spending (expenses and refunds).
  // Every total, chart and budget uses this list and sums getSpendAmount (spendFactor).
  // Income, transfers and investments never count. Refunds subtract.
  const spendExpenses = useMemo(() => allExpenses.filter(e => spendFactor(e) !== 0), [allExpenses]);

  // Computed: Available tags
  const allAvailableTags = useMemo(() => {
    const customTags = new Set(allExpenses.flatMap(e => [e.tag, ...(e.splits || []).map(s => s.tag)]));
    const combined = new Set([...TAGS, ...Array.from(customTags)]);
    return Array.from(combined).sort();
  }, [allExpenses]);

  // Computed: Available months
  const availableMonths = useMemo(() => {
    const monthsSet = new Set<string>();
    allExpenses.forEach(expense => {
      const date = expense.timestamp;
      const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      monthsSet.add(monthKey);
    });
    return Array.from(monthsSet).sort().reverse();
  }, [allExpenses]);

  // Computed: Available years
  const availableYears = useMemo(() => {
    const yearsSet = new Set(allExpenses.map(e => e.timestamp.getFullYear()));
    return Array.from(yearsSet).sort((a, b) => b - a);
  }, [allExpenses]);

  // Helper function to get amount in user's currency with live conversion
  const getAmountInCurrency = useCallback((expense: Expense): number => {
    if (currency === 'INR') {
      return expense.amountINR || expense.amount;
    } else if (currency === 'USD') {
      return expense.amountUSD || expense.amount;
    } else {
      // For other currencies, convert from USD using live rates
      if (expense.currency === currency) {
        return expense.amount;
      }
      // Convert USD to target currency
      if (exchangeRates && exchangeRates.rates[currency]) {
        return (expense.amountUSD || expense.amount) * exchangeRates.rates[currency];
      }
      // Fallback to USD amount if no rate available
      return expense.amountUSD || expense.amount;
    }
  }, [currency, exchangeRates]);

  // Computed: Parsed search ("swiggy last month", ">500")
  const searchQuery = useMemo(() => parseSearch(searchText.trim(), new Date()), [searchText]);

  // Computed: List view filtered expenses
  const listViewExpenses = useMemo(() => {
    let filtered = allExpenses;

    // Date filtering based on mode. Dates typed in the search override the period chips.
    if (hasDateFilter(searchQuery)) {
      // Search sets the dates
    } else if (filterMode === 'current') {
      const now = new Date();
      filtered = filtered.filter(e => {
        const expDate = e.timestamp;
        return expDate.getMonth() === now.getMonth() && expDate.getFullYear() === now.getFullYear();
      });
    } else if (filterMode === 'selected' && selectedMonths.length > 0) {
      filtered = filtered.filter(e => {
        const monthKey = `${e.timestamp.getFullYear()}-${String(e.timestamp.getMonth() + 1).padStart(2, '0')}`;
        return selectedMonths.includes(monthKey);
      });
    } else if (filterMode === 'custom' && customStartDate && customEndDate) {
      // Local midnight: a bare YYYY-MM-DD parses as UTC and shifts the range by the time zone offset
      const startDate = new Date(`${customStartDate}T00:00:00`);
      const endDate = new Date(`${customEndDate}T23:59:59.999`);
      filtered = filtered.filter(e => e.timestamp >= startDate && e.timestamp <= endDate);
    }

    // Search filtering: description, note, tags and account name
    if (searchText.trim()) {
      filtered = filtered.filter(e => matchesSearch(
        searchQuery,
        { amount: e.amount, convertedAmount: getAmountInCurrency(e), dateStr: e.dateStr },
        [e.description, e.note, e.tag, e.person, ...(e.splits || []).map(s => s.tag), e.accountId && accounts[e.accountId]?.name].filter(Boolean).join(' ').toLowerCase()
      ));
    }

    // Tag filtering
    if (selectedTags.length > 0) {
      filtered = filtered.filter(e => selectedTags.some(tag => hasTag(e, tag)));
    }

    // Account filtering: money out of the account, and transfers into it
    if (selectedAccountId) {
      filtered = filtered.filter(e => e.accountId === selectedAccountId || (e.type === 'transfer' && e.toAccountId === selectedAccountId));
    }

    return filtered;
  }, [allExpenses, filterMode, selectedMonths, customStartDate, customEndDate, searchText, searchQuery, selectedTags, selectedAccountId, accounts, getAmountInCurrency]);


  /** Signed contribution to spending: refunds negative, income/transfers/investments 0 */
  const getSpendAmount = useCallback((expense: Expense) => spendFactor(expense) * getAmountInCurrency(expense), [getAmountInCurrency]);

  // Computed: List view totals (spend and income kept apart)
  const { listViewTotal, listViewIncome } = useMemo(() => {
    let spend = 0;
    let income = 0;
    for (const expense of listViewExpenses) {
      if (expense.type === 'credit') income += incomeShare(expense) * getAmountInCurrency(expense);
      else spend += getSpendAmount(expense);
    }
    return { listViewTotal: spend, listViewIncome: income };
  }, [listViewExpenses, getAmountInCurrency, getSpendAmount]);

  // Computed: Stats view month. The list shows every entry. The totals split into cash flow.
  const { filteredExpenses, monthlyTotal, monthlyIncome, monthlyInvested, prevMonthTotal } = useMemo(() => {
    const inMonth = (expense: Expense, year: number, month: number) =>
      expense.timestamp.getMonth() === month && expense.timestamp.getFullYear() === year;
    const sum = (list: Expense[], amountOf: (e: Expense) => number) => list.reduce((total, expense) => total + amountOf(expense), 0);

    const filtered = allExpenses.filter(expense => inMonth(expense, filterYear, filterMonth));
    const prev = new Date(filterYear, filterMonth - 1, 1);

    return {
      filteredExpenses: filtered,
      monthlyTotal: sum(filtered, getSpendAmount),
      monthlyIncome: sum(filtered, e => incomeShare(e) * getAmountInCurrency(e)),
      monthlyInvested: sum(filtered, e => investedShare(e) * getAmountInCurrency(e)),
      prevMonthTotal: sum(spendExpenses.filter(e => inMonth(e, prev.getFullYear(), prev.getMonth())), getSpendAmount),
    };
  }, [allExpenses, spendExpenses, filterMonth, filterYear, getAmountInCurrency, getSpendAmount]);

  // Computed: Annual totals
  const annualTotals = useMemo<AnnualTotal[]>(() => {
    const totals: { [key: number]: AnnualTotal } = {};
    const currentYearExpenses = spendExpenses.filter(e => timestampToDate(e.timestamp).getFullYear() === filterYear);

    for (let i = 0; i < 12; i++) {
      totals[i] = {
        total: 0,
        count: 0,
        monthName: new Date(filterYear, i).toLocaleString('en-US', { month: 'short' })
      };
    }

    currentYearExpenses.forEach(expense => {
      const month = timestampToDate(expense.timestamp).getMonth();
      totals[month].total += getSpendAmount(expense);
      totals[month].count += 1;
    });

    return Object.values(totals);
  }, [spendExpenses, filterYear, getSpendAmount]);

  // Computed: Filter date string
  const filterDateString = useMemo(() => {
    const currentFilterDate = new Date(filterYear, filterMonth);
    return currentFilterDate.toLocaleString('en-US', { month: 'long', year: 'numeric' });
  }, [filterYear, filterMonth]);

  // Handlers: Navigation
  const handlePrevMonth = useCallback(() => {
    const newDate = new Date(filterYear, filterMonth - 1, 1);
    setFilterMonth(newDate.getMonth());
    setFilterYear(newDate.getFullYear());
  }, [filterYear, filterMonth]);

  const handleNextMonth = useCallback(() => {
    const newDate = new Date(filterYear, filterMonth + 1, 1);
    setFilterMonth(newDate.getMonth());
    setFilterYear(newDate.getFullYear());
  }, [filterYear, filterMonth]);

  const handlePrevYear = useCallback(() => setFilterYear(prev => prev - 1), []);
  const handleNextYear = useCallback(() => setFilterYear(prev => prev + 1), []);

  // Handlers: Filter toggles
  const toggleMonthSelection = useCallback((monthKey: string) => {
    setSelectedMonths(prev =>
      prev.includes(monthKey)
        ? prev.filter(m => m !== monthKey)
        : [...prev, monthKey]
    );
  }, []);

  const toggleTagSelection = useCallback((tag: string) => {
    setSelectedTags(prev =>
      prev.includes(tag)
        ? prev.filter(t => t !== tag)
        : [...prev, tag]
    );
  }, []);

  // Handlers: Form
  const handleFormChange = useCallback((e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setForm(prev => ({
      ...prev,
      [name]: value,
      // New expenses follow the trip covering their date; edits keep what was saved
      ...(name === 'date' && !editingExpenseId ? { tripId: findTripIdForDate(trips, value) } : {}),
    }));
  }, [editingExpenseId, trips]);

  const prefillForm = useCallback((values: Partial<FormState>) => {
    setForm(prev => ({ ...prev, ...values }));
  }, []);

  /** "450 swiggy" → amount, description and a tag guess (the user's rules first) */
  const applyQuickEntry = useCallback((text: string) => {
    const { amount, description } = parseQuickEntry(text);
    const rule = matchCategoryRule(description, categoryRules);
    const tag = rule?.tag || guessTag(description, allExpenses);
    setForm(prev => ({ ...prev, amount, description, ...(tag ? { tag } : {}), ...(rule?.type ? { type: rule.type } : {}) }));
  }, [allExpenses, categoryRules]);

  /**
   * Fills the form from a bank SMS / alert text using the Gmail parser
   * @returns false when no amount could be found
   */
  const applySmsText = useCallback((text: string): boolean => {
    const parsed = parseTransactionEmail({ id: 'clipboard', subject: text, body: text, date: Date.now() });
    pastedBalanceRef.current = undefined;
    if (!parsed) return false;
    const rule = matchCategoryRule(`${parsed.merchantName || ''} ${parsed.description}`, categoryRules);
    const tag = rule?.tag || guessTag(parsed.description, allExpenses) || parsed.suggestedTag;
    const last4 = extractAccountLast4(text.slice(0, 4000)); // bounded like the parser
    const accountId = Object.entries(accounts).find(([, a]) => !a.closed && matchesLast4(a.last4, last4))?.[0];
    // Without a matched account, the balance belongs to no account the form can hold
    if (accountId && parsed.balanceAfter !== undefined) pastedBalanceRef.current = { balance: parsed.balanceAfter, accountId };
    setForm(prev => ({
      ...prev,
      amount: String(parsed.amount),
      description: rule?.description || parsed.description,
      currency: parsed.currency,
      type: rule?.type || parsed.transactionType,
      tag,
      ...(accountId ? { accountId } : {}),
    }));
    return true;
  }, [allExpenses, categoryRules, accounts]);

  const handleReceiptFile = useCallback(async (file: File) => {
    try {
      setReceiptDraft(await compressImage(file));
    } catch (error) {
      showModal('Receipt Error', (error as Error).message);
    }
  }, [showModal]);

  const removeReceipt = useCallback(() => setReceiptDraft(null), []);

  const handleViewReceipt = useCallback(async (id: string) => {
    if (!db || !user) return;
    try {
      const url = await getReceipt(db, user.uid, id);
      if (url) setReceiptViewUrl(url);
      else showModal('Receipt', 'No receipt found for this expense.');
    } catch (error) {
      showModal('Receipt Error', `Could not load the receipt: ${(error as Error).message}`);
    }
  }, [db, user, showModal]);

  const closeReceiptView = useCallback(() => setReceiptViewUrl(null), []);

  const handleFormClose = useCallback(() => {
    setForm(createEmptyForm(currency, trips));
    setEditingExpenseId(null);
    setReceiptDraft(undefined);
    pastedBalanceRef.current = undefined;
    setView('list');
  }, [currency, trips, setView]);

  /**
   * Saves many changed entries at once (bulk retag, linking entries to a new account).
   * Local entries update in place. Synced entries go to Firebase in one atomic write.
   * @throws Error when synced entries change but the user is signed out or offline
   */
  const updateExpenses = useCallback(async (changed: Expense[]) => {
    const local = new Map(changed.filter(e => e.syncStatus === 'pending').map(e => [e.id, e]));
    const synced = changed.filter(e => e.syncStatus !== 'pending');
    if (synced.length > 0) {
      if (!db || !user) throw new Error('Sign in to change synced entries.');
      // RTDB keeps offline writes in memory only, so a closed app would lose them
      if (!isOnline) throw new Error('Cannot change synced entries while offline. Try again when online.');
      await updateExpensesInFirebase(db, user.uid, synced);
    }
    if (local.size > 0) {
      setPendingExpenses(prev => {
        const next = prev.map(e => local.get(e.id) || e);
        saveAllExpensesToLocalStorage(expenses, next);
        return next;
      });
    }
  }, [db, user, isOnline, expenses, setPendingExpenses, saveAllExpensesToLocalStorage]);

  /**
   * Deletes many entries at once (bulk edit). Synced entries go in one atomic Firebase write.
   * @throws Error when synced entries are in the list but the user is signed out
   */
  const deleteExpenses = useCallback(async (list: Expense[]) => {
    const local = new Set(list.filter(e => e.syncStatus === 'pending').map(e => e.id));
    const synced = list.filter(e => e.syncStatus !== 'pending').map(e => e.id);
    if (synced.length > 0) {
      if (!db || !user) throw new Error('Sign in to delete synced entries.');
      await deleteExpensesFromFirebase(db, user.uid, synced);
    }
    if (local.size > 0) {
      setPendingExpenses(prev => {
        const next = prev.filter(e => !local.has(e.id));
        saveAllExpensesToLocalStorage(expenses, next);
        return next;
      });
    }
  }, [db, user, expenses, setPendingExpenses, saveAllExpensesToLocalStorage]);

  /**
   * After a tag fix: offer a category rule for this description, then offer to retag past entries
   * with the same description. Each modal opens after the last one closes.
   */
  const offerTagRule = useCallback((expense: Expense) => {
    const fix = ruleForTagFix(expense.description, expense.tag, categoryRules);
    const retag = entriesToRetag(allExpenses, expense);
    const fail = (error: Error) => showModal('Error', `Could not save: ${error.message}`);
    const offerRetag = () => {
      if (retag.length === 0) return;
      setTimeout(() => showModal(
        'Retag Past Entries?',
        `${retag.length} other "${expense.description}" ${retag.length === 1 ? 'entry has' : 'entries have'} a different tag. Tag ${retag.length === 1 ? 'it' : 'them'} ${expense.tag}?`,
        true,
        () => { updateExpenses(retag.map(e => ({ ...e, tag: expense.tag }))).catch(fail); }
      ), 0);
    };
    if (!fix) return offerRetag();
    showModal(
      'Always Tag Like This?',
      `Tag new entries that contain "${fix.rule.match}" as ${fix.rule.tag}? You can change rules in Settings.`,
      true,
      () => { updateCategoryRules(fix.rules).catch(fail); offerRetag(); },
      offerRetag
    );
  }, [categoryRules, allExpenses, showModal, updateExpenses, updateCategoryRules]);

  // Handlers: Add/Edit expense
  const saveExpense = useCallback(async () => {
    const { amount, description, tag, date, time, currency: formCurrency, type, tripId, accountId, toAccountId, note } = form;
    const amountFloat = parseFloat(amount);
    const currentUserId = user?.uid || 'offline-user';
    const splits = type === 'transfer' ? undefined : buildSplits(tag, amountFloat, form.splits) as Expense['splits'];
    // A pasted alert has no reliable time. The balance is as of the date and time saved on the entry.
    const pastedBalance = editingExpenseId ? undefined : pastedBalanceRef.current;

    try {
      setLoading(true);
      const dateTime = new Date(`${date}T${time}:00`);

      // Fetch exchange rates for conversion
      const { getExchangeRates, convertToBaseAmounts } = await import('../services/exchangeRate');
      let rates;
      try {
        rates = await getExchangeRates('creation');
      } catch (rateError) {
        showModal(
          "Exchange Rate Error",
          `Unable to fetch exchange rates: ${errorMessage(rateError)}\n\nPlease check your internet connection and try again.`
        );
        setLoading(false);
        return;
      }

      // Calculate base amounts
      const { amountINR, amountUSD } = convertToBaseAmounts(
        amountFloat,
        formCurrency || currency,
        rates
      );

      // Fields the form owns. undefined clears an optional field (the serializer omits it).
      const fields = {
        amount: amountFloat,
        currency: formCurrency || currency,
        amountINR,
        amountUSD,
        description: description.trim(),
        tag,
        timestamp: dateTime,
        dateStr: date,
        timeStr: time,
        type: type === 'debit' ? undefined : type,
        tripId: tripId || undefined,
        accountId: accountId || undefined,
        toAccountId: type === 'transfer' && toAccountId ? toAccountId : undefined,
        note: note.trim() || undefined,
        splits,
        // Refunds and transfers ignore the person (the serializer drops it too)
        person: type === 'debit' || type === 'credit' ? form.person.trim().slice(0, 60) || undefined : undefined,
        personAmount: (type === 'debit' || type === 'credit') && form.person.trim() && parseFloat(form.personAmount) > 0 ? parseFloat(form.personAmount) : undefined,
      };

      // EDITING MODE
      if (editingExpenseId) {
        const existingExpense = allExpenses.find(e => e.id === editingExpenseId);
        if (!existingExpense) {
          showModal("Error", "Expense not found.");
          setLoading(false);
          return;
        }

        const updatedExpense: Expense = { ...existingExpense, ...fields };

        if (existingExpense.syncStatus === 'synced' && isOnline && db && user) {
          const { id, syncStatus, ...expenseData } = updatedExpense;
          await updateExpenseInFirebase(db, user.uid, editingExpenseId, expenseData, receiptDraft);
        } else {
          setPendingExpenses(prev => {
            const newPending = prev.map(e => e.id === editingExpenseId ? updatedExpense : e);
            saveAllExpensesToLocalStorage(expenses, newPending);
            return newPending;
          });
        }

        handleFormClose();
        setLoading(false);
        if (existingExpense.tag !== updatedExpense.tag) offerTagRule(updatedExpense);
        return;
      }

      // ADD NEW EXPENSE
      const newExpense: Expense = {
        id: `local-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        userId: currentUserId,
        ...fields,
        syncStatus: 'pending',
      };

      if (isOnline && isAuthenticated && db && user) {
        try {
          const { id, syncStatus, ...expenseData } = newExpense;
          await addExpenseToFirebase(db, user.uid, expenseData, undefined, receiptDraft || undefined);
          handleFormClose();
        } catch (firebaseError) {
          console.error("Firebase error:", firebaseError);

          if ((firebaseError as { code?: string }).code === 'PERMISSION_DENIED') {
            setPendingExpenses(prev => {
              const newPending = [newExpense, ...prev];
              saveAllExpensesToLocalStorage(expenses, newPending);
              return newPending;
            });
            handleFormClose();

            showModal(
              "Saved Locally",
              "⚠️ Firebase permission denied. Your expense was saved locally and will sync when you fix Firebase security rules.\n\nUpdate your Firebase Realtime Database rules from firebase-rules.json in the repository."
            );
          } else {
            throw firebaseError;
          }
        }
      } else {
        setPendingExpenses(prev => {
          const newPending = [newExpense, ...prev];
          saveAllExpensesToLocalStorage(expenses, newPending);
          return newPending;
        });
        handleFormClose();
        if (receiptDraft) {
          showModal('Receipt Not Saved', 'Receipts need you to be online and signed in. The expense was saved without it.');
        }
      }
      if (pastedBalance && pastedBalance.accountId === accountId) {
        onAlertBalance?.({ accountId, balance: pastedBalance.balance, currency: formCurrency || currency, dateStr: date, timeStr: time });
      }
    } catch (error) {
      console.error("Error adding/updating expense:", error);
      showModal("Error", `Failed to save expense: ${errorMessage(error)}`);
    } finally {
      setLoading(false);
    }
  }, [
    form,
    editingExpenseId,
    receiptDraft,
    allExpenses,
    currency,
    isOnline,
    isAuthenticated,
    db,
    user,
    expenses,
    setPendingExpenses,
    setLoading,
    showModal,
    handleFormClose,
    saveAllExpensesToLocalStorage,
    addExpenseToFirebase,
    updateExpenseInFirebase,
    offerTagRule,
    onAlertBalance,
  ]);


  const handleAddExpense = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    const { amount, description, tag, date, time, type, accountId, toAccountId } = form;
    const amountFloat = parseFloat(amount);

    if (isNaN(amountFloat) || amountFloat <= 0 || !description || !date || !time) {
      showModal("Invalid Input", "Please ensure the amount is positive and all fields are filled.");
      return;
    }
    if (type === 'transfer' && accountId && accountId === toAccountId) {
      showModal("Invalid Transfer", "Pick two different accounts.");
      return;
    }
    const splits = type === 'transfer' ? undefined : buildSplits(tag, amountFloat, form.splits);
    if (typeof splits === 'string') {
      showModal("Invalid Split", splits);
      return;
    }
    if (form.person.trim() && parseFloat(form.personAmount) > amountFloat) {
      showModal("Invalid Amount", "The person's part cannot be more than the amount.");
      return;
    }

    // Catches an entry typed by hand after an SMS/Gmail import already logged the same payment
    const duplicate = editingExpenseId ? undefined : findPossibleDuplicate(amountFloat, new Date(`${date}T${time}:00`).getTime(), allExpenses);
    if (duplicate) {
      showModal(
        'Possible Duplicate',
        `"${duplicate.description}" on ${duplicate.dateStr} has the same amount. Save this one anyway?`,
        true,
        () => { saveExpense(); }
      );
      return;
    }
    return saveExpense();
  }, [form, editingExpenseId, allExpenses, showModal, saveExpense]);

  // Handlers: Edit expense
  const handleEditExpense = useCallback((id: string) => {
    const expense = allExpenses.find(e => e.id === id);
    if (!expense) return;

    const isDeleteDisabled = expense.syncStatus === 'synced' && !isOnline;
    if (isDeleteDisabled) {
      showModal("Offline Warning", "Cannot edit a synced item while offline. Please try again when online.");
      return;
    }

    setForm({
      amount: expense.amount.toString(),
      description: expense.description,
      tag: expense.tag,
      date: expense.dateStr,
      time: expense.timeStr,
      currency: expense.currency,
      type: expense.type || 'debit',
      tripId: expense.tripId || '',
      accountId: expense.accountId || '',
      toAccountId: expense.toAccountId || '',
      note: expense.note || '',
      // The main tag's part is whatever the others leave
      splits: (expense.splits || []).filter(s => s.tag !== expense.tag).map(s => ({ tag: s.tag, amount: String(s.amount) })),
      person: expense.person || '',
      personAmount: expense.personAmount !== undefined ? String(expense.personAmount) : '',
    });
    setEditingExpenseId(id);
    setReceiptDraft(undefined);
    setView('add');
  }, [allExpenses, isOnline, setView, showModal]);

  // Handlers: Delete expense
  /** @param onDeleted - Runs after the delete succeeds (the edit screen closes itself with it) */
  const handleDeleteExpense = useCallback(async (id: string, onDeleted?: () => void) => {
    if (!id) return;

    const expense = allExpenses.find(e => e.id === id);
    if (!expense) return;

    if (expense.syncStatus === 'pending') {
      showModal(
        "Confirm Local Deletion",
        "Are you sure you want to delete this pending expense? It has not been synced to the cloud.",
        true,
        () => {
          setPendingExpenses(prev => {
            const newPending = prev.filter(e => e.id !== id);
            saveAllExpensesToLocalStorage(expenses, newPending);
            return newPending;
          });
          onDeleted?.();
        }
      );
      return;
    }

    // Cloud Delete
    showModal(
      "Confirm Cloud Deletion",
      "Are you sure you want to delete this expense from the cloud?",
      true,
      async () => {
        try {
          setLoading(true);
          if (!isOnline) {
            showModal("Offline Warning", "Cannot delete a synced item while offline. Please try again when online.");
            setLoading(false);
            return;
          }
          if (!db || !user) throw new Error('Sign in to delete a synced expense.');
          await deleteExpenseFromFirebase(db, user.uid, id);
          onDeleted?.();
        } catch (error) {
          console.error("Error deleting expense:", error);
          showModal("Delete Error", `Failed to delete expense: ${errorMessage(error)}`);
        } finally {
          setLoading(false);
        }
      }
    );
  }, [
    allExpenses,
    isOnline,
    db,
    user,
    expenses,
    setPendingExpenses,
    setLoading,
    showModal,
    saveAllExpensesToLocalStorage,
    deleteExpenseFromFirebase,
  ]);

  return {
    // State
    form,
    editingExpenseId,
    receiptDraft,
    receiptViewUrl,
    filterYear,
    setFilterYear,
    filterMonth,
    setFilterMonth,
    filterMode,
    setFilterMode,
    selectedMonths,
    customStartDate,
    setCustomStartDate,
    customEndDate,
    setCustomEndDate,
    searchText,
    setSearchText,
    selectedTags,
    setSelectedTags,
    selectedAccountId,
    setSelectedAccountId,
    updateExpenses,
    deleteExpenses,
    visibleCount,
    setVisibleCount,

    // Computed values
    allExpenses,
    spendExpenses,
    allAvailableTags,
    availableMonths,
    availableYears,
    listViewExpenses,
    listViewTotal,
    listViewIncome,
    /** Dates typed in the search ("last month"), which replace the period chips */
    searchRange: searchQuery.from ? { from: searchQuery.from, to: searchQuery.to! } : null,
    filteredExpenses,
    monthlyTotal,
    monthlyIncome,
    monthlyInvested,
    prevMonthTotal,
    annualTotals,
    filterDateString,

    // Handlers
    handleFormChange,
    handleFormClose,
    prefillForm,
    applyQuickEntry,
    applySmsText,
    handleReceiptFile,
    removeReceipt,
    handleViewReceipt,
    closeReceiptView,
    handleAddExpense,
    handleEditExpense,
    handleDeleteExpense,
    toggleMonthSelection,
    toggleTagSelection,
    handlePrevMonth,
    handleNextMonth,
    handlePrevYear,
    handleNextYear,
  };
};
