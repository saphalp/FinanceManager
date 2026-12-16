export type PayFrequency = "monthly" | "biweekly" | "weekly";

export interface TaxSettings {
  id: number;
  grossAnnual: number;
  stateCode: string;
  filingStatus: "single";
  preTax401kPct: number;
  preTaxHsaAnnual: number;
  preTaxHealthMonthly: number;
  payFrequency: PayFrequency;
  monthlyExtraDebtBudget: number;
  updatedAt: string;
}

export interface FederalBracketLine {
  rate: number;
  rangeLabel: string;
  taxableInBracket: number;
  taxAmount: number;
}

export interface PaycheckBreakdown {
  grossAnnual: number;
  preTax401kAnnual: number;
  preTaxHsaAnnual: number;
  preTaxHealthAnnual: number;
  totalPreTaxAnnual: number;
  federalStandardDeduction: number;
  federalTaxableIncome: number;
  federalTaxAnnual: number;
  federalBrackets: FederalBracketLine[];
  laStandardDeduction: number;
  laTaxableIncome: number;
  laTaxAnnual: number;
  socialSecurityAnnual: number;
  medicareAnnual: number;
  ficaAnnual: number;
  totalTaxAnnual: number;
  netAnnual: number;
  netMonthly: number;
  netBiweekly: number;
  netWeekly: number;
  grossMonthly: number;
  grossBiweekly: number;
  grossWeekly: number;
  effectiveTaxRatePct: number;
  marginalFederalRatePct: number;
}

export type SpendCategory =
  | "groceries"
  | "dining"
  | "gas"
  | "travel"
  | "streaming"
  | "online"
  | "other";

export interface CardRewards {
  groceries: number;
  dining: number;
  gas: number;
  travel: number;
  streaming: number;
  online: number;
  other: number;
}

export interface CreditCard {
  id: number;
  name: string;
  issuer: string;
  last4: string;
  balance: number;
  creditLimit: number;
  apr: number;
  minPayment: number;
  dueDay: number;
  statementDay: number;
  rewards: CardRewards;
  color: string;
  connectionStatus: "manual" | "csv" | "plaid_ready" | "simplefin" | "plaid";
  lastSyncedAt: string | null;
  notes: string;
}

export interface AutoLoan {
  id: number;
  lender: string;
  vehicleName: string;
  originalAmount: number;
  currentBalance: number;
  apr: number;
  monthlyPayment: number;
  dueDay: number;
  termMonths: number;
  remainingMonths: number;
  estimatedVehicleValue: number;
}

export interface PersonalDebt {
  id: number;
  personName: string;
  balance: number;
  originalAmount: number;
  dueNote: string;
  priority: number;
  notes: string;
  direction?: "owed_by_me" | "owed_to_me";
  updatedAt: string;
}

export interface DebtPaymentLog {
  id: number;
  targetType: "card" | "auto" | "personal";
  targetId: number;
  targetName: string;
  amount: number;
  note: string;
  paidAt: string;
}

export type AccountType = "checking" | "savings" | "investment" | "cash";

export interface BankAccount {
  id: number;
  name: string;
  institution: string;
  accountType: AccountType;
  last4: string;
  balance: number;
  apy: number;
  isLiquid: boolean;
  connectionStatus: "manual" | "csv" | "plaid_ready" | "simplefin" | "plaid";
  lastSyncedAt: string | null;
}

export type SecurityType =
  | "equity"
  | "etf"
  | "mutual fund"
  | "cash"
  | "cryptocurrency"
  | "fixed income"
  | "derivative"
  | "other";

export interface InvestmentHolding {
  id: string;
  accountName: string;
  institution: string;
  ticker: string;
  name: string;
  securityType: SecurityType;
  quantity: number;
  price: number;
  value: number;
  costBasis: number | null;
  source: "plaid" | "manual";
  connectionId?: number;
  updatedAt: string;
}

export interface InvestmentTransaction {
  id: string;
  accountName: string;
  date: string;
  ticker: string;
  name: string;
  type: string;
  quantity: number;
  price: number;
  amount: number;
}

export interface ManualSubscription {
  id: string;
  name: string;
  amount: number;
  cadence: "weekly" | "monthly" | "annual";
  group: string;
  accountName: string;
  nextDate?: string | null;
  domain?: string | null;
  replacesMerchantKey?: string | null;
}

export interface ConnectionRecord {
  id: number;
  provider: "simplefin" | "plaid";
  label: string;
  lastSyncedAt: string | null;
  status: string;
  createdAt: string;
  investmentsStatus?: "synced" | "consent_required" | "unsupported" | "not_checked";
}

export type TimeRangePreset = "this_month" | "last_30_days" | "ytd" | "custom";

export interface TimeRangeSelection {
  preset: TimeRangePreset;
  customStart: string;
  customEnd: string;
}

export interface TransactionSplit {
  category: string;
  amount: number;
}

export interface CategoryRule {
  id: number;
  merchantPattern: string;
  category: string;
  createdAt: string;
}

export interface Transaction {
  id: number;
  accountId: number | null;
  cardId: number | null;
  accountName: string;
  date: string;
  merchant: string;
  category: string;
  amount: number;
  type: "expense" | "income" | "payment" | "transfer";
  notes: string;
  splits?: TransactionSplit[] | null;
}

export interface BudgetItem {
  id: number;
  category: string;
  monthlyLimit: number;
  isEssential: boolean;
  spendCategory: SpendCategory;
  rollover?: boolean;
  dueDay?: number | null;
}

export interface SavingsGoal {
  id: number;
  name: string;
  targetAmount: number;
  currentAmount: number;
  targetDate: string | null;
  monthlyContribution: number;
  notes: string;
  updatedAt: string;
}

export interface MonthlySnapshot {
  id: number;
  month: string;
  totalAssets: number;
  liquidCash: number;
  totalDebt: number;
  netWorth: number;
}

export interface FinanceState {
  taxSettings: TaxSettings;
  paycheck: PaycheckBreakdown;
  creditCards: CreditCard[];
  autoLoan: AutoLoan;
  personalDebts: PersonalDebt[];
  debtPaymentLogs: DebtPaymentLog[];
  bankAccounts: BankAccount[];
  transactions: Transaction[];
  budgets: BudgetItem[];
  goals: SavingsGoal[];
  snapshots: MonthlySnapshot[];
  connections: ConnectionRecord[];
  categoryRules: CategoryRule[];
  investmentHoldings?: InvestmentHolding[];
  investmentTransactions?: InvestmentTransaction[];
  manualSubscriptions?: ManualSubscription[];
  hiddenSubscriptionKeys?: string[];
  dismissedAlertIds?: string[];
}
