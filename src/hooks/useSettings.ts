/**
 * Hook for managing user settings (currency and export URL)
 * Syncs with Firebase for authenticated users, falls back to localStorage
 */

import { useState, useCallback, useEffect } from 'react';
import type { Database } from 'firebase/database';
import { EXPORT_URL_KEY, CURRENCY_KEY, DEFAULT_CURRENCY, CURRENCY_CODE_LENGTH, THEME_KEY, BUDGETS_KEY, TRIPS_KEY, MERCHANT_ALIASES_KEY, ACCOUNTS_KEY, CATEGORY_RULES_KEY, NET_WORTH_KEY, DEFAULT_ACCOUNT_KEY } from '../constants';
import { updateUserPreferences, subscribeToUserPreferences, saveScriptToken } from '../services/firebase/database';
import { clearAppStorage } from '../services/localStorage';
import { SCRIPT_URL_PATTERN } from '../utils/netWorth';
import type { User } from 'firebase/auth';
import type { Account, Budgets, CategoryRule, MerchantAlias, NetWorthSettings, Trip, UserPreferences } from '../types';

export type ThemePreference = 'system' | 'light' | 'dark';

interface UseSettingsReturn {
  exportUrl: string;
  /** Shared secret of the Apps Script (READ_TOKEN). Cloud only: never in localStorage, URLs or backups. */
  scriptToken: string;
  currency: string;
  statsCurrency: string;
  budgets: Budgets | null;
  trips: Record<string, Trip>;
  smsInboxToken: string | null;
  merchantAliases: Record<string, MerchantAlias>;
  theme: ThemePreference;
  accounts: Record<string, Account>;
  defaultAccountId: string;
  categoryRules: CategoryRule[];
  netWorth: NetWorthSettings | null;
  householdId: string | null;
  updateAccounts: (accounts: Record<string, Account>) => Promise<void>;
  updateDefaultAccountId: (id: string | null) => Promise<void>;
  updateCategoryRules: (rules: CategoryRule[]) => Promise<void>;
  updateNetWorth: (netWorth: NetWorthSettings | null) => Promise<void>;
  updateHouseholdId: (id: string | null) => Promise<void>;
  /** @throws Error when the URL is not empty and not an Apps Script web app URL */
  updateExportUrl: (newUrl: string) => Promise<void>;
  updateScriptToken: (token: string) => Promise<void>;
  /** Clears this app's localStorage and the settings in memory (sign-out, app lock reset) */
  resetSettings: () => void;
  updateCurrency: (newCurrency: string) => void;
  updateStatsCurrency: (newCurrency: string) => void;
  updateGmailSyncSettings: (settings: UserPreferences['gmailSync']) => void;
  updateBudgets: (budgets: Budgets | null) => void;
  updateTrips: (trips: Record<string, Trip>) => void;
  updateTheme: (theme: ThemePreference) => void;
  rememberMerchantAliases: (learned: Record<string, MerchantAlias>) => void;
}

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

declare global {
  interface Window {
    /** Defined by the pre-paint script in index.html */
    applyTheme?: () => void;
  }
}

interface UseSettingsProps {
  user: User | null;
  db: Database | null;
  isAuthenticated: boolean;
}

/**
 * Manages currency and Google Sheets export URL settings
 * Syncs with Firebase when user is authenticated, otherwise uses localStorage
 * @param user - Current user object
 * @param db - Firebase database instance
 * @param isAuthenticated - Whether user is authenticated
 * @returns Settings state and update functions
 */
