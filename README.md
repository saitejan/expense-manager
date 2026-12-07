# ExpenseManager

A modern, feature-rich expense tracking Progressive Web App built with React, TypeScript, and Vite. Track your expenses seamlessly across devices with optional cloud sync, multi-currency support, and powerful analytics.

![Landing Page](./src/assets/demo_images/landing_page.png)

## ✨ Features

### 🚀 Core Capabilities
- **🔓 No sign-in required**: Start tracking immediately — all data stored locally in your browser
- **☁️ Optional cloud sync**: Sign in with Google for Firebase backup and multi-device synchronization
- **💱 Multi-currency support**: Track expenses in 15+ currencies (INR, USD, EUR, GBP, JPY, and more)
- **📊 Live exchange rates**: Real-time currency conversion powered by ExchangeRate-API
- **📱 Progressive Web App**: Install on any device for a native app experience
- **🔌 Full offline support**: Work seamlessly offline with automatic sync when reconnected
- **📈 Advanced analytics**: Interactive trend charts with daily, weekly, and monthly views
- **📤 Multiple export options**: Export to CSV or Google Sheets
- **🏷️ Smart categorization**: Predefined tags for quick expense organization

### 🏦 Accounts, Net Worth & Bills
- **Accounts & cards**: tag each entry with a bank account, card, cash or wallet. The app matches alerts to an account by its last 4 digits
- **Accounts from alerts**: imported alerts name banks and last 4 digits. The app suggests each account you have not added ("HDFC Bank ••1234 · 14 alerts"). One tap adds it and links its past imported entries. "Not mine" hides a suggestion on this device
- **Fast account pick**: up to 6 accounts show as one-tap chips. New entries start with the account used last for the same description, then for the tag, then your default account (star it in Settings)
- **Passbook**: tap an account on the Money tab to see its entries, newest first, with the balance after each one. Filter Transactions by account too
- **Balances & card bills**: from an opening balance; credit cards show amount owed, limit used, statement due and due date
- **Balance from alerts**: an imported or pasted bank/wallet alert with "Avl Bal" sets the account balance. The newest alert wins
- **Safe to spend**: the Money tab shows "₹X left · ₹Y/day until payday". Payday is your largest monthly income (3+ months in a row), else month end
- **Transfers & refunds**: card bill payments and own-account moves do not count as spending. Refunds reduce spending in their tag
- **Investments**: entries tagged Investment show as "Invested" in the monthly cash flow, not as spending
- **Net worth**: reads your holdings tab (e.g. an INDmoney export) from the Google Sheet of your export script. Adds account balances and manual assets/loans, and keeps a monthly history. An allocation donut shows the holdings by group (and by family member). With an XIRR column, the app shows a value-weighted XIRR per group and overall (an estimate, not a true portfolio XIRR)
- **Money lent and borrowed**: on an expense, tap "Paid for someone" and enter the name and their part. On income, tap "From someone". That part is not spending or income. The People card on the Money tab shows who owes whom, with a Settle button
- **Bills this month**: recurring entries and card bills as paid / upcoming / overdue, exportable to your phone's Calendar with reminders
- **Bank statement CSV import**: most Indian bank formats. You review the rows like Gmail/SMS imports, with duplicate detection
- **Split entries** across tags, **notes**, **auto-categorize rules** (after you change the tag of an entry, the app offers a rule and a retag of past entries with the same description), **plain-language search** ("swiggy last month", ">500")
- **Merchant page**: tap the shop icon on an entry to see the total, average, last 6 months and all entries for that description
- **Bulk edit**: tap Select on Transactions to change the tag, account or type of many entries, or delete them
- **Subscription detection**: the app suggests payments seen 3+ months in a row as recurring
- **Household**: share monthly totals (never transactions) with a partner
- **Face ID / Touch ID lock** on this device

### 💰 Multi-Currency Features
- Support for 15 popular currencies with proper symbols and formatting
- Live exchange rate conversion for accurate cross-currency totals
- Per-expense currency selection
- Statistics view with currency conversion toggle
- Automatic rate updates when online

