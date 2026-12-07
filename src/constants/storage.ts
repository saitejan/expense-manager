/**
 * LocalStorage keys and default values
 */

export const LOCAL_STORAGE_KEY = 'moneytrack_local_expenses';
export const EXPORT_URL_KEY = 'moneytrack_export_url';
export const CURRENCY_KEY = 'moneytrack_currency';
export const DEFAULT_CURRENCY = 'USD';
export const EXCHANGE_RATES_KEY = 'moneytrack_exchange_rates';
export const STATS_CURRENCY_KEY = 'moneytrack_stats_currency';
export const CREATION_CACHE_DURATION = 60 * 60 * 1000; // 1 hour
export const STATS_CACHE_DURATION = 24 * 60 * 60 * 1000; // 24 hours
/** Read by the pre-paint script in index.html too; keep both in sync */
export const THEME_KEY = 'moneytrack_theme';
export const BUDGETS_KEY = 'moneytrack_budgets';
export const TRIPS_KEY = 'moneytrack_trips';
export const MERCHANT_ALIASES_KEY = 'moneytrack_merchant_aliases';
export const GMAIL_PROMO_DISMISSED_KEY = 'moneytrack_gmail_promo_dismissed';
export const ACCOUNTS_KEY = 'moneytrack_accounts';
export const CATEGORY_RULES_KEY = 'moneytrack_category_rules';
export const NET_WORTH_KEY = 'moneytrack_net_worth';
/** Per device: WebAuthn credential id of the app lock */
export const APP_LOCK_KEY = 'moneytrack_app_lock';
export const DISMISSED_SUGGESTIONS_KEY = 'moneytrack_dismissed_recurring';
/** Per device: last 4 digits of account suggestions the user marked "Not mine" */
export const DISMISSED_ACCOUNTS_KEY = 'moneytrack_dismissed_accounts';
export const DEFAULT_ACCOUNT_KEY = 'moneytrack_default_account';
