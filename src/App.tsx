/**
 * Main App Component - Refactored
 * Orchestrates state management and renders appropriate views
 */

import { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react';
import { PlusCircle, DollarSign, Calendar, Settings, Cloud, Wallet } from 'lucide-react';

// Types
import type { Database } from 'firebase/database';
import type { Auth, User } from 'firebase/auth';
import type { Account, Expense, FormState, ViewType } from './types';
import type { ParsedTransaction } from './types/gmail';

// Constants
import { LOCAL_STORAGE_KEY, DISMISSED_SUGGESTIONS_KEY, DISMISSED_ACCOUNTS_KEY } from './constants';

// Hooks
import { useSettings, useOnlineStatus, useExpenses, useExchangeRate, useGmailSync, useRecurring, useSmsInbox } from './hooks';
import { useHousehold } from './hooks/useHousehold';
import { useAppLock, isAppLockSupported } from './hooks/useAppLock';

// Services
import {
  isFirebaseConfigured,
  initializeFirebaseApp,
  getFirebaseAuth,
  getFirebaseDatabase,
  setupAuthStateListener,
  signInWithGoogle as firebaseSignIn,
  handleSignOut as firebaseSignOut,
  subscribeToExpenses,
  addExpenseToFirebase,
  updateExpenseInFirebase,
  deleteExpenseFromFirebase,
  syncPendingExpensesToFirebase as serviceSyncPending,
  syncRestoredCsvToFirebase as serviceSyncCsvToFirebase,
  exportUserBackup,
  restoreUserBackup,
  deleteAllExpensesFromFirebase,
  // migrateExpensesToDefaultCurrency,
  // migrateExpensesToBaseAmounts,
} from './services/firebase';
import { loadExpensesFromLocalStorage, saveAllExpensesToLocalStorage } from './services/localStorage';
import { convertToCsv, parseCsv } from './services/csv';
import { getExchangeRates, convertToBaseAmounts } from './services/exchangeRate';

// Utils
import { showModal } from './utils';
import { errorMessage } from './utils/errors';
import { saveFile, pickTextFile } from './utils/files';
import { markPossibleDuplicates, applyMerchantAliases, learnMerchantAliases, applyCategoryRules, applyAccounts, applyTransferHints, matchesLast4 } from './utils/transactions';
import { detectRecurring } from './utils/subscriptions';
import { parseStatementCsv } from './utils/statement';
import { callScript } from './utils/netWorth';
import { INVESTMENT_TAG } from './utils/money';
import { suggestAccounts, entriesForLast4, applyAlertBalances, type AccountSuggestion, type AlertBalance } from './utils/accounts';
import { guessTag } from './services/gmail/tagMapper';
import { findTripIdForDate } from './utils/trips';

// Views
import { AuthView } from './views/AuthView';
import { AddExpenseView } from './views/AddExpenseView';
import { ListView } from './views/ListView';
import { SettingsView } from './views/SettingsView';
import { MoneyView } from './views/MoneyView';

// Components
import { PWAInstallPrompt } from './components/PWAInstallPrompt';
import { DonationPrompt } from './components/common/DonationPrompt';
import { LoadingSpinner } from './components/common/LoadingSpinner';
import { TransactionReviewModal } from './components/gmail/TransactionReviewModal';
import { ReceiptViewer } from './components/common/ReceiptViewer';
import { AppLockScreen } from './components/common/AppLockScreen';

// Stats pulls in Recharts, the largest dependency, so it loads as its own chunk.
const loadStatsView = () => import('./views/StatsView');
const StatsView = lazy(() => loadStatsView().then((m) => ({ default: m.StatsView })));

const NO_TRANSACTIONS: ParsedTransaction[] = [];

const App = () => {
  const isOnline = useOnlineStatus();

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [pendingExpenses, setPendingExpenses] = useState<Expense[]>([]);

  const [loading, setLoading] = useState(true);
  const [db, setDb] = useState<Database | null>(null);
  const [auth, setAuth] = useState<Auth | null>(null);

  const [restoredData, setRestoredData] = useState<Expense[] | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const isAuthenticated = !!user;

  // Settings hook - needs user, db, and isAuthenticated
  const {
    exportUrl,
    scriptToken,
    currency,
    budgets,
    trips,
    smsInboxToken,
    merchantAliases,
    theme,
    accounts,
    defaultAccountId,
    categoryRules,
    netWorth,
    householdId,
    updateAccounts,
    updateDefaultAccountId,
    updateCategoryRules,
    updateNetWorth,
    updateHouseholdId,
    updateExportUrl,
    updateScriptToken,
    resetSettings,
    updateCurrency,
    updateGmailSyncSettings,
    updateBudgets,
    updateTrips,
    updateTheme,
    rememberMerchantAliases,
  } = useSettings({
    user,
    db,
    isAuthenticated,
  });

  const [view, setView] = useState<ViewType>('list');

  // Views share one page scroll; start each screen at the top
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  // Fetch the stats chunk after first paint so the service worker caches it and Stats works offline
  useEffect(() => {
    const id = setTimeout(loadStatsView, 2000);
    return () => clearTimeout(id);
  }, []);

  /** Alert balances ("Avl Bal") set the account's opening balance when the alert is newer */
  const applyBalances = (alerts: AlertBalance[]) => {
    const next = applyAlertBalances(accounts, alerts);
    if (next) updateAccounts(next).catch((error: Error) => showModal('Accounts', `Could not save the balance: ${error.message}`));
  };

  // Fetch exchange rates for stats view (24-hour cache)
  const { rates: statsExchangeRates } = useExchangeRate('stats');

  // Use the custom expense management hook
  const {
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
    allExpenses,
    spendExpenses,
    allAvailableTags,
    availableMonths,
    availableYears,
    listViewExpenses,
    listViewTotal,
    listViewIncome,
    searchRange,
    filteredExpenses,
    monthlyTotal,
    monthlyIncome,
    monthlyInvested,
    prevMonthTotal,
    annualTotals,
    filterDateString,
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
  } = useExpenses({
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
    exchangeRates: statsExchangeRates,
    trips,
    accounts,
    categoryRules,
    updateCategoryRules,
    onAlertBalance: (alert) => applyBalances([alert]),
  });

  // Which import queue the review modal shows
  const [reviewSource, setReviewSource] = useState<'gmail' | 'sms' | 'statement' | null>(null);
  const [smsTransactions, setSmsTransactions] = useState<ParsedTransaction[]>([]);
  const [statementTransactions, setStatementTransactions] = useState<ParsedTransaction[]>([]);

  /** Every import goes through the same steps: rules, remembered payee names, account by last 4 digits, card bill payments, duplicates */
  const prepareImports = (transactions: ParsedTransaction[]) =>
    markPossibleDuplicates(
      applyTransferHints(applyAccounts(applyMerchantAliases(applyCategoryRules(transactions, categoryRules), merchantAliases), accounts), accounts),
      allExpenses
    );

  // Gmail sync hook
  const {
    isAuthenticated: isGmailAuthenticated,
    isGmailConnected,
    userEmail: gmailUserEmail,
    gmailSettings,
    syncStatus: gmailSyncStatus,
    syncError: gmailSyncError,
    parsedTransactions,
    handleSyncWithGmail,
    syncGmailTransactions,
    disconnectGmail,
    updateGmailSettings,
    setParsedTransactions,
  } = useGmailSync({
    auth,
    user,
    expenses: allExpenses,
    onTransactionsParsed: (transactions) => {
      setParsedTransactions(prepareImports(transactions));
      setReviewSource('gmail');
    },
  });

  const { rules: recurringRules, addRule, toggleRule, deleteRule } = useRecurring({ db, user, isOnline, showModal });

  const { household, create: createHousehold, join: joinHousehold, leave: leaveHousehold, removeMember: removeHouseholdMember } = useHousehold({
    db, user, householdId, updateHouseholdId, expenses,
  });

  const appLock = useAppLock();
  const [appLockSupported, setAppLockSupported] = useState(false);
  useEffect(() => { isAppLockSupported().then(setAppLockSupported); }, []);

  // Monthly payments without a recurring rule. "Not monthly" hides a suggestion on this device.
  const [dismissedSuggestions, setDismissedSuggestions] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(DISMISSED_SUGGESTIONS_KEY) || '[]'); } catch { return []; }
  });
  const recurringSuggestions = useMemo(
    () => (view === 'settings' && isAuthenticated ? detectRecurring(allExpenses, recurringRules, new Date(), dismissedSuggestions) : []),
    [view, isAuthenticated, allExpenses, recurringRules, dismissedSuggestions]
  );
  const dismissSuggestion = (key: string) => {
    const next = [...dismissedSuggestions, key];
    setDismissedSuggestions(next);
    localStorage.setItem(DISMISSED_SUGGESTIONS_KEY, JSON.stringify(next));
  };

  const {
    messages: smsMessages,
    inboxUrl: smsInboxUrl,
    enableInbox,
    disableInbox,
    deleteMessages: deleteSmsMessages,
    buildReviewTransactions: buildSmsReviewTransactions,
  } = useSmsInbox({ db, user, token: smsInboxToken, expenses: allExpenses });

  const openSmsReview = () => {
    setSmsTransactions(prepareImports(buildSmsReviewTransactions()));
    setReviewSource('sms');
  };

  const reviewTransactions = reviewSource === 'sms' ? smsTransactions : reviewSource === 'statement' ? statementTransactions : reviewSource === 'gmail' ? parsedTransactions : NO_TRANSACTIONS;

  const updateReviewTransaction = (index: number, updates: Partial<ParsedTransaction>) => {
    // Functional update: "Select all" calls this once per row in the same tick
    const update = (prev: ParsedTransaction[]) => prev.map((t, i) => (i === index ? { ...t, ...updates } : t));
    if (reviewSource === 'sms') setSmsTransactions(update);
    else if (reviewSource === 'statement') setStatementTransactions(update);
    else setParsedTransactions(update);
  };

  // "Not mine" hides an account suggestion on this device
  const [dismissedAccounts, setDismissedAccounts] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(DISMISSED_ACCOUNTS_KEY) || '[]'); } catch { return []; }
  });
  const dismissAccountSuggestion = (suggestion: AccountSuggestion) => {
    const next = [...dismissedAccounts, suggestion.last4];
    setDismissedAccounts(next);
    localStorage.setItem(DISMISSED_ACCOUNTS_KEY, JSON.stringify(next));
  };

  /** Accounts that alerts name but the user has not added: the open review batch plus stored hints */
  const accountSuggestions = useMemo(() => suggestAccounts([
    ...reviewTransactions.filter(t => !t.accountId && t.accountLast4).map(t => ({ last4: t.accountLast4!, bank: t.bank, card: t.cardAlert })),
    ...allExpenses.flatMap(e => (!e.accountId && e.accountHint ? [e.accountHint] : [])),
  ], accounts).filter(s => !dismissedAccounts.includes(s.last4)), [reviewTransactions, allExpenses, accounts, dismissedAccounts]);

  /** Stored entries that wait for an open account with these last 4 digits, linked to it */
  const hintedEntries = (next: Record<string, Account>) =>
    Object.entries(next).flatMap(([id, a]) => (a.last4 && !a.closed
      ? entriesForLast4(allExpenses, a.last4).map(e => ({ ...e, accountId: id, accountHint: undefined }))
      : []));
  const OFFLINE_LINK = 'Cannot link synced entries to an account while offline. Try again when online.';

  /**
   * Saves the accounts. Then links the review rows and the stored entries that name an account's last 4 digits.
   * Rejects before any write when offline and synced entries need the link: RTDB keeps offline writes in memory only.
   * Callers do not await: offline, RTDB queues the writes and the promises wait for the server.
   */
  const saveAccounts = (next: Record<string, Account>): Promise<void> => {
    const linked = hintedEntries(next);
    if (!isOnline && linked.some(e => e.syncStatus !== 'pending')) return Promise.reject(new Error(OFFLINE_LINK));
    reviewTransactions.forEach((t, index) => {
      const id = t.accountId || !t.accountLast4 ? undefined : Object.keys(next).find(k => !next[k].closed && matchesLast4(next[k].last4, t.accountLast4));
      if (id) updateReviewTransaction(index, { accountId: id });
    });
    if (linked.length) updateExpenses(linked).catch((error: Error) => showModal('Accounts', `Could not link entries: ${error.message}`));
    return updateAccounts(next);
  };

  /** Adds a suggested account through saveAccounts, which links its entries */
  const addSuggestedAccount = (suggestion: AccountSuggestion) => {
    let id = `a${suggestion.last4}`;
    while (accounts[id]) id += 'x';
    const account: Account = { name: suggestion.name, kind: suggestion.kind, currency, last4: suggestion.last4 };
    const next = { ...accounts, [id]: account };
    const linked = hintedEntries(next);
    if (!isOnline && linked.some(e => e.syncStatus !== 'pending')) return showModal('Offline', OFFLINE_LINK);
    saveAccounts(next).catch((error: Error) => showModal('Accounts', `Could not save: ${error.message}`));
    const n = linked.length;
    showModal('Account Added', `${account.name} added${n ? ` and linked to ${n} past ${n === 1 ? 'entry' : 'entries'}` : ''}. Rename it or set a balance in Settings.`);
  };

  /** Bank statement CSV into one account, through the same review screen */
  const importStatement = (accountId: string) => {
    pickTextFile('.csv,text/csv', (text) => {
      try {
        const rows = parseStatementCsv(text);
        if (rows.length === 0) {
          showModal('Statement Import', 'No transactions found in that file.');
          return;
        }
        const account = accounts[accountId];
        setStatementTransactions(prepareImports(rows.map(row => ({
          emailId: `${accountId}-${row.key}`,
          amount: row.amount,
          currency: account?.currency || currency,
          description: row.description,
          suggestedTag: guessTag(row.description, allExpenses) || 'Other',
          transactionType: row.type,
          timestamp: new Date(`${row.date}T12:00:00`).getTime(),
          rawEmailSubject: `${account?.name || ''} ${row.date}`,
          selected: true,
          source: 'statement' as const,
          accountId,
        }))));
        setReviewSource('statement');
      } catch (error) {
        showModal('Statement Import', (error as Error).message);
      }
    }, () => showModal('Statement Import', 'Could not read the file.'));
  };

  // Deep link for Siri / Shortcuts: #add?amount=450&desc=Swiggy&tag=Food&currency=INR
  // Read once at load, applied after auth settles (the auth listener resets the view to 'list').
  const deepLinkRef = useRef(window.location.hash);
  useEffect(() => {
    if (!authReady) return;
    const match = deepLinkRef.current.match(/^#add\??(.*)$/);
    deepLinkRef.current = '';
    if (!match) return;
    const params = new URLSearchParams(match[1]);
    const amount = params.get('amount') || '';
    const desc = params.get('desc') || '';
    applyQuickEntry(`${amount} ${desc}`);
    const extra: Partial<FormState> = {};
    if (params.get('tag')) extra.tag = params.get('tag')!;
    if (params.get('currency')) extra.currency = params.get('currency')!.toUpperCase();
    if (params.get('type') === 'income') extra.type = 'credit';
    prefillForm(extra);
    setView('add');
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, [authReady, applyQuickEntry, prefillForm]);

  // Refs for sync management
  const expensesRef = useRef(expenses);
  const pendingExpensesRef = useRef(pendingExpenses);
  const syncInProgressRef = useRef(false);

  useEffect(() => {
    expensesRef.current = expenses;
  }, [expenses]);

  useEffect(() => {
    pendingExpensesRef.current = pendingExpenses;
  }, [pendingExpenses]);

  // Load from localStorage on mount
  useEffect(() => {
    loadExpensesFromLocalStorage(setExpenses, setPendingExpenses);
  }, []);

  // Auth Functions
  const signInWithGoogle = useCallback(async () => {
    if (!auth) return;
    await firebaseSignIn(auth, setLoading);
  }, [auth]);

  /**
   * Removes this account's data from the device: localStorage (expenses, settings, Gmail keys, app lock)
   * and the state in memory. Sign-out and the app lock reset both use it, so the next user starts clean.
   */
  const disableAppLock = appLock.disable;
  const clearDeviceData = useCallback(() => {
    resetSettings();
    setExpenses([]);
    setPendingExpenses([]);
    setRestoredData(null);
    setDismissedSuggestions([]);
    setDismissedAccounts([]);
    disableAppLock();
  }, [resetSettings, disableAppLock]);

  const handleSignOut = useCallback(async () => {
    if (!auth) return;
    await firebaseSignOut(auth, () => {
      clearDeviceData();
      setUser(null);
      setView('auth');
    });
  }, [auth, clearDeviceData]);

  // Firebase Initialization
  useEffect(() => {
    const initFirebase = async () => {
      if (!isFirebaseConfigured()) {
        console.warn("Firebase config not fully configured. Running in local-only mode.");
        setLoading(false);
        setAuthReady(true);
        loadExpensesFromLocalStorage(setExpenses, setPendingExpenses);
        setView(localStorage.getItem(LOCAL_STORAGE_KEY) ? 'list' : 'auth');
        return;
      }

      try {
        const app = initializeFirebaseApp();
        const database = getFirebaseDatabase(app);
        const firebaseAuth = getFirebaseAuth(app);

        setDb(database);
        setAuth(firebaseAuth);

        const unsubscribe = setupAuthStateListener(firebaseAuth, (currentUser) => {
          if (currentUser) {
            setUser(currentUser);
            setView('list');
          } else {
            setUser(null);
            setLoading(false);
            loadExpensesFromLocalStorage(setExpenses, setPendingExpenses);
            const hasLocalData = localStorage.getItem(LOCAL_STORAGE_KEY);
            setView(hasLocalData ? 'list' : 'auth');
          }
          setAuthReady(true);
        });

        return () => unsubscribe();
      } catch (error) {
        console.error("Firebase initialization failed. Running in local-only mode.", error);
        setLoading(false);
        setAuthReady(true);
        loadExpensesFromLocalStorage(setExpenses, setPendingExpenses);
        setView(localStorage.getItem(LOCAL_STORAGE_KEY) ? 'list' : 'auth');
      }
    };
    initFirebase();
  }, []);

  // Sync pending expenses to Firebase
  const syncPendingExpensesToFirebase = async (dataToSync: Expense[], userId: string) => {
    if (!db || syncInProgressRef.current) return;
    syncInProgressRef.current = true;
    setLoading(true);

    await serviceSyncPending(
      db,
      userId,
      dataToSync,
      () => {
        setPendingExpenses([]);
        saveAllExpensesToLocalStorage(expensesRef.current, []);
        showModal('Sync Complete', `${dataToSync.length} offline items uploaded.`);
        setLoading(false);
        syncInProgressRef.current = false;
      },
      (error) => {
        console.error("Error during sync of pending data:", error);
        showModal('Sync Failed', `Failed to upload offline data: ${errorMessage(error)}.`);
        setLoading(false);
        syncInProgressRef.current = false;
      }
    );
  };

  // Auto-Sync Trigger
  useEffect(() => {
    if (isOnline && isAuthenticated && db && user && pendingExpensesRef.current.length > 0 && !syncInProgressRef.current) {
      console.log(`Auto-sync triggered: ${pendingExpensesRef.current.length} pending items.`);
      syncPendingExpensesToFirebase(pendingExpensesRef.current, user.uid);
    }
    // The sync function changes on every render; only a new connection or sign-in may start a sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, isAuthenticated, db, user]);

  // Real-time Database Listener
  useEffect(() => {
    if (!db || !user || !isOnline) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing to subscribe to, so clear the spinner
      setLoading(false);
      return;
    }

    setLoading(true);
    const unsubscribe = subscribeToExpenses(
      db,
      user.uid,
      (fetchedExpenses) => {
        setExpenses(fetchedExpenses);
        setLoading(false);
        saveAllExpensesToLocalStorage(fetchedExpenses, pendingExpensesRef.current);
      },
      () => {
        setLoading(false);
        if (isAuthenticated && isOnline) {
          showModal("Access Denied", "Could not load data. Check auth/rules.", false, () => handleSignOut());
        }
      }
    );

    return unsubscribe;
  }, [db, user, isOnline, isAuthenticated, handleSignOut]);

  // Migration: Set default currency for existing expenses
  // useEffect(() => {
  //   const runMigration = async () => {
  //     if (!db || !user || !isOnline || !isAuthenticated) {
  //       return;
  //     }

  //     const migrationKey = `migration_currency_${user.uid}`;
  //     const migrationCompleted = localStorage.getItem(migrationKey);

  //     if (migrationCompleted) {
  //       return; // Migration already completed for this user
  //     }

  //     try {
  //       console.log('Running currency migration for existing expenses...');
  //       const migratedCount = await migrateExpensesToDefaultCurrency(db, user.uid, 'INR');

  //       if (migratedCount > 0) {
  //         console.log(`Migration completed: ${migratedCount} expenses updated with INR currency`);
  //         showModal('Migration Complete', `${migratedCount} existing expenses have been updated with INR currency.`);
  //       }

  //       // Mark migration as completed
  //       localStorage.setItem(migrationKey, 'true');
  //     } catch (error) {
  //       console.error('Error during currency migration:', error);
  //     }
  //   };

  //   runMigration();
  // }, [db, user, isOnline, isAuthenticated]);

  // Migration: Add amountINR and amountUSD to existing expenses
  // useEffect(() => {
  //   const runBaseAmountsMigration = async () => {
  //     if (!db || !user || !isOnline || !isAuthenticated) {
  //       return;
  //     }

  //     const migrationKey = `migration_base_amounts_${user.uid}`;
  //     const migrationCompleted = localStorage.getItem(migrationKey);

  //     if (migrationCompleted) {
  //       return; // Migration already completed for this user
  //     }

  //     try {
  //       console.log('Running base amounts migration for existing expenses...');
  //       const { getExchangeRates } = await import('./services/exchangeRate');
  //       const rates = await getExchangeRates('stats');
  //       const migratedCount = await migrateExpensesToBaseAmounts(db, user.uid, rates);

  //       if (migratedCount > 0) {
  //         console.log(`Base amounts migration completed: ${migratedCount} expenses updated`);
  //         showModal('Migration Complete', `${migratedCount} expenses have been updated with INR and USD amounts.`);
  //       }

  //       // Mark migration as completed
  //       localStorage.setItem(migrationKey, 'true');
  //     } catch (error) {
  //       console.error('Error during base amounts migration:', error);
  //     }
  //   };

  //   runBaseAmountsMigration();
  // }, [db, user, isOnline, isAuthenticated]);

  // CSV Functions
  const syncRestoredCsvToFirebase = async (dataToSync: Expense[], userId: string) => {
    if (!db || !user) return;
    showModal(
      'Confirm CSV Import',
      `This will attempt to upload ${dataToSync.length} records from the CSV file. IDs will be used to prevent duplicates if they match existing records.`,
      true,
      async () => {
        setLoading(true);
        await serviceSyncCsvToFirebase(
          db,
          userId,
          dataToSync,
          expenses,
          (count: number) => {
            setRestoredData(null);
            showModal('Import Complete', `${count} records processed and synchronized with the cloud.`);
            setLoading(false);
          },
          (error) => {
            console.error("Error during CSV import sync:", error);
            showModal('Import Failed', `Failed to complete synchronization: ${errorMessage(error)}.`);
            setLoading(false);
          }
        );
      }
    );
  };

  const downloadCsv = () => {
    if (allExpenses.length === 0) {
      showModal("No Data", "There are no expenses to backup.");
      return;
    }
    const csvContent = convertToCsv(allExpenses);
    const fileName = `moneytrack_backup_${new Date().toISOString().substring(0, 10)}.csv`;
    const file = new File([csvContent], fileName, { type: 'text/csv' });

    saveFile(file)
      .then((saved) => saved && showModal('Backup Successful', `${allExpenses.length} expenses saved as CSV.`))
      .catch((error: Error) => showModal('Backup Failed', `Could not save the CSV: ${error.message}`));
  };

  const downloadFullBackup = async () => {
    if (!db || !user) return;
    if (pendingExpenses.length > 0) {
      showModal('Sync First', `${pendingExpenses.length} expenses have not synced to the cloud yet. Go online, let them sync, then back up.`);
      return;
    }
    try {
      setLoading(true);
      const backup = await exportUserBackup(db, user.uid);
      setLoading(false);
      const fileName = `moneytrack_full_backup_${new Date().toISOString().substring(0, 10)}.json`;
      const saved = await saveFile(new File([JSON.stringify(backup)], fileName, { type: 'application/json' }));
      if (saved) {
        showModal('Backup Successful', `${Object.keys(backup.expenses).length} expenses, ${Object.keys(backup.recurring).length} recurring rules and your settings were saved. Receipt photos are not included.`);
      }
    } catch (error) {
      setLoading(false);
      showModal('Backup Failed', `Could not create the backup: ${(error as Error).message}`);
    }
  };

  const restoreFullBackup = () => {
    if (!db || !user) return;
    pickTextFile('.json,application/json', (text) => {
      let backup: unknown;
      try {
        backup = JSON.parse(text);
      } catch {
        showModal('Restore Failed', 'The selected file is not a valid backup file.');
        return;
      }
      showModal(
        'Restore Full Backup',
        'This restores expenses, recurring rules and settings from the file. Records with the same id are overwritten with the backup version. Nothing is deleted.',
        true,
        async () => {
          try {
            setLoading(true);
            const counts = await restoreUserBackup(db, user.uid, backup, expenses);
            showModal('Restore Complete', `${counts.expenses} expenses and ${counts.recurring} recurring rules restored.`);
          } catch (error) {
            showModal('Restore Failed', (error as Error).message);
          } finally {
            setLoading(false);
          }
        }
      );
    }, () => showModal('Restore Failed', 'Could not read the file.'));
  };

  const exportToGoogleSheets = async () => {
    if (!exportUrl || exportUrl.trim() === '') {
      showModal('Configuration Required', 'Please set your Google Sheets Web App URL in the settings first.');
      return;
    }

    if (allExpenses.length === 0) {
      showModal('No Data', 'There are no expenses to export.');
      return;
    }

    try {
      setLoading(true);

      // Prepare data for Google Sheets
      const data = allExpenses.map(expense => ({
        id: expense.id,
        userId: expense.userId,
        amount: expense.amount,
        amountINR: expense.amountINR,
        amountUSD: expense.amountUSD,
        currency: expense.currency,
        description: expense.description,
        tag: expense.tag,
        timestamp: expense.timestamp.toISOString(),
        dateStr: expense.dateStr,
        timeStr: expense.timeStr,
        syncStatus: expense.syncStatus,
        // Only 'Expense' rows add to spending. 'Refund' rows subtract.
        type: ({ credit: 'Income', refund: 'Refund', transfer: 'Transfer' } as Record<string, string>)[expense.type || ''] || (expense.tag === INVESTMENT_TAG ? 'Investment' : 'Expense'),
        // Names, not ids: a deleted trip/account exports as blank
        trip: (expense.tripId && trips[expense.tripId]?.name) || '',
        account: (expense.accountId && accounts[expense.accountId]?.name) || '',
        note: expense.note || '',
      }));

      // Readable POST (see callScript): the app sees a wrong token or URL and shows the script's message
      const result = await callScript(exportUrl, scriptToken, { action: 'export', expenses: data });
      showModal('Export Complete', String(result.message || `Sent ${allExpenses.length} expenses to Google Sheets.`));
    } catch (error) {
      console.error('Error exporting to Google Sheets:', error);
      showModal('Export Failed', `Could not export to Google Sheets: ${(error as Error).message}`);
    } finally {
      setLoading(false);
    }
  };

  const parseCsvAndRestore = () => {
    pickTextFile('.csv', (csvContent) => {
      try {
        const parsedData = parseCsv(csvContent);

        if (parsedData.length === 0) {
          showModal('Restore Failed', 'The selected file contained no valid expense records.');
          setRestoredData(null);
          return;
        }

        setRestoredData(parsedData);
        showModal('Backup Loaded', `${parsedData.length} records loaded from CSV. Go to Settings > Cloud & Data Sync to import them.`);
        setView('settings');

      } catch (error) {
        console.error("CSV Parsing Error:", error);
        showModal('Restore Failed', `Error parsing CSV: ${errorMessage(error)}`);
        setRestoredData(null);
      }
    }, () => {
      showModal('Restore Failed', 'Could not read the file.');
      setRestoredData(null);
    });
  };

  const handleDeleteAllData = async () => {
    showModal(
      'Delete All Data',
      'WARNING: This will permanently delete ALL your expenses from both cloud and local storage. This action cannot be undone!\n\nAre you sure you want to continue?',
      true,
      async () => {
        try {
          setLoading(true);

          if (db && user && isOnline) {
            await deleteAllExpensesFromFirebase(db, user.uid);
          }

          localStorage.removeItem(LOCAL_STORAGE_KEY);

          setExpenses([]);
          setPendingExpenses([]);
          setRestoredData(null);

          showModal('Data Deleted', 'All expense data has been permanently deleted.');
        } catch (error) {
          console.error("Error deleting all data:", error);
          showModal('Delete Failed', `Failed to delete all data: ${errorMessage(error)}`);
        } finally {
          setLoading(false);
        }
      }
    );
  };

  const handleImportTransactions = async (selectedTransactions: ParsedTransaction[]) => {
    const source = reviewSource;
    const reviewed = reviewTransactions;
    try {
      setLoading(true);
      const rates = selectedTransactions.length > 0 ? await getExchangeRates('creation') : null;
      const offlineExpenses: Expense[] = [];
      const balances: AlertBalance[] = [];

      for (const transaction of selectedTransactions) {
        // Fixed ids: a re-import of the same alert or statement row overwrites the entry. No duplicate.
        const expenseId = `${transaction.source === 'sms' ? 'sms' : transaction.source === 'statement' ? 'stmt' : 'gmail'}-${transaction.emailId}`;
        const date = new Date(transaction.timestamp);
        const dateStr = date.toLocaleDateString('en-CA');
        const tripId = findTripIdForDate(trips, dateStr);
        const newExpense: Expense = {
          id: expenseId,
          userId: user?.uid || 'local',
          amount: transaction.amount,
          currency: transaction.currency,
          ...convertToBaseAmounts(transaction.amount, transaction.currency, rates!),
          description: transaction.description.trim(),
          tag: transaction.suggestedTag,
          timestamp: date,
          dateStr,
          timeStr: date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          syncStatus: isAuthenticated ? 'synced' : 'pending',
          ...(transaction.transactionType !== 'debit' ? { type: transaction.transactionType } : {}),
          ...(tripId ? { tripId } : {}),
          ...(transaction.accountId ? { accountId: transaction.accountId } : {}),
          ...(transaction.transactionType === 'transfer' && transaction.toAccountId ? { toAccountId: transaction.toAccountId } : {}),
          // Kept so that adding the account later links this entry
          // Only a full 4-digit number can name a new account (3-digit ICICI alerts can't)
          ...(!transaction.accountId && /^\d{4}$/.test(transaction.accountLast4 || '') ? {
            accountHint: { last4: transaction.accountLast4!, ...(transaction.bank ? { bank: transaction.bank } : {}), ...(transaction.cardAlert ? { card: true } : {}) },
          } : {}),
        };

        if (transaction.balanceAfter !== undefined) {
          balances.push({ accountId: transaction.accountId, balance: transaction.balanceAfter, currency: transaction.currency, dateStr, timeStr: newExpense.timeStr });
        }

        if (isAuthenticated && db && user) {
          await addExpenseToFirebase(db, user.uid, newExpense, expenseId);
        } else {
          offlineExpenses.push(newExpense);
        }
      }

      if (offlineExpenses.length > 0) {
        setPendingExpenses(prev => {
          const newPending = [...prev, ...offlineExpenses];
          saveAllExpensesToLocalStorage(expenses, newPending);
          return newPending;
        });
      }

      // An unticked alert still reports the bank balance ("Avl Bal"), e.g. a NACH debit you don't track as an expense
      const chosen = new Set(selectedTransactions.map(t => t.emailId));
      for (const t of reviewed) {
        if (chosen.has(t.emailId) || t.upcoming || t.balanceAfter === undefined || !t.accountId) continue;
        const date = new Date(t.timestamp);
        balances.push({ accountId: t.accountId, balance: t.balanceAfter, currency: t.currency, dateStr: date.toLocaleDateString('en-CA'), timeStr: date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) });
      }

      applyBalances(balances);

      // "Shanthi" renamed to "Maid salary" comes in pre-named next time
      rememberMerchantAliases(learnMerchantAliases(selectedTransactions, merchantAliases));

      // Every reviewed SMS leaves the inbox: imported ones are now expenses, unselected ones were discarded
      if (source === 'sms') {
        await deleteSmsMessages(reviewed.map(t => t.emailId));
        setSmsTransactions([]);
      } else if (source === 'statement') {
        setStatementTransactions([]);
      } else {
        setParsedTransactions([]);
      }
      setReviewSource(null);
      showModal('Import Successful', `Imported ${selectedTransactions.length} transaction${selectedTransactions.length !== 1 ? 's' : ''}.`);
    } catch (error) {
      console.error('Error importing transactions:', error);
      showModal('Import Failed', `Failed to import transactions: ${(error as Error).message}`);
    } finally {
      setLoading(false);
    }
  };

  /** "Can't unlock?": sign out first (this clears the device's data). Then remove the lock, so no data shows in between. */
  const resetAppLock = async () => {
    if (auth && user) {
      await handleSignOut();
    } else {
      clearDeviceData();
    }
  };

  // Render appropriate view
  const renderView = () => {
    if (appLock.locked) {
      return <AppLockScreen onUnlock={appLock.unlock} onReset={resetAppLock} />;
    }

    if (loading && !user && !localStorage.getItem(LOCAL_STORAGE_KEY)) {
      return (
        <div className="flex items-center justify-center h-screen">
          <div className="text-center">
            <LoadingSpinner size="lg" className="text-indigo-600 mx-auto h-12 w-12" />
            <p className="mt-4 text-gray-600">Loading...</p>
          </div>
        </div>
      );
    }

    if (!isAuthenticated && view === 'auth') {
      return (
        <AuthView
          loading={loading}
          onSignInWithGoogle={signInWithGoogle}
          onContinueLocal={() => { setLoading(false); setView('list'); }}
        />
      );
    }

    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 flex flex-col">
        {/* PWA Install Prompt */}
        <PWAInstallPrompt />

        {/* Donation Prompt — only mount after auth state is settled */}
        {authReady && (
          <DonationPrompt
            userId={user?.uid || null}
            isAuthenticated={isAuthenticated}
            totalTransactions={allExpenses.length}
            db={db}
          />
        )}

        {/* Header */}
        <header className="bg-white shadow-sm px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sticky top-0 z-10">
          <div className="max-w-4xl mx-auto flex justify-between items-center">
            <h1 className="text-xl font-bold text-indigo-600">Money Track</h1>
            <div className="flex items-center gap-3">
              {isAuthenticated && user?.email ? (
                <div className="text-sm text-gray-600 hidden sm:block">
                  {user.email}
                </div>
              ) : (
                <button
                  onClick={() => setView('auth')}
                  className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors border border-indigo-200"
                >
                  <Cloud className="w-4 h-4" />
                  Sign In
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-grow sm:p-4 max-w-4xl mx-auto w-full">
          {view === 'list' && (
            <ListView
              listViewExpenses={listViewExpenses}
              listViewTotal={listViewTotal}
              listViewIncome={listViewIncome}
              searchRange={searchRange}
              visibleCount={visibleCount}
              setVisibleCount={setVisibleCount}
              filterMode={filterMode}
              setFilterMode={setFilterMode}
              selectedMonths={selectedMonths}
              toggleMonthSelection={toggleMonthSelection}
              availableMonths={availableMonths}
              customStartDate={customStartDate}
              setCustomStartDate={setCustomStartDate}
              customEndDate={customEndDate}
              setCustomEndDate={setCustomEndDate}
              searchText={searchText}
              setSearchText={setSearchText}
              selectedTags={selectedTags}
              toggleTagSelection={toggleTagSelection}
              setSelectedTags={setSelectedTags}
              accounts={accounts}
              selectedAccountId={selectedAccountId}
              setSelectedAccountId={setSelectedAccountId}
              allAvailableTags={allAvailableTags}
              handleEditExpense={handleEditExpense}
              currency={currency}
              isOnline={isOnline}
              loading={loading}
              isAuthenticated={isAuthenticated}
              pendingExpenses={pendingExpenses}
              isGmailConnected={isGmailConnected}
              onSyncWithGmail={handleSyncWithGmail}
              budgets={budgets}
              spendExpenses={spendExpenses}
              exchangeRates={statsExchangeRates}
              onOpenSettings={() => setView('settings')}
              smsCount={smsMessages.length}
              onReviewSms={openSmsReview}
              onViewReceipt={handleViewReceipt}
              allExpenses={allExpenses}
              onBulkUpdate={updateExpenses}
              onBulkDelete={deleteExpenses}
            />
          )}

          {view === 'money' && (
            <MoneyView
              currency={currency}
              accounts={accounts}
              expenses={allExpenses}
              recurringRules={recurringRules}
              budgets={budgets}
              exchangeRates={statsExchangeRates}
              netWorth={netWorth}
              updateNetWorth={updateNetWorth}
              exportUrl={exportUrl}
              scriptToken={scriptToken}
              isAuthenticated={isAuthenticated}
              isOnline={isOnline}
              household={household}
              onOpenSettings={() => setView('settings')}
              onEditExpense={handleEditExpense}
              onSettle={(person, balance) => {
                // A fresh form: they pay you back (income type), or you pay them (expense type)
                handleFormClose();
                prefillForm({
                  type: balance > 0 ? 'credit' : 'debit',
                  amount: String(Math.abs(balance)),
                  currency,
                  description: `Settle with ${person}`,
                  tag: 'Other',
                  person,
                  personAmount: '',
                });
                setView('add');
              }}
            />
          )}

          {view === 'add' && (
            <AddExpenseView
              form={form}
              handleFormChange={handleFormChange}
              handleFormClose={handleFormClose}
              handleAddExpense={handleAddExpense}
              loading={loading}
              isAuthenticated={isAuthenticated}
              isOnline={isOnline}
              expenses={allExpenses}
              availableTags={allAvailableTags}
              editingExpenseId={editingExpenseId}
              onDelete={() => editingExpenseId && handleDeleteExpense(editingExpenseId, handleFormClose)}
              trips={trips}
              accounts={accounts}
              defaultAccountId={defaultAccountId}
              receiptDraft={receiptDraft}
              hasSavedReceipt={!!allExpenses.find(e => e.id === editingExpenseId)?.hasReceipt}
              canAttachReceipt={isOnline && isAuthenticated}
              onQuickEntry={applyQuickEntry}
              onSmsText={applySmsText}
              onPrefill={prefillForm}
              onReceiptFile={handleReceiptFile}
              onRemoveReceipt={removeReceipt}
              onViewReceipt={() => editingExpenseId && handleViewReceipt(editingExpenseId)}
            />
          )}

          {view === 'stats' && (
            <Suspense fallback={<LoadingSpinner size="lg" className="text-indigo-600 mx-auto mt-12" />}>
            <StatsView
              filterYear={filterYear}
              setFilterYear={setFilterYear}
              filterMonth={filterMonth}
              setFilterMonth={setFilterMonth}
              annualTotals={annualTotals}
              filteredExpenses={filteredExpenses}
              monthlyTotal={monthlyTotal}
              monthlyIncome={monthlyIncome}
              monthlyInvested={monthlyInvested}
              prevMonthTotal={prevMonthTotal}
              filterDateString={filterDateString}
              availableYears={availableYears}
              handlePrevYear={handlePrevYear}
              handleNextYear={handleNextYear}
              handlePrevMonth={handlePrevMonth}
              handleNextMonth={handleNextMonth}
              handleEditExpense={handleEditExpense}
              currency={currency}
              allExpenses={spendExpenses}
              exchangeRates={statsExchangeRates}
              trips={trips}
              onViewReceipt={handleViewReceipt}
              netWorthHistory={netWorth?.history}
              netWorthCurrency={netWorth?.currency}
              onPickDay={(date) => {
                setFilterMode('custom');
                setCustomStartDate(date);
                setCustomEndDate(date);
                setView('list');
              }}
            />
            </Suspense>
          )}

          {view === 'settings' && (
            <SettingsView
              user={user}
              isAuthenticated={isAuthenticated}
              handleSignOut={handleSignOut}
              currency={currency}
              updateCurrency={updateCurrency}
              pendingExpenses={pendingExpenses}
              expenses={expenses}
              syncPendingExpensesToFirebase={syncPendingExpensesToFirebase}
              isOnline={isOnline}
              loading={loading}
              exportUrl={exportUrl}
              updateExportUrl={updateExportUrl}
              scriptToken={scriptToken}
              updateScriptToken={updateScriptToken}
              allExpenses={allExpenses}
              downloadCsv={downloadCsv}
              parseCsvAndRestore={parseCsvAndRestore}
              downloadFullBackup={downloadFullBackup}
              restoreFullBackup={restoreFullBackup}
              restoredData={restoredData}
              syncRestoredCsvToFirebase={syncRestoredCsvToFirebase}
              setRestoredData={setRestoredData}
              setLoading={setLoading}
              setPendingExpenses={setPendingExpenses}
              setView={setView}
              handleDeleteAllData={handleDeleteAllData}
              exportToGoogleSheets={exportToGoogleSheets}
              theme={theme}
              updateTheme={updateTheme}
              budgets={budgets}
              updateBudgets={updateBudgets}
              trips={trips}
              updateTrips={updateTrips}
              allAvailableTags={allAvailableTags}
              recurringProps={{ rules: recurringRules, onAdd: addRule, onToggle: toggleRule, onDelete: deleteRule, suggestions: recurringSuggestions, onDismissSuggestion: dismissSuggestion }}
              accounts={accounts}
              updateAccounts={saveAccounts}
              onImportStatement={importStatement}
              accountProps={{ defaultAccountId, onSetDefault: updateDefaultAccountId, suggestions: accountSuggestions, onAddSuggestion: addSuggestedAccount, onDismissSuggestion: dismissAccountSuggestion }}
              categoryRules={categoryRules}
              updateCategoryRules={updateCategoryRules}
              householdProps={{ householdId, household, userId: user?.uid ?? null, onCreate: createHousehold, onJoin: joinHousehold, onLeave: leaveHousehold, onRemove: removeHouseholdMember }}
              appLock={{ supported: appLockSupported, enabled: appLock.enabled, onEnable: appLock.enable, onDisable: appLock.disable }}
              smsInboxProps={{ inboxUrl: smsInboxUrl, pendingCount: smsMessages.length, onEnable: enableInbox, onDisable: disableInbox }}
              gmailSyncProps={{
                isAuthenticated: isGmailAuthenticated,
                isGmailConnected: isGmailConnected,
                userEmail: gmailUserEmail,
                syncStatus: gmailSyncStatus,
                syncError: gmailSyncError,
                lastSyncTimestamp: gmailSettings.lastSyncTimestamp,
                isEnabled: gmailSettings.enabled,
                autoSyncFrequency: gmailSettings.autoSyncFrequency,
                syncDateRange: gmailSettings.syncDateRange,
                transactionTypeFilter: gmailSettings.transactionTypeFilter,
                onSyncWithGmail: handleSyncWithGmail,
                onSync: syncGmailTransactions,
                onDisconnect: disconnectGmail,
                onToggleEnabled: (enabled) => {
                  const newSettings = { ...gmailSettings, enabled };
                  updateGmailSettings({ enabled });
                  updateGmailSyncSettings(newSettings);
                },
                onUpdateFrequency: (autoSyncFrequency) => {
                  const newSettings = { ...gmailSettings, autoSyncFrequency };
                  updateGmailSettings({ autoSyncFrequency });
                  updateGmailSyncSettings(newSettings);
                },
                onUpdateDateRange: (syncDateRange) => {
                  const newSettings = { ...gmailSettings, syncDateRange };
                  updateGmailSettings({ syncDateRange });
                  updateGmailSyncSettings(newSettings);
                },
                onUpdateTypeFilter: (transactionTypeFilter) => {
                  const newSettings = { ...gmailSettings, transactionTypeFilter };
                  updateGmailSettings({ transactionTypeFilter });
                  updateGmailSyncSettings(newSettings);
                },
              }}
            />
          )}
        </main>

        {/* Navigation */}
        {view !== 'add' && <nav className="bg-white border-t border-gray-200 sticky bottom-0 z-10 pb-[env(safe-area-inset-bottom)]">
          <div className="max-w-4xl mx-auto flex justify-around items-center px-1 py-3">
            <button
              onClick={() => setView('list')}
              className={`flex flex-col items-center px-2 py-2 rounded-lg transition ${view === 'list' ? 'bg-indigo-100 text-indigo-700' : 'text-gray-600 hover:bg-gray-100'
                }`}
            >
              <DollarSign className="w-6 h-6" />
              <span className="text-xs mt-1">Transactions</span>
            </button>

            <button
              onClick={() => setView('add')}
              className="flex flex-col items-center px-4 py-2 bg-indigo-600 text-white rounded-full shadow-lg hover:bg-indigo-700 transition transform hover:scale-105"
            >
              <PlusCircle className="w-7 h-7" />
              <span className="text-xs mt-1">Add</span>
            </button>

            <button
              onClick={() => setView('stats')}
              className={`flex flex-col items-center px-2 py-2 rounded-lg transition ${view === 'stats' ? 'bg-indigo-100 text-indigo-700' : 'text-gray-600 hover:bg-gray-100'
                }`}
            >
              <Calendar className="w-6 h-6" />
              <span className="text-xs mt-1">Stats</span>
            </button>

            <button
              onClick={() => setView('money')}
              className={`flex flex-col items-center px-2 py-2 rounded-lg transition ${view === 'money' ? 'bg-indigo-100 text-indigo-700' : 'text-gray-600 hover:bg-gray-100'
                }`}
            >
              <Wallet className="w-6 h-6" />
              <span className="text-xs mt-1">Money</span>
            </button>

            <button
              onClick={() => setView('settings')}
              className={`flex flex-col items-center px-2 py-2 rounded-lg transition ${view === 'settings' ? 'bg-indigo-100 text-indigo-700' : 'text-gray-600 hover:bg-gray-100'
                }`}
            >
              <Settings className="w-6 h-6" />
              <span className="text-xs mt-1">Settings</span>
            </button>
          </div>
        </nav>}
        {/* Modal for Gmail Review */}
        <TransactionReviewModal
          isOpen={reviewSource !== null}
          mode={reviewSource || 'gmail'}
          transactions={reviewTransactions}
          availableTags={allAvailableTags}
          accounts={accounts}
          onClose={() => setReviewSource(null)}
          onImport={handleImportTransactions}
          onUpdateTransaction={updateReviewTransaction}
          accountSuggestions={accountSuggestions}
          onAddAccount={addSuggestedAccount}
          onDismissAccount={dismissAccountSuggestion}
        />
        <ReceiptViewer url={receiptViewUrl} onClose={closeReceiptView} />
      </div>
    );
  };

  return renderView();
};

export default App;
