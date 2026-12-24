/**
 * Core TypeScript interfaces and types for the Expense Manager application
 */

export interface Expense {
  id: string;
  userId: string;
  amount: number;
  currency: string;
  amountINR: number;
  amountUSD: number;
  description: string;
  tag: string;
  timestamp: Date;
  dateStr: string;
  timeStr: string;
  syncStatus: 'synced' | 'pending';
  metadata?: Record<string, unknown>;
  /**
   * Absent means a normal expense. 'credit' is income. 'refund' reduces spending.
   * 'transfer' moves money between own accounts (card bill, wallet top-up). A transfer is not income or spending.
   */
  type?: TransactionType;
  tripId?: string;
  /** Photo stored separately at users/{uid}/receipts/{id}, loaded on demand */
  hasReceipt?: boolean;
  /** Account the money left (or, for income/refunds, arrived in) */
  accountId?: string;
  /** Transfers only: account the money arrived in */
  toAccountId?: string;
  note?: string;
  /** Parts of the amount (same currency) per tag; they add up to `amount`. `tag` is the first part's tag. */
  splits?: Split[];
  /** Imports only: the alert named an account that no Account matched. Adding that account links the entry. */
  accountHint?: AccountHint;
  /**
   * Debit: you paid for this person, who owes you `personAmount`. Credit: this person paid you `personAmount`.
   * That part is not spending or income. Refunds and transfers ignore it.
   */
  person?: string;
  /** Part of `amount` that belongs to `person`. Absent = the full amount. */
  personAmount?: number;
}

/** What a bank/card alert says about its account */
export interface AccountHint {
  last4: string;
  bank?: string;
  /** The alert is about a credit card */
  card?: boolean;
}

export type TransactionType = 'debit' | 'credit' | 'transfer' | 'refund';

export interface Split {
  tag: string;
  amount: number;
}

export interface FormState {
  amount: string;
  description: string;
  tag: string;
  date: string;
  time: string;
  currency: string;
  type: TransactionType;
  /** '' when the expense is not part of a trip */
  tripId: string;
  /** '' = no account */
  accountId: string;
  toAccountId: string;
  note: string;
  /** Extra parts beyond the main tag; the main tag gets what is left */
  splits: { tag: string; amount: string }[];
  /** '' = nobody */
  person: string;
  /** '' = the full amount */
  personAmount: string;
}

export interface AnnualTotal {
  total: number;
  count: number;
  monthName: string;
}

export interface UserPreferences {
  currency: string;
  exportUrl: string;
  statsCurrency?: string;
  gmailSync?: {
    enabled: boolean;
    autoSyncFrequency: 'manual' | 'daily' | 'weekly';
    lastSyncTimestamp: number | null;
    syncDateRange: number;
    transactionTypeFilter: 'debit' | 'credit' | 'both';
    ignoredEmailIds: string[];
  };
  budgets?: Budgets;
  trips?: Record<string, Trip>;
  /** Secret capability token for the iOS Shortcuts SMS inbox */
  smsInboxToken?: string;
  /** What the user calls a payee, keyed by merchantKey(name): "Shanthi" → "Maid salary" */
  merchantAliases?: Record<string, MerchantAlias>;
  accounts?: Record<string, Account>;
  /** Account that new entries start with */
  defaultAccountId?: string;
  /** Array, not a map: patterns may contain characters Firebase forbids in keys */
  categoryRules?: CategoryRule[];
  netWorth?: NetWorthSettings;
  householdId?: string;
  /** Apps Script token (READ_TOKEN script property). Never in backups. */
  scriptToken?: string;
}

export type AccountKind = 'bank' | 'card' | 'cash' | 'wallet';

