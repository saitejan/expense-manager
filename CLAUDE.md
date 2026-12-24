# Expense Manager

Personal expense tracking PWA built with React 19 + TypeScript + Firebase.

## Quick Start

```bash
npm install
cp .env.example .env.local   # fill Firebase credentials
npm run dev                   # http://localhost:5173
```

## Commands

| Command | What it does |
|---------|-------------|
| `npm run dev` | Vite dev server (port 5173) |
| `npm run build` | TypeScript check + Vite production build to `/dist` |
| `npm test` | Vitest |
| `npm run lint` | ESLint |
| `npm run preview` | Preview production build locally |
| `npm run deploy` | Build + deploy to GitHub Pages via `gh-pages` |

## Tech Stack

- **Frontend:** React 19 + TypeScript 5.9 + Vite 7
- **Styling:** Tailwind CSS 4.1 (PostCSS plugin, no config theme extensions)
- **Database:** Firebase Realtime Database (optional; works offline with localStorage)
- **Auth:** Firebase Google OAuth 2.0
- **Charts:** Recharts 3.6
- **Icons:** Lucide React
- **PWA:** Service Worker + Web App Manifest (installable, offline-capable)

## Architecture

```
App.tsx (orchestrator, all state lives here)
├── Views: AuthView | AddExpenseView | ListView | StatsView | MoneyView | SettingsView
├── Hooks: useExpenses, useSettings, useGmailSync, useExchangeRate, useOnlineStatus, useRecurring, useSmsInbox
├── Services: firebase/, gmail/, exchangeRate/, csv/, localStorage/
└── Components: common/, charts/, gmail/, layout/
```

### Key Design Decisions

