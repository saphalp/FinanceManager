# Pocket Money

Personal finance, cash-flow, debt payoff, and investment portfolio tracker built with Next.js, Tailwind CSS, and Supabase Postgres.

## Features

- **Dashboard (`/`):** Real-time **Money In**, **Money Out**, and **Safe to Spend** summary, cash-flow projection chart, spending-by-category pie chart, 30-day upcoming bills timeline, and attention alerts.
- **Transactions (`/transactions`):** Searchable, paginated ledger with global date presets (`This month`, `Last 30 days`, `YTD`, `Custom`), split transactions, CSV import/export, saved merchant rules, and an incremental categorization model that learns from your edits.
- **Stocks & Holdings (`/stocks`):** Brokerage tracking via Plaid Investments (including Update Mode consent for already-linked brokerages like Robinhood) and manual holdings entry, asset allocation (`By Type` / `By Ticker`), unrealized gain/loss, concentration & cash-drag alerts, trailing 90-day brokerage activity, and an interactive compounding growth simulator.
- **Budgets & Goals (`/budgets`, `/goals`):** Monthly category limits with pace-vs-month-elapsed tracking, optional rollover balances, and savings goal target-date projections.
- **Debts (`/debts`):** Unified credit cards, auto loan, and personal debts tracker, utilization overview, Avalanche vs. Snowball payoff simulator, and a category cashback card optimizer.
- **Accounts, Income & Connections (`/connect`, `/assets`, `/income`):** Plaid & SimpleFIN account syncing, net worth tracking, and paycheck/tax breakdown.
- **Talk to Penny:** Floating financial assistant backed by the Gemini API (with a deterministic local fallback if no API key is configured).

## Tech Stack

- **Framework:** Next.js 16 (App Router) + React 19 + TypeScript
- **Styling:** Tailwind CSS v4 + Geist (`sans`, `mono`, `serif`) + `lucide-react`
- **Database:** Supabase Postgres (`@supabase/supabase-js`)
- **Integrations (Optional):** Plaid API, SimpleFIN Bridge, Google Gemini API

## Prerequisites

- **Node.js:** v22.6+ or v24+ recommended (`npm test` uses Node's built-in TypeScript stripping with `node --test tests/*.test.ts`)
- **Supabase account:** [supabase.com](https://supabase.com) (free tier works)
- **Optional:** [Plaid Developer account](https://dashboard.plaid.com) for automated bank/brokerage syncing
- **Optional:** [Google AI Studio API key](https://aistudio.google.com) for Gemini responses in Talk to Penny

## Quick Start

### 1. Clone and install dependencies

```bash
git clone <your-repo-url>
cd FinanceManager
npm install
```

### 2. Set up the Supabase database

1. Create a new project in the [Supabase Dashboard](https://supabase.com/dashboard).
2. Open **SQL Editor → New query**.
3. Copy the entire contents of [`supabase/schema.sql`](./supabase/schema.sql), paste it into the editor, and click **Run**.

This creates all 12 required tables (`tax_settings`, `credit_cards`, `auto_loans`, `personal_debts`, `debt_payment_logs`, `bank_accounts`, `transactions`, `category_rules`, `budgets`, `goals`, `monthly_snapshots`, and `connections`).

> **Note:** On first boot, the app automatically seeds sample data if `tax_settings` is empty so you can explore the UI right away. You can clear all sample records anytime from **Bank Connections (`/connect`)**.

### 3. Configure environment variables

Copy the example environment file:

```bash
cp .env.example .env.local
```

Fill in `.env.local`:

```env
# Required — Supabase (Dashboard -> Connect / Project Settings -> API)
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-or-anon-key
# Recommended server key (especially if Row-Level Security is enabled on tables)
SUPABASE_SECRET_KEY=your-service-role-or-secret-key

# Optional — Passcode gate for the web app (recommended if deploying publicly)
APP_PASSCODE=choose-a-passcode

# Optional — Plaid bank & brokerage sync
PLAID_CLIENT_ID=your-plaid-client-id
PLAID_SECRET=your-plaid-secret
PLAID_ENV=sandbox
# Required for Production OAuth institutions (e.g., Chase, Capital One, Bank of America)
PLAID_REDIRECT_URI=http://localhost:3000/connect

# Optional — Talk to Penny LLM answers (falls back to built-in local Q&A if unset)
GEMINI_API_KEY=your-gemini-api-key
# Optional model override (defaults to gemini-2.5-flash)
GEMINI_MODEL=gemini-2.5-flash

# Optional — Scheduled Vercel Cron & Plaid real-time webhooks for automatic sync
CRON_SECRET=choose-a-random-secret
PLAID_WEBHOOK_URL=https://your-app.vercel.app/api/connections/plaid/webhook
```

#### Notes on environment variables
- **Supabase:** You can use either `NEXT_PUBLIC_SUPABASE_URL` or `SUPABASE_URL`, and either `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- **SimpleFIN:** No environment variables are needed — paste a SimpleFIN setup token directly on `/connect`.
- **Plaid Production OAuth:** Production Plaid rejects `http://` redirect URIs. Use an `https://` URL (such as your Vercel domain or an `ngrok` HTTPS tunnel during local testing).

### 4. Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). If `APP_PASSCODE` is set, you'll be prompted to unlock at `/login`.

## Deploying to Vercel + Configuring Plaid Redirect URI

1. Push your fork/clone to GitHub and import the repository in [Vercel](https://vercel.com).
2. Add all environment variables from `.env.local` in **Vercel → Project Settings → Environment Variables**.
3. Set `PLAID_REDIRECT_URI` to your deployed `/connect` URL:
   ```env
   PLAID_REDIRECT_URI=https://<your-app>.vercel.app/connect
   ```
4. In the [Plaid Dashboard](https://dashboard.plaid.com), go to **Build → API → Allowed redirect URIs** (or **Team Settings → API**), add the exact same `https://<your-app>.vercel.app/connect` URL, and save.
5. Redeploy so Vercel picks up the updated environment variables.

## Automatic Transaction Syncing

Connected Plaid and SimpleFIN institutions stay up-to-date automatically in three ways:
1. **Auto-sync on app open & focus:** Opening the app (or returning to the tab) automatically calls `POST /api/connections/sync` in the background if any connection hasn't synced in the last 30 minutes, and refreshes while the tab stays open. You can also click the sync status pill in the top bar anytime.
2. **Scheduled Cron (`vercel.json`):** `vercel.json` configures a daily cron job calling `GET /api/connections/sync`. Add `CRON_SECRET` in Vercel Environment Variables if `APP_PASSCODE` is enabled.
3. **Plaid Webhooks (Real-time):** Set `PLAID_WEBHOOK_URL=https://<your-app>.vercel.app/api/connections/plaid/webhook` before linking new accounts (or configure the webhook on existing items) so Plaid pushes new transaction updates immediately.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js development server |
| `npm run build` | Build the production bundle (`next build --webpack`) |
| `npm run start` | Run the compiled production server |
| `npm run lint` | Run ESLint across the repository |
| `npm test` | Run unit tests (`node --test tests/*.test.ts`) |