export interface Account {
  name: string;
  kind: AccountKind;
  currency: string;
  /** Last 4 digits in bank/card alerts, used to pick the account on import */
  last4?: string;
  /**
   * Balance on openingDate (for a card: the amount owed). The app tracks a balance only when this field is set.
   * Entries on or before openingDate (and openingTime, if set) are already part of this balance.
   */
  openingBalance?: number;
  /** YYYY-MM-DD */
  openingDate?: string;
  /** HH:MM. Set when a bank alert ("Avl Bal") gave the balance. Absent = end of openingDate. */
  openingTime?: string;
  creditLimit?: number;
  /** Cards: day of month the statement is generated / the bill is due */
  statementDay?: number;
  dueDay?: number;
  closed?: boolean;
}

/** "contains `match`" → tag (and optionally a new description or type) */
export interface CategoryRule {
  match: string;
  tag: string;
  description?: string;
  type?: TransactionType;
}

export interface Holding {
  name: string;
  group?: string;
  value: number;
  /** Amount put in, for the gain. Not set when the sheet has no invested amount for the row. */
  invested?: number;
  /** Family member who owns the holding (INDmoney family accounts) */
  member?: string;
  /** XIRR in percent, as the sheet gives it */
  xirr?: number;
  /** Short extra line from the tab's note column, e.g. "interest_per_day: 120" */
  note?: string;
}

/** One sheet tab and its column choices. Any two of value, invested and gain give the third. */
export interface SheetSource {
  sheet: string;
  /** No name column: each row takes the tab name, and rows named "Total" are kept */
  nameColumn?: string;
  valueColumn?: string;
  /** No group column: the tab name is the group */
  groupColumn?: string;
  investedColumn?: string;
  gainColumn?: string;
  memberColumn?: string;
  xirrColumn?: string;
  noteColumn?: string;
  /** Data rows to read under the header. Absent = all rows. */
  rows?: number;
}

export interface ManualAsset {
  name: string;
  kind: 'asset' | 'liability';
  value: number;
  currency: string;
}

/** Net worth from a Google Sheet tab (e.g. an INDmoney export) plus manual entries */
export interface NetWorthSettings {
  /** Old place of the script token. The app moves it to preferences.scriptToken. */
  token?: string;
  /** Tabs to read. Older versions kept one tab in `sheet` and the column fields below (see sheetSources). */
  sources?: SheetSource[];
  sheet?: string;
  nameColumn?: string;
  valueColumn?: string;
  groupColumn?: string;
  investedColumn?: string;
  memberColumn?: string;
  xirrColumn?: string;
  /** Currency of the sheet's values (all tabs) */
  currency: string;
  holdings?: Holding[];
  fetchedAt?: number;
  manual?: Record<string, ManualAsset>;
  /** YYYY-MM → net worth in `currency`, saved on each refresh */
  history?: Record<string, number>;
}

export interface MerchantAlias {
  description: string;
  tag: string;
}

/** Monthly budgets. Amounts are in `currency`. */
export interface Budgets {
  currency: string;
  total?: number;
  /** Array, not a map: custom tags may contain characters Firebase forbids in keys */
  tags?: { tag: string; amount: number }[];
}

export interface Trip {
  name: string;
  /** YYYY-MM-DD, inclusive */
  startDate: string;
  endDate: string;
  currency: string;
  budget?: number;
}

/** Monthly recurring expense rule at users/{uid}/recurring/{id} */
export interface RecurringRule {
  id: string;
  description: string;
  amount: number;
  currency: string;
  tag: string;
  /** 1-31, clamped to the month length */
  dayOfMonth: number;
  /** YYYY-MM, first month to generate */
  startMonth: string;
  /** YYYY-MM, last month already generated */
  lastGenerated?: string;
  active: boolean;
  createdAt: number;
}

export interface ExchangeRates {
  base: string;
  timestamp: number;
  rates: Record<string, number>;
}

export type ViewType = 'list' | 'add' | 'stats' | 'money' | 'settings' | 'auth';

export type FilterMode = 'current' | 'selected' | 'custom' | 'all';