- **No router library.** Navigation is a `ViewType` state (`'list' | 'add' | 'stats' | 'money' | 'settings' | 'auth'`) switched in App.tsx.
- **No global state library.** All state managed via custom hooks composed in App.tsx and passed as props.
- **Dual-mode storage.** Firebase cloud sync when authenticated; localStorage fallback when not. The `syncStatus` field on `Expense` tracks `'synced' | 'pending'`.
- **Offline-first.** Pending expenses queue locally and sync when back online.
- **Multi-currency.** Every expense stores `amount` (native), `amountINR`, and `amountUSD`. Exchange rates fetched from ExchangeRate-API with 1h (creation) / 24h (stats) caching.
- **One rule for what counts as spending.** `type` is absent (expense), `'credit'` (income), `'refund'` (subtracts from spending in its tag) or `'transfer'` (own money moving, e.g. card bill; not income or spending). Debits (or split parts) tagged `Investment` are not spending either. `spendFactor` / `spendParts` in `utils/money.ts` encode this rule. `spendExpenses` holds entries with a non-zero factor. Every total sums `spendFactor × amount`. Per-tag totals use `spendSign × amount × share` over `spendParts`.
- **Accounts** live in `preferences.accounts`. Entries carry `accountId` (and `toAccountId` for transfers). `utils/money.ts` computes balances, card bills, the bills list and the passbook (`accountLedger`) from an opening balance. The app stores none of these values. Alerts pick an account by `last4`.
- **Accounts from alerts** (`utils/accounts.ts`). The parser finds the bank (`constants/banks.ts`, sender first, UPI ids ignored) and a credit card flag. An imported entry with no matching account keeps `accountHint` (`{ last4, bank?, card? }`). `suggestAccounts` groups the open review batch and stored hints by last 4 digits; a group is a card when most of its alerts are. A bank alert that pays a card bill is not a card alert. Saving an account with last 4 digits (a suggestion or by hand) links the review rows and the hinted entries; the serializer drops the hint once an entry has an account. Entries imported before hints existed cannot link: they kept no alert text. "Not mine" hides a suggestion per device (`DISMISSED_ACCOUNTS_KEY`, by last 4 digits).
- **Account pick** (`pickAccount`): a new entry starts with the account used last for the same description, then (with a description) for the tag, then `preferences.defaultAccountId`. It is computed from expenses, nothing stored. The form stops this once the user or a pasted alert picks an account.
- **Balance from alerts.** `extractBalance` (emailParser) reads "Avl Bal" into `ParsedTransaction.balanceAfter`. On import (for ticked rows and also for unticked rows with a matched account, but not for pre-debit notices), and when a pasted alert is saved as a new entry, `applyAlertBalances` sets `openingBalance` / `openingDate` / `openingTime` of the matched bank or wallet account. Only an alert newer than the current opening date and time changes it. Cards are skipped (their alerts give the available limit). `openingTime` (HH:MM) lets later entries on the same day count (`inOpening` in `utils/money.ts`). A pasted alert sets it only when its last 4 digits matched the saved entry's account. A manual edit of the balance or date drops it, except a balance dated today: that gets the current time (`manualOpeningTime`).
- **Safe to spend** (`safeToSpend`, `nextPayday` in `utils/money.ts`, shown on MoneyView): budget left this month (or, without a budget, income less spending and investments since the last payday, else since the 1st) less recurring bills not paid before payday. Card bills are left out: card purchases already count as spending. Payday is the largest credit seen 3+ months in a row (`detectRecurring` with `credits`), else month end.
- **Money lent and borrowed** (`person`, `personAmount` on a debit or credit; absent amount = the full amount). `personShare` comes off before the tag shares, so `spendParts`, `spendFactor` and `investedShare` drop the person's part. On a credit, `incomeShare` drops it from income. Refunds and transfers ignore the person (form hides it, serializer drops it). `personBalances` = Σ debit parts − Σ credit parts per name (case-insensitive). The People card on MoneyView settles a balance with a prefilled entry.
- **Allocation and XIRR** (MoneyView): plain SVG donut of the sheet holdings by group, and by member when there are 2+. `weightedXirr` is a value-weighted mean of the sheet's per-holding XIRR, not a true portfolio XIRR.
- **Month summary and spending calendar** (StatsView, `utils/summary.ts`): `monthSummary` for the selected month; `defaultStatsMonth` opens on last month on days 1-7. `spendCalendar` shades days by quintile. A tap on a day sets the ListView date range to that day.
- **Merchant page** (`MerchantModal`, `merchantSummary`): the shop icon on a ListView row groups entries by `merchantKey(description)`. The 6-month chart is plain divs, so Recharts stays out of the main chunk.
- **Bulk edit** (ListView "Select"): `bulkEdit` in `utils/transactions.ts` builds the changes; `updateExpenses` / `deleteExpenses` write them in one atomic update (localStorage when signed out). Offline, `updateExpenses` refuses synced entries: RTDB keeps offline writes in memory only. A tag change skips split entries. A change to transfer removes splits.
- **Tag fix rule.** An edit that changes the tag offers a category rule (`ruleForTagFix`, put first so it wins) and then a retag of other entries with the same description (`entriesToRetag`, split entries excluded). Bulk writes go through `updateExpensesInFirebase` (one atomic update).
- **Imports share one pipeline** (`prepareImports` in App.tsx): category rules, remembered payee names, account by last 4 digits, card bill payments, duplicate flags. Gmail, SMS inbox and bank statement CSV (`utils/statement.ts`) imports all end in `TransactionReviewModal`. They get fixed ids (`gmail-`, `sms-`, `stmt-`), so a re-import overwrites.
- **Apps Script** (`google-apps-script.js`): export, `sheets` and `read` all go through `callScript` (`utils/netWorth.ts`): a text/plain POST, so the app reads the reply and shows refusals. The token goes in the body, never in a URL. The script refuses every action unless `token` equals the `READ_TOKEN` script property (no property = all refused). Optional `READ_SHEETS` limits which tabs `sheets`/`read` show. The `investments` action replaces the fixed `investments_mcp` tab (row 1 TOTAL formulas, row 2 header, rows 3+ holdings). `pr/portfolio/build_family_xlsx.py` pushes it. The net worth parser skips the TOTAL row because it finds the header first. Errors to callers are generic; details go to `console.error`. The script and the CSV export put `'` before text that starts with `= + - @` tab or CR (formula injection); the CSV import removes it.
- **Script URL and token** (Settings, one place): `preferences.exportUrl` (must match `SCRIPT_URL_PATTERN`; rules check the same pattern) and `preferences.scriptToken` (cloud only, not in localStorage). Older versions kept the token in `netWorth.token`; `useSettings` moves it to `scriptToken` in one write. JSON backups leave out the URL and the token, and a restore ignores them.
- **Net worth** reads one or more tabs of the export spreadsheet with the script token (`netWorth.sources`, at most 10; one currency for all tabs). Each tab has its own columns and an optional row limit. Any two of value, invested and gain give the third. No name column: rows take the tab name and a "Total" row is kept. No group column: the tab name is the group. The note column gives a small line under the holding. `sheetSources` reads the old single-tab fields (`sheet`, `nameColumn`, ...); a save writes `sources` and drops them. A refresh fails as a whole when one tab fails, so history never gets a partial total. `preferences.netWorth` caches the holdings and a monthly history. Sheet actions on MoneyView show only when signed in.
- **Household** (`hooks/useHousehold.ts`): members publish monthly totals (INR) to `households/{id}`; never transactions. The id is the invite code. `owner` (creator uid) is set on create and cannot change. The owner can remove other members and their totals; households without `owner` allow only self-leave. A removed member can join again with the code.
- **Sign-out and app lock reset** call `clearDeviceData` (App.tsx): `resetSettings` (useSettings) clears the settings in memory and runs `clearAppStorage` (`services/localStorage`), which removes every `moneytrack_` key (except theme and exchange rates), the `expense_gmail_` keys and the old `google_access_token` key. A new `moneytrack_` key is covered with no change. Signed in, `exportUrl` always comes from the cloud (`''` when missing).
- **Gmail token is in memory only** (`gmailService.ts`: `setGmailToken`/`getGmailToken`). The token can read the whole inbox, so the app does not put it in browser storage. It expires after 55 minutes, and a 401 clears it. After a reload or an expiry, the user taps "Sync with Gmail" again. The Firebase sign-in is separate and stays signed in.
- **App lock** (`hooks/useAppLock.ts`) is a per-device WebAuthn gate over the UI. No server verifies the signatures, so the lock does not protect stored data.
- **Untrusted alert text.** `parseTransactionEmail` reads only the first 4000 characters of the body and 300 of the subject, so a long hostile email cannot make the regexes slow. `buildIcs` turns line breaks into `\n` and removes other control characters.
- **Rules limits.** Users read only their own `allowedUsers` / `donationExclusions` entry. Household reads and summary writes need `allowedUsers`. Keys are bounded: SMS message ids (40, `[A-Za-z0-9_-]`), household summary tags (0-11), holdings (0-499), category rules (0-999), account and manual asset ids (40, `[A-Za-z0-9_-]`).
- **CI does not deploy Firebase rules.** After changing `firebase-rules.json`, paste it into the Firebase console (Realtime Database > Rules).
- **One serializer.** `toFirebaseExpense` / `fromFirebaseExpense` in `services/firebase/database.ts` are the only place an expense's RTDB shape is defined. Optional fields are omitted, never `undefined` (RTDB rejects undefined).
- **Serverless iPhone features.** Recurring expenses are created when the app opens (iOS gives web apps no background time). SMS import: an iOS Shortcuts automation POSTs to `smsInbox/{token}.json` with no auth; the token is a write-only capability enforced by rules. Receipts are compressed JPEG data URLs in RTDB (Firebase Storage needs the Blaze plan).
- **Backups.** CSV covers expenses only (works signed out). Full backup is JSON of `users/{uid}` expenses, recurring and preferences, without receipts or `smsInboxToken`. Both restores are one atomic `update()`, keep expense ids (only `local-`/`imported-` get push keys), keep `hasReceipt` only where the account has the photo, and never delete. Net worth history and manual assets merge by key; holdings come back only when the backup fetched them later.
- **Dark mode** is a palette-variable remap in `index.css` under `:root[data-theme='dark']`, set before first paint by the inline script in `index.html`. No `dark:` variants.

