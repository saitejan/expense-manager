# Money Track

[![CI](https://github.com/saitejan/expense-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/saitejan/expense-manager/actions/workflows/ci.yml)

An expense tracker for the phone that reads Indian bank alerts, so you type less. It turns a pasted bank SMS, a statement CSV or Gmail alerts into entries, then shows what you spent, which card bills are due and how much is safe to spend until payday.

**[Open the app](https://saitejan.github.io/expense-manager/)** and tap "Continue with Local Storage". No account is needed, and your entries stay in your browser. To see it with data, load [`docs/demo-data.csv`](docs/demo-data.csv) from Settings > Load CSV (the entries are made up).

| Transactions | Stats | Money |
|---|---|---|
| ![Transactions with a monthly budget](docs/transactions.png) | ![Spending per month](docs/stats.png) | ![Safe to spend, and who owes whom](docs/money.png) |

## What it does

- **Reads bank alerts.** Amount, payee, account and balance from HDFC, ICICI, SBI, Axis, Kotak and other formats. OTPs, declined payments and pre-debit notices are not counted.
- **Imports statements.** CSV files from most Indian banks. You review every row first, and likely duplicates are flagged.
- **Counts spending once.** Card bill payments, own-account transfers, investments and money lent to a friend are not spending. Refunds reduce it.
- **Tracks accounts and cards.** Balances, a passbook per account, card statement and due dates, and bills for the month.
- **Shows where the money goes.** Budgets, a spending calendar, trends, splits across tags, trips, and search like `swiggy last month` or `>500`.
- **Works in 15 currencies**, with daily exchange rates.
- **Works offline** and installs on the home screen. Sign-in with Google is optional and adds sync across devices, recurring entries, receipts and a shared household total.

## Run it

Needs Node 22.

```bash
git clone https://github.com/saitejan/expense-manager.git
cd expense-manager
npm install
npm run dev
```

It runs without any settings in local-only mode. For cloud sync, see [Firebase setup](#firebase-setup).

| Command | What it does |
|---|---|
| `npm test` | Unit tests (Vitest) |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, app and tests |
| `npm run build` | Type check and production build |

CI runs lint, tests and the build on every pull request. A push to `main` also publishes to GitHub Pages, only when those pass.

## How it is built

React 19, TypeScript, Vite, Tailwind CSS, Recharts, and Firebase (Realtime Database and Google sign-in).

- **Money rules live in one place.** [`src/utils/money.ts`](src/utils/money.ts) decides what counts as spending, and every total, chart and budget uses it.
- **Import text is untrusted.** Alerts are cut to a fixed length before the regexes run, and CSV exports defuse text that a spreadsheet could run as a formula.
- **The database rejects what the app does not expect.** [`firebase-rules.json`](firebase-rules.json) checks every field, and a test fails when the app writes a field that the rules do not allow.
- **The Gmail token stays in memory.** It is never written to browser storage.

Design notes for contributors are in [`CLAUDE.md`](CLAUDE.md).

## Firebase setup

Only for cloud sync.

1. Create a [Firebase project](https://console.firebase.google.com/). Enable **Authentication** with Google, and **Realtime Database**.
2. Run `cp .env.example .env.local` and fill in the values from Project settings > General.
3. Paste `firebase-rules.json` into Realtime Database > Rules. Do this again after an update that changes the file, because CI does not publish it.
4. Allow yourself in. The rules only accept listed users: sign in once, copy your UID from Authentication > Users, and add `allowedUsers/<your uid>: true` in the database.

To deploy your own copy, add the `FIREBASE_*` values as repository secrets (names in [`ci.yml`](.github/workflows/ci.yml)) and set GitHub Pages to serve the `gh-pages` branch.

## Google Sheets export and net worth

Optional, and needs sign-in. The script reads your holdings tab for the net worth screen, and receives exports.

1. Paste [`google-apps-script.js`](google-apps-script.js) into an Apps Script project bound to your spreadsheet.
2. In Project Settings > Script Properties, add `READ_TOKEN` with a random value of 24 to 200 characters. Add `READ_SHEETS` (tab names, comma-separated) to limit what the app may read.
3. Deploy as a web app: execute as you, access for anyone. The script refuses every request without the token.
4. In the app, open Settings and enter the web app URL and the same token.

## Licence

[MIT](LICENSE)
