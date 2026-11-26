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

export interface ConnectionRecord {
  id: number;
  provider: "simplefin" | "plaid";
  label: string;
  lastSyncedAt: string | null;
  status: string;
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
  type: "expense" | "income" | "payment";
  notes: string;
}

export interface BudgetItem {
  id: number;
  category: string;
  monthlyLimit: number;
  isEssential: boolean;
  spendCategory: SpendCategory;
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
  snapshots: MonthlySnapshot[];
  connections: ConnectionRecord[];
}