## Project Structure

```
src/
├── App.tsx                     # Main component, all orchestration
├── main.tsx                    # Entry point, service worker registration
├── types/
│   ├── index.ts                # Expense, FormState, UserPreferences, ViewType, FilterMode
│   └── gmail.ts                # Gmail-specific types
├── constants/
│   ├── tags.ts                 # 10 categories: Shopping, Food, Travel, Hospital, Wife, Baby, Me, Bills, Investment, Other
│   ├── currencies.ts           # 15 supported currencies
│   ├── storage.ts              # localStorage keys
│   ├── firebase.ts             # Firebase path constants
│   ├── csv.ts                  # CSV column definitions
│   ├── banks.ts                # Indian banks/issuers matched in alert text
│   └── donation.ts             # Donation feature config
├── hooks/
│   ├── useExpenses.ts          # Core: expense list, filtering, form state, CRUD dispatch
│   ├── useSettings.ts          # User prefs (currency, export URL, Gmail config)
│   ├── useGmailSync.ts         # Gmail OAuth + transaction parsing
│   ├── useExchangeRate.ts      # Rate fetching + caching
│   ├── useOnlineStatus.ts      # Navigator.onLine listener
│   ├── usePWAInstall.ts        # beforeinstallprompt handler
│   ├── useRecurring.ts         # Recurring rules + create due expenses on app open
│   └── useSmsInbox.ts          # iOS Shortcuts SMS inbox → review queue
├── services/
│   ├── firebase/
│   │   ├── auth.ts             # signInWithGoogle, handleSignOut, setupAuthStateListener
│   │   ├── database.ts         # CRUD: add/update/delete/subscribe/sync expenses, receipts
│   │   ├── recurring.ts        # Recurring rules + atomic materialization
│   │   ├── smsInbox.ts         # SMS inbox token + messages
│   │   └── initialization.ts   # Firebase app init guard
│   ├── gmail/
│   │   ├── gmailService.ts     # Gmail API fetch + parse pipeline
│   │   ├── emailParser.ts      # Extract amounts from email HTML/text
│   │   ├── transactionPatterns.ts  # Regex patterns for bank emails
│   │   └── tagMapper.ts        # Map parsed transactions to expense tags
│   ├── exchangeRate/index.ts   # Dual-URL fetch with fallback
│   ├── csv/index.ts            # Export/import CSV
│   └── localStorage/
│       ├── index.ts            # Expense persistence
│       └── gmailStorage.ts     # Gmail token/state persistence
├── views/
│   ├── AuthView/index.tsx      # Google Sign-In screen
│   ├── AddExpenseView/index.tsx # Create/edit expense form with autocomplete
│   ├── ListView/index.tsx      # Expense list, search, filters, pagination
│   ├── StatsView/index.tsx     # Monthly totals, yearly aggregation, trend charts
│   └── SettingsView/index.tsx  # Currency, export, Gmail sync, data management
├── components/
│   ├── common/
│   │   ├── ExpenseItem.tsx     # Single expense card (used in ListView)
│   │   ├── MerchantModal.tsx   # One merchant's totals, 6-month chart and entries
│   │   ├── LoadingSpinner.tsx
│   │   ├── NetworkStatusBadge.tsx
│   │   ├── DonationModal.tsx / DonationPrompt.tsx / DonationSection.tsx
│   ├── charts/
│   │   └── ExpenseTrendChart.tsx  # Recharts bar/line/area charts
│   ├── gmail/
│   │   ├── GmailSyncSection.tsx
│   │   ├── GmailPermissionDialog.tsx
│   │   └── TransactionReviewModal.tsx  # Shared by Gmail and SMS review (editable rows)
│   ├── settings/               # BudgetSettings, RecurringSettings, SmsInboxSettings, TripSettings
│   └── PWAInstallPrompt.tsx
├── utils/
│   ├── formatting.ts           # Date/number formatting helpers
│   ├── currencyUtils.ts        # Currency symbol/conversion helpers
│   ├── modal.ts                # Alert/confirm wrappers
│   ├── quickAdd.ts             # "450 swiggy" parsing, tag from history, favorites
│   ├── recurring.ts            # Due-month math for recurring rules
│   ├── transactions.ts         # Import pipeline steps, duplicates, rules from tag fixes
│   ├── accounts.ts             # Bank detection, account suggestions, account pick
│   ├── trips.ts                # Trip covering a date
│   ├── summary.ts              # Month summary, spending calendar
│   ├── image.ts                # Receipt photo compression
│   └── files.ts                # Share-sheet/download save, file picker
└── config/
    └── firebase.ts             # Firebase config from env vars
```

