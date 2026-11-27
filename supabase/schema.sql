-- FinanceManager Postgres Schema (Supabase)
-- Note: The app also runs these CREATE TABLE IF NOT EXISTS statements automatically on first boot.

CREATE TABLE IF NOT EXISTS tax_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  gross_annual DOUBLE PRECISION NOT NULL,
  state_code TEXT NOT NULL DEFAULT 'LA',
  filing_status TEXT NOT NULL DEFAULT 'single',
  pre_tax_401k_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
  pre_tax_hsa_annual DOUBLE PRECISION NOT NULL DEFAULT 0,
  pre_tax_health_monthly DOUBLE PRECISION NOT NULL DEFAULT 0,
  pay_frequency TEXT NOT NULL DEFAULT 'biweekly',
  monthly_extra_debt_budget DOUBLE PRECISION NOT NULL DEFAULT 1400,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS credit_cards (
  id SERIAL PRIMARY KEY,
  external_id TEXT UNIQUE,
  name TEXT NOT NULL,
  issuer TEXT NOT NULL,
  last4 TEXT NOT NULL,
  balance DOUBLE PRECISION NOT NULL,
  credit_limit DOUBLE PRECISION NOT NULL,
  apr DOUBLE PRECISION NOT NULL,
  min_payment DOUBLE PRECISION NOT NULL,
  due_day INTEGER NOT NULL,
  statement_day INTEGER NOT NULL,
  rewards_json TEXT NOT NULL,
  color TEXT NOT NULL,
  connection_status TEXT NOT NULL DEFAULT 'manual',
  last_synced_at TEXT,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS auto_loans (
  id SERIAL PRIMARY KEY,
  lender TEXT NOT NULL,
  vehicle_name TEXT NOT NULL,
  original_amount DOUBLE PRECISION NOT NULL,
  current_balance DOUBLE PRECISION NOT NULL,
  apr DOUBLE PRECISION NOT NULL,
  monthly_payment DOUBLE PRECISION NOT NULL,
  due_day INTEGER NOT NULL,
  term_months INTEGER NOT NULL,
  remaining_months INTEGER NOT NULL,
  estimated_vehicle_value DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS personal_debts (
  id SERIAL PRIMARY KEY,
  person_name TEXT NOT NULL,
  balance DOUBLE PRECISION NOT NULL,
  original_amount DOUBLE PRECISION NOT NULL,
  due_note TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 1,
  notes TEXT NOT NULL DEFAULT '',
  direction TEXT NOT NULL DEFAULT 'owed_by_me',
  updated_at TEXT NOT NULL
);

ALTER TABLE personal_debts ADD COLUMN IF NOT EXISTS direction TEXT NOT NULL DEFAULT 'owed_by_me';

CREATE TABLE IF NOT EXISTS debt_payment_logs (
  id SERIAL PRIMARY KEY,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  target_name TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  paid_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bank_accounts (
  id SERIAL PRIMARY KEY,
  external_id TEXT UNIQUE,
  name TEXT NOT NULL,
  institution TEXT NOT NULL,
  account_type TEXT NOT NULL,
  last4 TEXT NOT NULL,
  balance DOUBLE PRECISION NOT NULL,
  apy DOUBLE PRECISION NOT NULL DEFAULT 0,
  is_liquid BOOLEAN NOT NULL DEFAULT TRUE,
  connection_status TEXT NOT NULL DEFAULT 'manual',
  last_synced_at TEXT
);

CREATE TABLE IF NOT EXISTS transactions (
  id SERIAL PRIMARY KEY,
  external_id TEXT UNIQUE,
  account_id INTEGER,
  card_id INTEGER,
  account_name TEXT NOT NULL,
  date TEXT NOT NULL,
  merchant TEXT NOT NULL,
  category TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  type TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  splits_json TEXT,
  tags_json TEXT
);

ALTER TABLE transactions ADD COLUMN IF NOT EXISTS splits_json TEXT;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS tags_json TEXT;

CREATE TABLE IF NOT EXISTS category_rules (
  id SERIAL PRIMARY KEY,
  merchant_pattern TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS budgets (
  id SERIAL PRIMARY KEY,
  category TEXT NOT NULL,
  monthly_limit DOUBLE PRECISION NOT NULL,
  is_essential BOOLEAN NOT NULL DEFAULT TRUE,
  spend_category TEXT NOT NULL DEFAULT 'other',
  rollover BOOLEAN NOT NULL DEFAULT FALSE
);

ALTER TABLE budgets ADD COLUMN IF NOT EXISTS rollover BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS goals (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  target_amount DOUBLE PRECISION NOT NULL,
  current_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  target_date TEXT,
  monthly_contribution DOUBLE PRECISION NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS monthly_snapshots (
  id SERIAL PRIMARY KEY,
  month TEXT NOT NULL,
  total_assets DOUBLE PRECISION NOT NULL,
  liquid_cash DOUBLE PRECISION NOT NULL,
  total_debt DOUBLE PRECISION NOT NULL,
  net_worth DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS connections (
  id SERIAL PRIMARY KEY,
  provider TEXT NOT NULL,
  label TEXT NOT NULL,
  credentials_json TEXT NOT NULL,
  last_synced_at TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);