### 📊 Statistics & Analytics
- **Yearly overview**: Grid view of all 12 months with total spending per month
- **Monthly details**: Detailed expense list for selected month
- **Month summary**: spending vs last month, top 3 merchants, the largest tag change, money saved and the net worth change. On days 1-7 the Stats tab opens on last month
- **Spending calendar**: each day shaded by spending. Tap a day to see its entries
- **Trend charts**: Interactive visualizations with:
  - Time period selection (7 days, 30 days, 90 days, 1 year, all time)
  - Chart type toggle (bar chart, line chart, area chart)
  - Daily, weekly, and monthly aggregation views
  - Hover tooltips with detailed breakdowns
- **Currency conversion**: View statistics in any supported currency with live rates

### 🎨 Modern UI/UX
- Clean, responsive design that works on all devices
- Smooth animations and transitions
- Tag-based color coding for visual expense categorization
- Online/offline status indicator
- Pending sync status badges
- Dark mode support (system preference)

## 📸 Screenshots

### Home Page
![Home Page - Track your expenses with an intuitive interface](./src/assets/demo_images/home_page.png)

### Add Expense
![Add Expense - Quick entry with multi-currency support](./src/assets/demo_images/add_expense.png)

### Expenses List
![Expenses List - View and manage all your transactions](./src/assets/demo_images/expenses_list.png)

### Statistics Overview
![Statistics - Comprehensive yearly and monthly overview](./src/assets/demo_images/stats.png)

### Trend Charts
![Trend Charts - Visualize spending patterns over time](./src/assets/demo_images/trends_1.png)

### Advanced Analytics
![Advanced Analytics - Multiple chart types and time periods](./src/assets/demo_images/trends_2.png)

### Settings
![Settings - Customize currency and manage your data](./src/assets/demo_images/settings.png)

## 🎯 Usage Modes

| Feature | Local-Only Mode | Cloud Sync Mode |
|---------|----------------|-----------------|
| Add/view/edit/delete expenses | ✅ | ✅ |
| Multi-currency support | ✅ | ✅ |
| Live exchange rates | ✅ | ✅ |
| Statistics & trend charts | ✅ | ✅ |
| CSV export/import | ✅ | ✅ |
| Google Sheets export | ✅ | ✅ |
| PWA installation | ✅ | ✅ |
| Multi-device access | ❌ | ✅ |
| Cloud backup | ❌ | ✅ |
| Google sign-in | ❌ | ✅ |
| Setup required | ❌ | ✅ (Firebase config) |

## 🚀 Quick Start

### 1. Clone and Install

```bash
cd ExpenseManager/expense-manager
npm install
```

### 2. Configure Environment (Optional for Cloud Sync)

Create a `.env.local` file from the template:

```bash
cp .env.example .env.local
```

Edit `.env.local` with your Firebase credentials:

```env
VITE_FIREBASE_API_KEY=your_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_auth_domain
VITE_FIREBASE_DATABASE_URL=your_database_url
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_storage_bucket
VITE_FIREBASE_MESSAGING_SENDER_ID=your_messaging_sender_id
VITE_FIREBASE_APP_ID=your_app_id
```

> **Note**: The app works perfectly without Firebase configuration in local-only mode!

### 3. Run Development Server

```bash
npm run dev
```

Open the printed URL (usually `http://localhost:5173`) in your browser.

### 4. Build for Production

```bash
npm run build
npm run preview
```

## 🔧 Firebase Setup (Optional)

To enable cloud sync and multi-device access:

1. Create a [Firebase project](https://console.firebase.google.com/)
2. Enable **Realtime Database** with these security rules:

```json
{
  "rules": {
    "users": {
      "$uid": {
        ".read": "$uid === auth.uid",
        ".write": "$uid === auth.uid"
      }
    }
  }
}
```

3. Enable **Authentication** with the **Google** provider
4. Copy your Firebase config from **Project Settings > General**
5. Add the values to `.env.local`

Data is stored under `users/{uid}/expenses` in the Realtime Database.

For the full validation rules, publish `firebase-rules.json` in the Firebase console. Publish it again after an update that adds fields (for example `accountHint` on expenses and `defaultAccountId` in preferences). The rules reject unknown fields. CI does not publish the rules: paste the file into **Realtime Database > Rules** before you deploy the app.

## 📦 Supported Currencies

The app supports 15 popular currencies with live exchange rates:

- 🇮🇳 INR (Indian Rupee)
- 🇺🇸 USD (US Dollar)
- 🇪🇺 EUR (Euro)
- 🇬🇧 GBP (British Pound)
- 🇯🇵 JPY (Japanese Yen)
- 🇨🇳 CNY (Chinese Yuan)
- 🇦🇺 AUD (Australian Dollar)
- 🇨🇦 CAD (Canadian Dollar)
- 🇨🇭 CHF (Swiss Franc)
- 🇸🇬 SGD (Singapore Dollar)
- 🇦🇪 AED (UAE Dirham)
- 🇸🇦 SAR (Saudi Riyal)
- 🇰🇷 KRW (South Korean Won)
- 🇧🇷 BRL (Brazilian Real)
- 🇲🇽 MXN (Mexican Peso)

Exchange rates are fetched from [ExchangeRate-API](https://www.exchangerate-api.com/) and cached for 24 hours.

## 🏷️ Expense Categories

Predefined tags for quick categorization:

- 🛍️ Shopping
- 🍔 Food
- ✈️ Travel
- 🏥 Hospital
- 💝 Wife
- 👶 Baby
- 👤 Me
- 📄 Bills
- 📌 Other

Each tag has a unique color for easy visual identification.

## 📤 Export Options

### CSV Export
- Export all expenses to CSV format
- Import CSV files to restore or migrate data
- Format: `id,userId,amount,currency,description,tag,timestamp,dateStr,timeStr,syncStatus`

### Google Sheets Export
- One-click export to Google Sheets
- Automatic formatting with headers
- Text that a spreadsheet could run as a formula (starts with `=`, `+`, `-`, `@`) gets a leading `'`. CSV backups do the same; the CSV import removes it.

Setup:
1. Paste `google-apps-script.js` into a new Apps Script project (bound to your spreadsheet).
2. Project Settings > Script Properties: add `READ_TOKEN` = a random string of 24 to 200 characters. Optional: `READ_SHEETS` = comma-separated tabs that net worth may read.
3. Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone). To update the script later, use Deploy > Manage deployments > Edit > New version. The URL stays the same.
4. In the app: Settings > paste the Web App URL (`https://script.google.com/macros/s/.../exec`) and the same value in **Script token**.

The script refuses every request (export and net worth) without the token. The app shows the script's reply, so a wrong token or URL shows as an error. JSON backups do not include the URL or the token.

## 🌐 Deployment

### GitHub Pages with GitHub Actions

Create `.github/workflows/deploy.yml`:

```yaml
name: Deploy to GitHub Pages

on:
  push:
    branches: [main]

jobs:
  build-and-deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3

      - name: Set up Node.js
        uses: actions/setup-node@v3
        with:
          node-version: '18'

      - name: Install dependencies
        run: cd ExpenseManager/expense-manager && npm ci

      - name: Build app
        run: cd ExpenseManager/expense-manager && npm run build
        env:
          VITE_FIREBASE_API_KEY: ${{ secrets.FIREBASE_API_KEY }}
          VITE_FIREBASE_AUTH_DOMAIN: ${{ secrets.FIREBASE_AUTH_DOMAIN }}
          VITE_FIREBASE_DATABASE_URL: ${{ secrets.FIREBASE_DATABASE_URL }}
          VITE_FIREBASE_PROJECT_ID: ${{ secrets.FIREBASE_PROJECT_ID }}
          VITE_FIREBASE_STORAGE_BUCKET: ${{ secrets.FIREBASE_STORAGE_BUCKET }}
          VITE_FIREBASE_MESSAGING_SENDER_ID: ${{ secrets.FIREBASE_MESSAGING_SENDER_ID }}
          VITE_FIREBASE_APP_ID: ${{ secrets.FIREBASE_APP_ID }}

      - name: Deploy to GitHub Pages
        uses: peaceiris/actions-gh-pages@v3
        with:
          github_token: ${{ secrets.GITHUB_TOKEN }}
          publish_dir: ExpenseManager/expense-manager/dist
```

**Add GitHub Secrets**: Go to **Settings > Secrets and variables > Actions** and add all `FIREBASE_*` variables.

### Manual Deployment with gh-pages

```bash
npm run build
npx gh-pages -d dist --remote origin
```

Configure GitHub Pages to serve from the `gh-pages` branch.

## 🗂️ Project Structure

```
expense-manager/
├── src/
│   ├── App.tsx                 # Main application component
│   ├── components/             # Reusable components
│   │   ├── charts/            # Chart components (trend visualization)
│   │   ├── common/            # Common UI components
│   │   ├── layout/            # Layout components
│   │   └── PWAInstallPrompt.tsx
│   ├── views/                 # Main view components
│   │   ├── AddExpenseView/    # Add/edit expense form
│   │   ├── AuthView/          # Authentication view
│   │   ├── ListView/          # Expense list view
│   │   ├── SettingsView/      # Settings and data management
│   │   └── StatsView/         # Statistics and analytics
│   ├── services/              # Business logic and API services
│   │   ├── currencyService.ts # Exchange rate fetching
│   │   ├── expenseService.ts  # Expense CRUD operations
│   │   ├── firebaseService.ts # Firebase integration
│   │   └── storageService.ts  # LocalStorage management
│   ├── hooks/                 # Custom React hooks
│   ├── utils/                 # Utility functions
│   ├── constants/             # App constants (currencies, tags, etc.)
│   ├── types/                 # TypeScript type definitions
│   └── assets/                # Images and static assets
├── public/                    # Static files
└── dist/                      # Production build output
```

## 💾 Data Model

### Expense Object

```typescript
interface Expense {
  id: string;              // Unique identifier
  userId: string;          // User ID (for cloud sync)
  amount: number;          // Expense amount
  currency: string;        // Currency code (e.g., 'USD', 'INR')
  description: string;     // Expense description
  tag: string;            // Category tag
  timestamp: number;       // Unix timestamp
  dateStr: string;        // Formatted date (YYYY-MM-DD)
  timeStr: string;        // Formatted time (HH:MM)
  syncStatus: 'synced' | 'pending';  // Cloud sync status
}
```

### Storage

- **LocalStorage key**: `moneytrack_local_expenses`
- **Firebase path**: `users/{uid}/expenses/{expenseId}`
- **Exchange rates cache**: `expense_exchange_rates` (24-hour TTL)

## 🔄 Offline Sync Behavior

1. **Offline mode**: All operations work normally, expenses marked as `pending`
2. **Coming online**: Automatic sync of pending expenses to Firebase
3. **Conflict resolution**: Local changes take precedence
4. **Status indicator**: Visual feedback for online/offline state

## 🛠️ Tech Stack

- **Frontend**: React 18 + TypeScript
- **Build tool**: Vite
- **Styling**: Tailwind CSS
- **Charts**: Recharts
- **Backend**: Firebase Realtime Database
- **Auth**: Firebase Authentication (Google)
- **PWA**: Vite PWA Plugin
- **Icons**: Lucide React
- **Currency API**: ExchangeRate-API

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/amazing-feature`
3. Make your changes and test locally with `npm run dev`
4. Commit your changes: `git commit -m 'Add amazing feature'`
5. Push to the branch: `git push origin feature/amazing-feature`
6. Open a Pull Request

## 📝 License

This project is open source and available for personal use.

## 🙏 Acknowledgments

- Exchange rates provided by [ExchangeRate-API](https://www.exchangerate-api.com/)
- Icons by [Lucide](https://lucide.dev/)
- Charts powered by [Recharts](https://recharts.org/)

---

**Made with ❤️ for better expense tracking**