## Data Model

### Expense (Firebase path: `users/{uid}/expenses/{id}`)

| Field | Type | Notes |
|-------|------|-------|
| `id` | string | Firebase push key |
| `userId` | string | Auth UID |
| `amount` | number | In native currency |
| `currency` | string | 3-letter code (INR, USD, EUR, ...) |
| `amountINR` | number | Converted at creation time |
| `amountUSD` | number | Converted at creation time |
| `description` | string | Free text |
| `tag` | string | One of 9 categories (see `constants/tags.ts`) |
| `timestamp` | Date | JS Date |
| `dateStr` | string | `YYYY-MM-DD` |
| `timeStr` | string | `HH:MM` |
| `syncStatus` | `'synced' \| 'pending'` | Local-only field |
| `type` | `'credit'` (optional) | Income. Absent = expense |
| `tripId` | string (optional) | Key in `preferences.trips` |
| `hasReceipt` | boolean (optional) | Photo at `users/{uid}/receipts/{id}` |
| `accountId` / `toAccountId` | string (optional) | Key in `preferences.accounts` |
| `accountHint` | `{ last4, bank?, card? }` (optional) | Imports only, while no account matches the alert |
| `person` / `personAmount` | string 1-60 / number > 0 (optional) | Money lent (debit) or paid back (credit). No `personAmount` = full amount |