export const useSettings = ({ user, db, isAuthenticated }: UseSettingsProps): UseSettingsReturn => {
  const [exportUrl, setExportUrl] = useState(() => localStorage.getItem(EXPORT_URL_KEY) || '');
  const [currency, setCurrency] = useState(() => localStorage.getItem(CURRENCY_KEY) || DEFAULT_CURRENCY);
  const [statsCurrency, setStatsCurrency] = useState(() =>
    localStorage.getItem('moneytrack_stats_currency') || localStorage.getItem(CURRENCY_KEY) || DEFAULT_CURRENCY
  );
  const [budgets, setBudgets] = useState<Budgets | null>(() => readJson(BUDGETS_KEY, null));
  const [trips, setTrips] = useState<Record<string, Trip>>(() => readJson(TRIPS_KEY, {}));
  const [smsInboxToken, setSmsInboxToken] = useState<string | null>(null);
  const [merchantAliases, setMerchantAliases] = useState<Record<string, MerchantAlias>>(() => readJson(MERCHANT_ALIASES_KEY, {}));
  const [theme, setTheme] = useState<ThemePreference>(() => (localStorage.getItem(THEME_KEY) as ThemePreference) || 'system');
  const [accounts, setAccounts] = useState<Record<string, Account>>(() => readJson(ACCOUNTS_KEY, {}));
  const [defaultAccountId, setDefaultAccountId] = useState<string>(() => readJson(DEFAULT_ACCOUNT_KEY, null) || '');
  const [categoryRules, setCategoryRules] = useState<CategoryRule[]>(() => readJson(CATEGORY_RULES_KEY, []));
  const [netWorth, setNetWorth] = useState<NetWorthSettings | null>(() => readJson(NET_WORTH_KEY, null));
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [scriptToken, setScriptToken] = useState('');

  // Subscribe to Firebase preferences when authenticated
  useEffect(() => {
    if (!isAuthenticated || !user || !db) {
      return;
    }

    const unsubscribe = subscribeToUserPreferences(
      db,
      user.uid,
      (preferences) => {
        if (preferences) {
          if (preferences.currency) {
            setCurrency(preferences.currency);
            localStorage.setItem(CURRENCY_KEY, preferences.currency);
          }
          if (preferences.statsCurrency) {
            setStatsCurrency(preferences.statsCurrency);
            localStorage.setItem('moneytrack_stats_currency', preferences.statsCurrency);
          }
          if (preferences.gmailSync) {
            localStorage.setItem('expense_gmail_sync_settings', JSON.stringify(preferences.gmailSync));
          }
        }
        // Cloud is the source of truth once signed in, so deletions on another device apply here too.
        // A missing URL is '': this account never gets the URL of the account that used the device before.
        const cloudUrl = preferences?.exportUrl ?? '';
        setExportUrl(cloudUrl);
        localStorage.setItem(EXPORT_URL_KEY, cloudUrl);
        // Older versions kept the token in netWorth.token. Move it to scriptToken (one write).
        const legacyToken = preferences?.netWorth?.token;
        setScriptToken(preferences?.scriptToken || legacyToken || '');
        if (!preferences?.scriptToken && legacyToken) {
          saveScriptToken(db, user.uid, legacyToken).catch(error => console.error('Error moving the script token:', error));
        }
        const cloudBudgets = preferences?.budgets ?? null;
        const cloudTrips = preferences?.trips ?? {};
        setBudgets(cloudBudgets);
        setTrips(cloudTrips);
        setSmsInboxToken(preferences?.smsInboxToken ?? null);
        const cloudAliases = preferences?.merchantAliases ?? {};
        setMerchantAliases(cloudAliases);
        localStorage.setItem(MERCHANT_ALIASES_KEY, JSON.stringify(cloudAliases));
        localStorage.setItem(BUDGETS_KEY, JSON.stringify(cloudBudgets));
        localStorage.setItem(TRIPS_KEY, JSON.stringify(cloudTrips));
        const cloudAccounts = preferences?.accounts ?? {};
        const cloudRules = preferences?.categoryRules ?? [];
        const cloudNetWorth = preferences?.netWorth ?? null;
        setAccounts(cloudAccounts);
        setDefaultAccountId(preferences?.defaultAccountId ?? '');
        localStorage.setItem(DEFAULT_ACCOUNT_KEY, JSON.stringify(preferences?.defaultAccountId ?? null));
        setCategoryRules(cloudRules);
        setNetWorth(cloudNetWorth);
        setHouseholdId(preferences?.householdId ?? null);
        localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(cloudAccounts));
        localStorage.setItem(CATEGORY_RULES_KEY, JSON.stringify(cloudRules));
        localStorage.setItem(NET_WORTH_KEY, JSON.stringify(cloudNetWorth));
      },
      (error) => {
        console.error('Error subscribing to user preferences:', error);
      }
    );

    return () => unsubscribe();
  }, [isAuthenticated, user, db]);

  const updateExportUrl = useCallback(
    async (newUrl: string) => {
      if (newUrl && !SCRIPT_URL_PATTERN.test(newUrl)) throw new Error('Use the Web App URL from Deploy > Manage deployments: https://script.google.com/macros/s/.../exec');
      setExportUrl(newUrl);
      localStorage.setItem(EXPORT_URL_KEY, newUrl);

      // Sync to Firebase if authenticated
      if (isAuthenticated && user && db) {
        try {
          await updateUserPreferences(db, user.uid, { exportUrl: newUrl });
        } catch (error) {
          console.error('Error updating export URL in Firebase:', error);
        }
      }
    },
    [isAuthenticated, user, db]
  );

  const updateCurrency = useCallback(
    async (newCurrency: string) => {
      const validatedCurrency = newCurrency.toUpperCase().substring(0, CURRENCY_CODE_LENGTH);
      setCurrency(validatedCurrency);
      localStorage.setItem(CURRENCY_KEY, validatedCurrency);

      // Sync to Firebase if authenticated
      if (isAuthenticated && user && db) {
        try {
          await updateUserPreferences(db, user.uid, { currency: validatedCurrency });
        } catch (error) {
          console.error('Error updating currency in Firebase:', error);
        }
      }
    },
    [isAuthenticated, user, db]
  );

  const updateStatsCurrency = useCallback(
    async (newCurrency: string) => {
      setStatsCurrency(newCurrency);
      localStorage.setItem('moneytrack_stats_currency', newCurrency);

      // Sync to Firebase if authenticated
      if (isAuthenticated && user && db) {
        try {
          await updateUserPreferences(db, user.uid, { statsCurrency: newCurrency });
        } catch (error) {
          console.error('Error updating stats currency in Firebase:', error);
        }
      }
    },
    [isAuthenticated, user, db]
  );

  const updateGmailSyncSettings = useCallback(
    async (settings: UserPreferences['gmailSync']) => {
      // Sync to Firebase if authenticated
      if (isAuthenticated && user && db) {
        try {
          await updateUserPreferences(db, user.uid, { gmailSync: settings });
        } catch (error) {
          console.error('Error updating Gmail sync settings in Firebase:', error);
        }
      }
    },
    [isAuthenticated, user, db]
  );

  const updateBudgets = useCallback(
    async (newBudgets: Budgets | null) => {
      setBudgets(newBudgets);
      localStorage.setItem(BUDGETS_KEY, JSON.stringify(newBudgets));
      if (isAuthenticated && user && db) {
        try {
          await updateUserPreferences(db, user.uid, { budgets: newBudgets });
        } catch (error) {
          console.error('Error updating budgets in Firebase:', error);
        }
      }
    },
    [isAuthenticated, user, db]
  );

  const updateTrips = useCallback(
    async (newTrips: Record<string, Trip>) => {
      setTrips(newTrips);
      localStorage.setItem(TRIPS_KEY, JSON.stringify(newTrips));
      if (isAuthenticated && user && db) {
        try {
          // An empty object removes the node
          await updateUserPreferences(db, user.uid, { trips: newTrips });
        } catch (error) {
          console.error('Error updating trips in Firebase:', error);
        }
      }
    },
    [isAuthenticated, user, db]
  );

  const rememberMerchantAliases = useCallback(
    async (learned: Record<string, MerchantAlias>) => {
      if (Object.keys(learned).length === 0) return;
      const merged = { ...merchantAliases, ...learned };
      setMerchantAliases(merged);
      localStorage.setItem(MERCHANT_ALIASES_KEY, JSON.stringify(merged));
      if (isAuthenticated && user && db) {
        try {
          await updateUserPreferences(db, user.uid, { merchantAliases: merged });
        } catch (error) {
          console.error('Error saving merchant names in Firebase:', error);
        }
      }
    },
    [merchantAliases, isAuthenticated, user, db]
  );

  /**
   * Saves one preference locally and, when signed in, to Firebase.
   * Throws on a Firebase error, so the caller can tell the user. Preferences hold data that the user typed.
   */
  const savePreference = useCallback(
    async <K extends keyof UserPreferences>(key: K, value: UserPreferences[K] | null, storageKey?: string) => {
      if (storageKey) localStorage.setItem(storageKey, JSON.stringify(value));
      // The JSON round trip removes undefined fields. RTDB rejects undefined anywhere in the tree.
      if (isAuthenticated && user && db) await updateUserPreferences(db, user.uid, { [key]: value === null ? null : JSON.parse(JSON.stringify(value)) });
    },
    [isAuthenticated, user, db]
  );

  const updateAccounts = useCallback(async (value: Record<string, Account>) => {
    setAccounts(value);
    await savePreference('accounts', value, ACCOUNTS_KEY);
  }, [savePreference]);

  const updateDefaultAccountId = useCallback(async (value: string | null) => {
    setDefaultAccountId(value || '');
    await savePreference('defaultAccountId', value, DEFAULT_ACCOUNT_KEY);
  }, [savePreference]);

  const updateCategoryRules = useCallback(async (value: CategoryRule[]) => {
    setCategoryRules(value);
    await savePreference('categoryRules', value, CATEGORY_RULES_KEY);
  }, [savePreference]);

  const updateNetWorth = useCallback(async (value: NetWorthSettings | null) => {
    setNetWorth(value);
    await savePreference('netWorth', value, NET_WORTH_KEY);
  }, [savePreference]);

  const updateHouseholdId = useCallback(async (value: string | null) => {
    setHouseholdId(value);
    await savePreference('householdId', value);
  }, [savePreference]);

  /** Saves the script token to the cloud and drops the old netWorth.token. Throws on a Firebase error. */
  const updateScriptToken = useCallback(async (token: string) => {
    if (!isAuthenticated || !user || !db) return;
    await saveScriptToken(db, user.uid, token || null);
    setScriptToken(token);
  }, [isAuthenticated, user, db]);

  const resetSettings = useCallback(() => {
    clearAppStorage();
    setExportUrl('');
    setScriptToken('');
    setCurrency(DEFAULT_CURRENCY);
    setStatsCurrency(DEFAULT_CURRENCY);
    setBudgets(null);
    setTrips({});
    setSmsInboxToken(null);
    setMerchantAliases({});
    setAccounts({});
    setDefaultAccountId('');
    setCategoryRules([]);
    setNetWorth(null);
    setHouseholdId(null);
  }, []);

  // Per device on purpose: phone and laptop may want different themes
  const updateTheme = useCallback((newTheme: ThemePreference) => {
    setTheme(newTheme);
    localStorage.setItem(THEME_KEY, newTheme);
    window.applyTheme?.();
  }, []);

  return {
    exportUrl,
    scriptToken,
    currency,
    statsCurrency,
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
    updateStatsCurrency,
    updateGmailSyncSettings,
    updateBudgets,
    updateTrips,
    updateTheme,
    rememberMerchantAliases,
  };
};