Ids: push keys, or deterministic `gmail-{emailId}`, `sms-{msgId}`, `rec-{ruleId}-{YYYY-MM}`.

### Other paths

| Path | Contents |
|------|----------|
| `users/{uid}/recurring/{id}` | Monthly rule; `lastGenerated` guards against re-creating deleted entries |
| `users/{uid}/receipts/{expenseId}` | `{ data: 'data:image/jpeg;base64,...', createdAt }`, loaded on demand |
| `smsInboxTokens/{token}` | Owner uid, or `"retired"` after a token change (no read rule). Rules refuse a claim of an existing entry and messages for a retired token |
| `smsInbox/{token}/{pushId}` | `{ text }`, anyone may create if the token is registered; only the owner reads/deletes |

### UserPreferences (Firebase path: `users/{uid}/preferences`)

Currency, exportUrl, scriptToken (Apps Script token, never in backups), statsCurrency, gmailSync settings, `budgets` (`{ currency, total?, tags?: [{tag, amount}] }`), `trips`, `smsInboxToken`, `merchantAliases` (`{ [merchantKey]: { description, tag } }`, learned when a payee is renamed during import review). `accounts` (`openingTime` is set by alert balances and by a hand-set balance dated today), `defaultAccountId` (account new entries start with), `categoryRules`. Theme is per device (localStorage only).

## External Integrations

| Service | Purpose | Config |
|---------|---------|--------|
| Firebase Realtime DB | Cloud storage + real-time sync | `VITE_FIREBASE_*` env vars |
| Firebase Auth | Google OAuth Sign-In | Same Firebase project |
| ExchangeRate-API | Live currency conversion | No key needed (free tier) |
| Gmail API | Parse bank transaction emails | Firebase Google sign-in with the `gmail.readonly` scope (no extra env vars) |
| Google Apps Script | Export to Google Sheets, net worth read | Script URL and script token in Settings; `READ_TOKEN` script property |

## Conventions

- **File organization:** Each view is a folder under `views/` with `index.tsx`. Reusable components go in `components/common/`. Feature-specific components get their own subfolder (`components/gmail/`, `components/charts/`).
- **State pattern:** Custom hooks in `hooks/` encapsulate related state + logic. App.tsx composes them and passes results as props. No context providers or global stores.
- **Styling:** Tailwind utility classes inline. Tag colors defined in `constants/tags.ts` as Tailwind class strings. No CSS modules or styled-components.
- **Constants:** All magic strings, keys, and config values live in `constants/`. Never hardcode in components.
- **Services:** Side-effect code (Firebase, API calls, localStorage) isolated in `services/`. Hooks call services; components never call services directly.
- **Types:** All shared interfaces in `types/index.ts`. Gmail-specific types in `types/gmail.ts`.
- **Tests** are in `tests/` (Vitest): `npm test`. Fixtures in `tests/fixtures.ts` are made up; never paste real alerts or balances. `tests/database.test.ts` fails when the serializer writes a field that `firebase-rules.json` does not accept.
- **Writing style: ASD-STE100 Simplified Technical English, about 80% strict.** This applies to all human-language text in the repo: code comments, JSDoc, docs (README, CLAUDE.md), commit messages and PR text. Follow the main rules:
  - One idea per sentence. Keep sentences short: 20 words or fewer for instructions, 25 for descriptions.
  - Use the active voice and the present tense where possible.
  - Use one word for one meaning. Use the same term for the same thing every time.
  - Write instructions as commands: "Run X", not "X should be run".
  - Keep noun clusters to 3 words or fewer.
  - Use a pronoun only when it has one clear referent.

  "80%" means: use the STE rules by default, but do not force them. Keep exact technical terms, API names, code identifiers and error strings. Break a rule when the STE form is less clear or much longer.
- **Authorship:** do not add an AI tool as author or co-author. No `Co-Authored-By:` trailer for an AI in commits, and no "Generated with …" line in PR text.

## Common Tasks

### Adding a new expense category (tag)
1. Add the tag name to the `TAGS` array in [constants/tags.ts](src/constants/tags.ts)
2. Add a color entry to `TAG_COLORS` in the same file
3. Update `firebase-rules.json` validation if tag validation is strict

### Adding a new view
1. Create `src/views/NewView/index.tsx`
2. Add the view name to `ViewType` union in [types/index.ts](src/types/index.ts)
3. Add navigation case in App.tsx's view rendering switch
4. Add a nav button in App.tsx's bottom navigation bar

### Adding a new currency
1. Add to the currencies list in [constants/currencies.ts](src/constants/currencies.ts)
2. ExchangeRate-API already supports most ISO 4217 codes

### Modifying Firebase schema
1. Update TypeScript interfaces in `types/index.ts`
2. Update `services/firebase/database.ts` CRUD functions
3. Update `firebase-rules.json` validation rules
4. Handle migration for existing data if needed

## Deployment

- **Target:** GitHub Pages at `/expense-manager/` base path
- **CI/CD:** GitHub Actions (see `.github/`)
- **Manual:** `npm run deploy` pushes built `/dist` to `gh-pages` branch
- **Base path:** Set in `vite.config.ts` as `/expense-manager/`
- **Firebase rules first:** publish `firebase-rules.json` in the Firebase console before deploying app changes that write new fields or paths (`$other: false` rejects unknown fields). Rule changes are additive, so the old app keeps working.
- **Service worker:** bump `CACHE_NAME` in `public/service-worker.js` when changing it. Paths are relative to its `/expense-manager/` scope; navigations are network-first.
