import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { calculateLouisianaSinglePaycheck } from "./tax";
import {
  AccountType,
  AutoLoan,
  BankAccount,
  BudgetItem,
  CardRewards,
  ConnectionRecord,
  CreditCard,
  DebtPaymentLog,
  FinanceState,
  MonthlySnapshot,
  PayFrequency,
  PersonalDebt,
  SpendCategory,
  TaxSettings,
  Transaction,
} from "./types";

declare global {
  var __supabaseClient: SupabaseClient | undefined;
  var __supabaseSeeded: boolean | undefined;
}

function getSupabaseEnv(): { url: string; key: string } {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ""
  ).trim();
  const key = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ""
  ).trim();
  return { url, key };
}

export function isDatabaseConfigured(): boolean {
  const { url, key } = getSupabaseEnv();
  return Boolean(url && key);
}

function getSupabase(): SupabaseClient {
  const { url, key } = getSupabaseEnv();
  if (!url || !key) {
    throw new Error(
      "Supabase env vars missing. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or SUPABASE_SECRET_KEY) in .env.local."
    );
  }
  if (!globalThis.__supabaseClient) {
    globalThis.__supabaseClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return globalThis.__supabaseClient;
}

function throwIfError(
  error: { message: string; code?: string } | null,
  context: string
): void {
  if (!error) return;
  if (error.code === "42P01" || error.code === "PGRST205") {
    throw new Error(
      "Supabase tables do not exist yet. Copy supabase/schema.sql and run it once in your Supabase SQL Editor."
    );
  }
  throw new Error(`${context}: ${error.message}`);
}

async function seedInitialData(supabase: SupabaseClient): Promise<void> {
  const now = new Date().toISOString();

  const { error: taxErr } = await supabase.from("tax_settings").upsert(
    {
      id: 1,
      gross_annual: 100000,
      state_code: "LA",
      filing_status: "single",
      pre_tax_401k_pct: 0,
      pre_tax_hsa_annual: 0,
      pre_tax_health_monthly: 0,
      pay_frequency: "biweekly",
      monthly_extra_debt_budget: 1400,
      updated_at: now,
    },
    { onConflict: "id" }
  );
  throwIfError(taxErr, "Seed tax_settings");

  const starterCards = [
    {
      name: "Capital One Quicksilver / Savor",
      issuer: "Capital One",
      last4: "7734",
      balance: 5200,
      credit_limit: 7500,
      apr: 26.99,
      min_payment: 165,
      due_day: 8,
      statement_day: 13,
      rewards_json: JSON.stringify({
        groceries: 3,
        dining: 3,
        gas: 1,
        travel: 1,
        streaming: 3,
        online: 1,
        other: 1,
      }),
      color: "#0f172a",
      connection_status: "manual",
      last_synced_at: now,
      notes: "Highest APR — Priority #1 in Avalanche plan.",
    },
    {
      name: "Amex Blue Cash Everyday",
      issuer: "American Express",
      last4: "1008",
      balance: 4500,
      credit_limit: 8000,
      apr: 24.49,
      min_payment: 135,
      due_day: 21,
      statement_day: 26,
      rewards_json: JSON.stringify({
        groceries: 3,
        dining: 1,
        gas: 3,
        travel: 1,
        streaming: 1,
        online: 3,
        other: 1,
      }),
      color: "#1d4ed8",
      connection_status: "manual",
      last_synced_at: now,
      notes: "3% on U.S. supermarkets, gas stations, and U.S. online retail.",
    },
    {
      name: "Chase Sapphire Preferred",
      issuer: "Chase",
      last4: "4821",
      balance: 6800,
      credit_limit: 12000,
      apr: 22.99,
      min_payment: 190,
      due_day: 15,
      statement_day: 20,
      rewards_json: JSON.stringify({
        groceries: 1,
        dining: 3,
        gas: 1,
        travel: 3,
        streaming: 3,
        online: 1,
        other: 1,
      }),
      color: "#0369a1",
      connection_status: "manual",
      last_synced_at: now,
      notes: "Best for dining, travel, and streaming services.",
    },
    {
      name: "Discover it Cash Back",
      issuer: "Discover",
      last4: "9042",
      balance: 3500,
      credit_limit: 6000,
      apr: 19.99,
      min_payment: 95,
      due_day: 26,
      statement_day: 2,
      rewards_json: JSON.stringify({
        groceries: 2,
        dining: 2,
        gas: 5,
        travel: 1,
        streaming: 1,
        online: 2,
        other: 1.5,
      }),
      color: "#ea580c",
      connection_status: "manual",
      last_synced_at: now,
      notes: "Lowest APR among cards; use for 5% gas category.",
    },
  ];
  const { error: cardsErr } = await supabase.from("credit_cards").insert(starterCards);
  throwIfError(cardsErr, "Seed credit_cards");

  const { error: autoErr } = await supabase.from("auto_loans").insert({
    lender: "Capital One Auto Finance",
    vehicle_name: "Primary Vehicle",
    original_amount: 31500,
    current_balance: 27000,
    apr: 6.49,
    monthly_payment: 545,
    due_day: 12,
    term_months: 60,
    remaining_months: 51,
    estimated_vehicle_value: 24500,
  });
  throwIfError(autoErr, "Seed auto_loans");

  const { error: personalErr } = await supabase.from("personal_debts").insert([
    {
      person_name: "Nemica",
      balance: 2600,
      original_amount: 2600,
      due_note: "Flexible / 0% APR",
      priority: 1,
      notes: "",
      updated_at: now,
    },
    {
      person_name: "Anup",
      balance: 2000,
      original_amount: 2000,
      due_note: "Flexible / 0% APR",
      priority: 2,
      notes: "",
      updated_at: now,
    },
    {
      person_name: "Biswo",
      balance: 1000,
      original_amount: 1000,
      due_note: "Flexible / 0% APR",
      priority: 3,
      notes: "",
      updated_at: now,
    },
  ]);
  throwIfError(personalErr, "Seed personal_debts");

  const { error: acctErr } = await supabase.from("bank_accounts").insert([
    {
      name: "Primary Checking",
      institution: "Chase Bank",
      account_type: "checking",
      last4: "3319",
      balance: 4200,
      apy: 0.01,
      is_liquid: true,
      connection_status: "manual",
      last_synced_at: now,
    },
    {
      name: "High-Yield Savings",
      institution: "Ally / Marcus HYSA",
      account_type: "savings",
      last4: "8810",
      balance: 6500,
      apy: 4.1,
      is_liquid: true,
      connection_status: "manual",
      last_synced_at: now,
    },
    {
      name: "Roth IRA / Brokerage",
      institution: "Fidelity",
      account_type: "investment",
      last4: "5102",
      balance: 3800,
      apy: 7.5,
      is_liquid: false,
      connection_status: "manual",
      last_synced_at: now,
    },
  ]);
  throwIfError(acctErr, "Seed bank_accounts");

  const { error: budErr } = await supabase.from("budgets").insert([
    { category: "Rent & Housing", monthly_limit: 1450, is_essential: true, spend_category: "other" },
    { category: "Groceries & Household", monthly_limit: 480, is_essential: true, spend_category: "groceries" },
    { category: "Utilities, Phone & Internet", monthly_limit: 210, is_essential: true, spend_category: "streaming" },
    { category: "Gas & Auto Insurance", monthly_limit: 320, is_essential: true, spend_category: "gas" },
    { category: "Health & Gym", monthly_limit: 95, is_essential: true, spend_category: "other" },
    { category: "Dining & Coffee", monthly_limit: 280, is_essential: false, spend_category: "dining" },
    { category: "Streaming & Subscriptions", monthly_limit: 65, is_essential: false, spend_category: "streaming" },
    { category: "Shopping & Personal", monthly_limit: 240, is_essential: false, spend_category: "online" },
  ]);
  throwIfError(budErr, "Seed budgets");

  const today = new Date();
  const fmtDate = (daysAgo: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - daysAgo);
    return d.toISOString().slice(0, 10);
  };
  const { error: txErr } = await supabase.from("transactions").insert([
    { account_name: "Primary Checking", date: fmtDate(1), merchant: "Employer Direct Deposit (Biweekly)", category: "Income", amount: 2944.86, type: "income", notes: "" },
    { account_name: "Primary Checking", date: fmtDate(2), merchant: "Louisiana Apartments LLC", category: "Rent & Housing", amount: 1450.0, type: "expense", notes: "" },
    { account_name: "Amex Blue Cash Everyday", date: fmtDate(3), merchant: "Rouses Market", category: "Groceries & Household", amount: 124.5, type: "expense", notes: "" },
    { account_name: "Chase Sapphire Preferred", date: fmtDate(4), merchant: "Local Bistro Baton Rouge", category: "Dining & Coffee", amount: 54.2, type: "expense", notes: "" },
    { account_name: "Discover it Cash Back", date: fmtDate(5), merchant: "Shell Fuel Station", category: "Gas & Auto Insurance", amount: 42.1, type: "expense", notes: "" },
    { account_name: "Primary Checking", date: fmtDate(6), merchant: "Capital One Auto Payment", category: "Auto Loan", amount: 545.0, type: "payment", notes: "" },
    { account_name: "Capital One Quicksilver / Savor", date: fmtDate(7), merchant: "Entergy Louisiana", category: "Utilities, Phone & Internet", amount: 118.4, type: "expense", notes: "" },
  ]);
  throwIfError(txErr, "Seed transactions");

  const { error: snapErr } = await supabase.from("monthly_snapshots").insert([
    { month: "Jul '26", total_assets: 34200, liquid_cash: 6200, total_debt: 55800, net_worth: -21600 },
    { month: "Aug '26", total_assets: 35100, liquid_cash: 7100, total_debt: 55100, net_worth: -20000 },
    { month: "Sep '26", total_assets: 36400, liquid_cash: 8100, total_debt: 54300, net_worth: -17900 },
    { month: "Oct '26", total_assets: 37600, liquid_cash: 9400, total_debt: 53500, net_worth: -15900 },
    { month: "Nov '26", total_assets: 39000, liquid_cash: 10700, total_debt: 52600, net_worth: -13600 },
  ]);
  throwIfError(snapErr, "Seed monthly_snapshots");
}

async function ensureReady(): Promise<SupabaseClient> {
  const supabase = getSupabase();
  if (!globalThis.__supabaseSeeded) {
    const { data, error } = await supabase
      .from("tax_settings")
      .select("id")
      .eq("id", 1)
      .maybeSingle();
    throwIfError(error, "Check Supabase tables");
    if (!data) {
      await seedInitialData(supabase);
    }
    globalThis.__supabaseSeeded = true;
  }
  return supabase;
}

export async function getFinanceState(): Promise<FinanceState> {
  const supabase = await ensureReady();

  const [
    taxRes,
    cardsRes,
    autoRes,
    personalRes,
    logsRes,
    accountsRes,
    txRes,
    budgetsRes,
    snapsRes,
    connsRes,
  ] = await Promise.all([
    supabase.from("tax_settings").select("*").eq("id", 1).single(),
    supabase.from("credit_cards").select("*").order("apr", { ascending: false }).order("id", { ascending: true }),
    supabase.from("auto_loans").select("*").order("id", { ascending: true }).limit(1),
    supabase.from("personal_debts").select("*").order("priority", { ascending: true }).order("balance", { ascending: false }),
    supabase.from("debt_payment_logs").select("*").order("id", { ascending: false }).limit(40),
    supabase.from("bank_accounts").select("*").order("is_liquid", { ascending: false }).order("balance", { ascending: false }),
    supabase.from("transactions").select("*").order("date", { ascending: false }).order("id", { ascending: false }).limit(80),
    supabase.from("budgets").select("*").order("is_essential", { ascending: false }).order("monthly_limit", { ascending: false }),
    supabase.from("monthly_snapshots").select("*").order("id", { ascending: true }),
    supabase.from("connections").select("id, provider, label, last_synced_at, status, created_at").order("id", { ascending: false }),
  ]);

  throwIfError(taxRes.error, "Fetch tax_settings");
  throwIfError(cardsRes.error, "Fetch credit_cards");
  throwIfError(autoRes.error, "Fetch auto_loans");
  throwIfError(personalRes.error, "Fetch personal_debts");
  throwIfError(logsRes.error, "Fetch debt_payment_logs");
  throwIfError(accountsRes.error, "Fetch bank_accounts");
  throwIfError(txRes.error, "Fetch transactions");
  throwIfError(budgetsRes.error, "Fetch budgets");
  throwIfError(snapsRes.error, "Fetch monthly_snapshots");
  throwIfError(connsRes.error, "Fetch connections");

  const taxRow = taxRes.data;
  const taxSettings: TaxSettings = {
    id: taxRow.id,
    grossAnnual: Number(taxRow.gross_annual),
    stateCode: taxRow.state_code,
    filingStatus: taxRow.filing_status,
    preTax401kPct: Number(taxRow.pre_tax_401k_pct),
    preTaxHsaAnnual: Number(taxRow.pre_tax_hsa_annual),
    preTaxHealthMonthly: Number(taxRow.pre_tax_health_monthly),
    payFrequency: taxRow.pay_frequency as PayFrequency,
    monthlyExtraDebtBudget: Number(taxRow.monthly_extra_debt_budget),
    updatedAt: taxRow.updated_at,
  };

  const paycheck = calculateLouisianaSinglePaycheck(taxSettings);

  const creditCards: CreditCard[] = (cardsRes.data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    issuer: r.issuer,
    last4: r.last4,
    balance: Number(r.balance),
    creditLimit: Number(r.credit_limit),
    apr: Number(r.apr),
    minPayment: Number(r.min_payment),
    dueDay: r.due_day,
    statementDay: r.statement_day,
    rewards: JSON.parse(r.rewards_json) as CardRewards,
    color: r.color,
    connectionStatus: r.connection_status,
    lastSyncedAt: r.last_synced_at,
    notes: r.notes,
  }));

  const autoRow = autoRes.data?.[0];
  const autoLoan: AutoLoan = autoRow
    ? {
        id: autoRow.id,
        lender: autoRow.lender,
        vehicleName: autoRow.vehicle_name,
        originalAmount: Number(autoRow.original_amount),
        currentBalance: Number(autoRow.current_balance),
        apr: Number(autoRow.apr),
        monthlyPayment: Number(autoRow.monthly_payment),
        dueDay: autoRow.due_day,
        termMonths: autoRow.term_months,
        remainingMonths: autoRow.remaining_months,
        estimatedVehicleValue: Number(autoRow.estimated_vehicle_value),
      }
    : {
        id: 1,
        lender: "Auto Lender",
        vehicleName: "Vehicle",
        originalAmount: 0,
        currentBalance: 0,
        apr: 0,
        monthlyPayment: 0,
        dueDay: 15,
        termMonths: 60,
        remainingMonths: 0,
        estimatedVehicleValue: 0,
      };

  const personalDebts: PersonalDebt[] = (personalRes.data ?? []).map((p) => ({
    id: p.id,
    personName: p.person_name,
    balance: Number(p.balance),
    originalAmount: Number(p.original_amount),
    dueNote: p.due_note,
    priority: p.priority,
    notes: p.notes,
    updatedAt: p.updated_at,
  }));

  const debtPaymentLogs: DebtPaymentLog[] = (logsRes.data ?? []).map((l) => ({
    id: l.id,
    targetType: l.target_type,
    targetId: l.target_id,
    targetName: l.target_name,
    amount: Number(l.amount),
    note: l.note,
    paidAt: l.paid_at,
  }));

  const bankAccounts: BankAccount[] = (accountsRes.data ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    institution: a.institution,
    accountType: a.account_type as AccountType,
    last4: a.last4,
    balance: Number(a.balance),
    apy: Number(a.apy),
    isLiquid: Boolean(a.is_liquid),
    connectionStatus: a.connection_status,
    lastSyncedAt: a.last_synced_at,
  }));

  const transactions: Transaction[] = (txRes.data ?? []).map((t) => ({
    id: t.id,
    accountId: t.account_id,
    cardId: t.card_id,
    accountName: t.account_name,
    date: t.date,
    merchant: t.merchant,
    category: t.category,
    amount: Number(t.amount),
    type: t.type,
    notes: t.notes,
  }));

  const budgets: BudgetItem[] = (budgetsRes.data ?? []).map((b) => ({
    id: b.id,
    category: b.category,
    monthlyLimit: Number(b.monthly_limit),
    isEssential: Boolean(b.is_essential),
    spendCategory: b.spend_category as SpendCategory,
  }));

  const snapshots: MonthlySnapshot[] = (snapsRes.data ?? []).map((s) => ({
    id: s.id,
    month: s.month,
    totalAssets: Number(s.total_assets),
    liquidCash: Number(s.liquid_cash),
    totalDebt: Number(s.total_debt),
    netWorth: Number(s.net_worth),
  }));

  const connections: ConnectionRecord[] = (connsRes.data ?? []).map((c) => ({
    id: c.id,
    provider: c.provider,
    label: c.label,
    lastSyncedAt: c.last_synced_at,
    status: c.status,
    createdAt: c.created_at,
  }));

  return {
    taxSettings,
    paycheck,
    creditCards,
    autoLoan,
    personalDebts,
    debtPaymentLogs,
    bankAccounts,
    transactions,
    budgets,
    snapshots,
    connections,
  };
}

export async function updateTaxSettings(patch: Partial<TaxSettings>): Promise<FinanceState> {
  const supabase = await ensureReady();
  const current = (await getFinanceState()).taxSettings;
  const { error } = await supabase
    .from("tax_settings")
    .update({
      gross_annual: patch.grossAnnual ?? current.grossAnnual,
      state_code: patch.stateCode ?? current.stateCode,
      pre_tax_401k_pct: patch.preTax401kPct ?? current.preTax401kPct,
      pre_tax_hsa_annual: patch.preTaxHsaAnnual ?? current.preTaxHsaAnnual,
      pre_tax_health_monthly: patch.preTaxHealthMonthly ?? current.preTaxHealthMonthly,
      pay_frequency: patch.payFrequency ?? current.payFrequency,
      monthly_extra_debt_budget: patch.monthlyExtraDebtBudget ?? current.monthlyExtraDebtBudget,
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);
  throwIfError(error, "Update tax_settings");
  return getFinanceState();
}

export async function upsertCreditCard(
  card: Partial<CreditCard> & { id?: number }
): Promise<FinanceState> {
  const supabase = await ensureReady();
  const now = new Date().toISOString();
  const defaultRewards: CardRewards = {
    groceries: 1,
    dining: 1,
    gas: 1,
    travel: 1,
    streaming: 1,
    online: 1,
    other: 1,
  };

  if (card.id) {
    const { data: existing } = await supabase
      .from("credit_cards")
      .select("*")
      .eq("id", card.id)
      .maybeSingle();
    if (existing) {
      const { error } = await supabase
        .from("credit_cards")
        .update({
          name: card.name ?? existing.name,
          issuer: card.issuer ?? existing.issuer,
          last4: card.last4 ?? existing.last4,
          balance: card.balance ?? existing.balance,
          credit_limit: card.creditLimit ?? existing.credit_limit,
          apr: card.apr ?? existing.apr,
          min_payment: card.minPayment ?? existing.min_payment,
          due_day: card.dueDay ?? existing.due_day,
          statement_day: card.statementDay ?? existing.statement_day,
          rewards_json: JSON.stringify(card.rewards ?? JSON.parse(existing.rewards_json)),
          color: card.color ?? existing.color,
          connection_status: card.connectionStatus ?? existing.connection_status,
          last_synced_at: now,
          notes: card.notes ?? existing.notes,
        })
        .eq("id", card.id);
      throwIfError(error, "Update credit_card");
    }
  } else {
    const { error } = await supabase.from("credit_cards").insert({
      name: card.name ?? "New Credit Card",
      issuer: card.issuer ?? "Bank",
      last4: card.last4 ?? "0000",
      balance: card.balance ?? 0,
      credit_limit: card.creditLimit ?? 5000,
      apr: card.apr ?? 22.99,
      min_payment: card.minPayment ?? 50,
      due_day: card.dueDay ?? 15,
      statement_day: card.statementDay ?? 20,
      rewards_json: JSON.stringify(card.rewards ?? defaultRewards),
      color: card.color ?? "#334155",
      connection_status: card.connectionStatus ?? "manual",
      last_synced_at: now,
      notes: card.notes ?? "",
    });
    throwIfError(error, "Insert credit_card");
  }
  return getFinanceState();
}

export async function deleteCreditCard(id: number): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { error } = await supabase.from("credit_cards").delete().eq("id", id);
  throwIfError(error, "Delete credit_card");
  return getFinanceState();
}

export async function updateAutoLoan(patch: Partial<AutoLoan>): Promise<FinanceState> {
  const supabase = await ensureReady();
  const current = (await getFinanceState()).autoLoan;
  const { error } = await supabase
    .from("auto_loans")
    .update({
      lender: patch.lender ?? current.lender,
      vehicle_name: patch.vehicleName ?? current.vehicleName,
      original_amount: patch.originalAmount ?? current.originalAmount,
      current_balance: patch.currentBalance ?? current.currentBalance,
      apr: patch.apr ?? current.apr,
      monthly_payment: patch.monthlyPayment ?? current.monthlyPayment,
      due_day: patch.dueDay ?? current.dueDay,
      term_months: patch.termMonths ?? current.termMonths,
      remaining_months: patch.remainingMonths ?? current.remainingMonths,
      estimated_vehicle_value: patch.estimatedVehicleValue ?? current.estimatedVehicleValue,
    })
    .eq("id", current.id);
  throwIfError(error, "Update auto_loan");
  return getFinanceState();
}

export async function upsertPersonalDebt(
  debt: Partial<PersonalDebt> & { id?: number }
): Promise<FinanceState> {
  const supabase = await ensureReady();
  const now = new Date().toISOString();
  if (debt.id) {
    const { data: existing } = await supabase
      .from("personal_debts")
      .select("*")
      .eq("id", debt.id)
      .maybeSingle();
    if (existing) {
      const { error } = await supabase
        .from("personal_debts")
        .update({
          person_name: debt.personName ?? existing.person_name,
          balance: debt.balance ?? existing.balance,
          original_amount: debt.originalAmount ?? existing.original_amount,
          due_note: debt.dueNote ?? existing.due_note,
          priority: debt.priority ?? existing.priority,
          notes: debt.notes ?? existing.notes,
          updated_at: now,
        })
        .eq("id", debt.id);
      throwIfError(error, "Update personal_debt");
    }
  } else {
    const bal = debt.balance ?? 0;
    const { error } = await supabase.from("personal_debts").insert({
      person_name: debt.personName ?? "Person",
      balance: bal,
      original_amount: debt.originalAmount ?? bal,
      due_note: debt.dueNote ?? "Flexible / 0% APR",
      priority: debt.priority ?? 5,
      notes: debt.notes ?? "",
      updated_at: now,
    });
    throwIfError(error, "Insert personal_debt");
  }
  return getFinanceState();
}

export async function deletePersonalDebt(id: number): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { error } = await supabase.from("personal_debts").delete().eq("id", id);
  throwIfError(error, "Delete personal_debt");
  return getFinanceState();
}

export async function recordDebtPayment(
  targetType: "card" | "auto" | "personal",
  targetId: number,
  amount: number,
  note: string
): Promise<FinanceState> {
  const supabase = await ensureReady();
  const cleanAmount = Math.max(0, amount);
  const now = new Date().toISOString();
  let targetName = "Debt";

  if (targetType === "card") {
    const { data: card } = await supabase
      .from("credit_cards")
      .select("name, balance")
      .eq("id", targetId)
      .maybeSingle();
    if (card) {
      targetName = card.name;
      const newBal = Math.max(0, Math.round((Number(card.balance) - cleanAmount) * 100) / 100);
      const { error } = await supabase
        .from("credit_cards")
        .update({ balance: newBal, last_synced_at: now })
        .eq("id", targetId);
      throwIfError(error, "Update card balance");
    }
  } else if (targetType === "auto") {
    const { data: auto } = await supabase
      .from("auto_loans")
      .select("vehicle_name, current_balance")
      .eq("id", targetId)
      .maybeSingle();
    if (auto) {
      targetName = auto.vehicle_name;
      const newBal = Math.max(
        0,
        Math.round((Number(auto.current_balance) - cleanAmount) * 100) / 100
      );
      const { error } = await supabase
        .from("auto_loans")
        .update({ current_balance: newBal })
        .eq("id", targetId);
      throwIfError(error, "Update auto balance");
    }
  } else if (targetType === "personal") {
    const { data: person } = await supabase
      .from("personal_debts")
      .select("person_name, balance")
      .eq("id", targetId)
      .maybeSingle();
    if (person) {
      targetName = person.person_name;
      const newBal = Math.max(0, Math.round((Number(person.balance) - cleanAmount) * 100) / 100);
      const { error } = await supabase
        .from("personal_debts")
        .update({ balance: newBal, updated_at: now })
        .eq("id", targetId);
      throwIfError(error, "Update personal balance");
    }
  }

  const { error: logErr } = await supabase.from("debt_payment_logs").insert({
    target_type: targetType,
    target_id: targetId,
    target_name: targetName,
    amount: cleanAmount,
    note,
    paid_at: now,
  });
  throwIfError(logErr, "Insert debt_payment_log");

  const { error: txErr } = await supabase.from("transactions").insert({
    account_id: null,
    card_id: null,
    account_name: "Primary Checking",
    date: now.slice(0, 10),
    merchant: `Payment to ${targetName}`,
    category: "Debt Payment",
    amount: cleanAmount,
    type: "payment",
    notes: note || "Logged debt payment",
  });
  throwIfError(txErr, "Insert payment transaction");

  return getFinanceState();
}

export async function upsertBankAccount(
  acc: Partial<BankAccount> & { id?: number }
): Promise<FinanceState> {
  const supabase = await ensureReady();
  const now = new Date().toISOString();
  if (acc.id) {
    const { data: existing } = await supabase
      .from("bank_accounts")
      .select("*")
      .eq("id", acc.id)
      .maybeSingle();
    if (existing) {
      const { error } = await supabase
        .from("bank_accounts")
        .update({
          name: acc.name ?? existing.name,
          institution: acc.institution ?? existing.institution,
          account_type: acc.accountType ?? existing.account_type,
          last4: acc.last4 ?? existing.last4,
          balance: acc.balance ?? existing.balance,
          apy: acc.apy ?? existing.apy,
          is_liquid: acc.isLiquid !== undefined ? acc.isLiquid : existing.is_liquid,
          connection_status: acc.connectionStatus ?? existing.connection_status,
          last_synced_at: now,
        })
        .eq("id", acc.id);
      throwIfError(error, "Update bank_account");
    }
  } else {
    const acctType = acc.accountType ?? "checking";
    const isLiquid =
      acc.isLiquid ?? (acctType === "checking" || acctType === "savings" || acctType === "cash");
    const { error } = await supabase.from("bank_accounts").insert({
      name: acc.name ?? "New Account",
      institution: acc.institution ?? "Bank",
      account_type: acctType,
      last4: acc.last4 ?? "0000",
      balance: acc.balance ?? 0,
      apy: acc.apy ?? 0,
      is_liquid: isLiquid,
      connection_status: acc.connectionStatus ?? "manual",
      last_synced_at: now,
    });
    throwIfError(error, "Insert bank_account");
  }
  return getFinanceState();
}

export async function deleteBankAccount(id: number): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { error } = await supabase.from("bank_accounts").delete().eq("id", id);
  throwIfError(error, "Delete bank_account");
  return getFinanceState();
}

export async function addTransaction(tx: Omit<Transaction, "id">): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { error } = await supabase.from("transactions").insert({
    account_id: tx.accountId,
    card_id: tx.cardId,
    account_name: tx.accountName,
    date: tx.date,
    merchant: tx.merchant,
    category: tx.category,
    amount: tx.amount,
    type: tx.type,
    notes: tx.notes,
  });
  throwIfError(error, "Insert transaction");
  return getFinanceState();
}

export async function importTransactionsBulk(
  rows: Array<{
    date: string;
    merchant: string;
    category: string;
    amount: number;
    type: "expense" | "income" | "payment";
    accountName: string;
    cardId?: number | null;
    accountId?: number | null;
  }>
): Promise<FinanceState> {
  const supabase = await ensureReady();
  const now = new Date().toISOString();

  if (rows.length > 0) {
    const { error } = await supabase.from("transactions").insert(
      rows.map((r) => ({
        account_id: r.accountId ?? null,
        card_id: r.cardId ?? null,
        account_name: r.accountName,
        date: r.date,
        merchant: r.merchant,
        category: r.category,
        amount: Math.abs(r.amount),
        type: r.type,
        notes: "CSV Import",
      }))
    );
    throwIfError(error, "Bulk import transactions");
  }

  for (const r of rows) {
    if (r.cardId) {
      await supabase
        .from("credit_cards")
        .update({ connection_status: "csv", last_synced_at: now })
        .eq("id", r.cardId);
    }
    if (r.accountId) {
      await supabase
        .from("bank_accounts")
        .update({ connection_status: "csv", last_synced_at: now })
        .eq("id", r.accountId);
    }
  }
  return getFinanceState();
}

export async function upsertBudgetItem(
  item: Partial<BudgetItem> & { id?: number }
): Promise<FinanceState> {
  const supabase = await ensureReady();
  if (item.id) {
    const { data: existing } = await supabase
      .from("budgets")
      .select("*")
      .eq("id", item.id)
      .maybeSingle();
    if (existing) {
      const { error } = await supabase
        .from("budgets")
        .update({
          category: item.category ?? existing.category,
          monthly_limit: item.monthlyLimit ?? existing.monthly_limit,
          is_essential: item.isEssential !== undefined ? item.isEssential : existing.is_essential,
          spend_category: item.spendCategory ?? existing.spend_category,
        })
        .eq("id", item.id);
      throwIfError(error, "Update budget");
    }
  } else {
    const { error } = await supabase.from("budgets").insert({
      category: item.category ?? "New Category",
      monthly_limit: item.monthlyLimit ?? 100,
      is_essential: item.isEssential ?? true,
      spend_category: item.spendCategory ?? "other",
    });
    throwIfError(error, "Insert budget");
  }
  return getFinanceState();
}

export async function deleteBudgetItem(id: number): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { error } = await supabase.from("budgets").delete().eq("id", id);
  throwIfError(error, "Delete budget");
  return getFinanceState();
}

export interface StoredConnection {
  id: number;
  provider: "simplefin" | "plaid";
  label: string;
  credentials: Record<string, string>;
  lastSyncedAt: string | null;
  status: string;
}

export async function saveConnection(
  provider: "simplefin" | "plaid",
  label: string,
  credentials: Record<string, string>
): Promise<number> {
  const supabase = await ensureReady();
  const { data, error } = await supabase
    .from("connections")
    .insert({
      provider,
      label,
      credentials_json: JSON.stringify(credentials),
      status: "active",
      created_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  throwIfError(error, "Save connection");
  return data!.id;
}

export async function getConnectionsWithSecrets(id?: number): Promise<StoredConnection[]> {
  const supabase = await ensureReady();
  const query = id
    ? supabase.from("connections").select("*").eq("id", id)
    : supabase.from("connections").select("*").order("id", { ascending: false });
  const { data, error } = await query;
  throwIfError(error, "Fetch connections");

  return (data ?? []).map((r) => ({
    id: r.id,
    provider: r.provider,
    label: r.label,
    credentials: JSON.parse(r.credentials_json) as Record<string, string>,
    lastSyncedAt: r.last_synced_at,
    status: r.status,
  }));
}

export async function updateConnectionCredentials(
  id: number,
  credentials: Record<string, string>,
  lastSyncedAt: string
): Promise<void> {
  const supabase = await ensureReady();
  const { error } = await supabase
    .from("connections")
    .update({
      credentials_json: JSON.stringify(credentials),
      last_synced_at: lastSyncedAt,
    })
    .eq("id", id);
  throwIfError(error, "Update connection credentials");
}

export async function deleteConnection(id: number): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { error } = await supabase.from("connections").delete().eq("id", id);
  throwIfError(error, "Delete connection");
  return getFinanceState();
}

export async function clearDummySampleData(): Promise<FinanceState> {
  const supabase = await ensureReady();
  const [c1, c2, c3, c4] = await Promise.all([
    supabase.from("credit_cards").delete().is("external_id", null),
    supabase.from("bank_accounts").delete().is("external_id", null),
    supabase.from("transactions").delete().is("external_id", null),
    supabase.from("monthly_snapshots").delete().gte("id", 0),
  ]);
  throwIfError(c1.error, "Clear sample credit_cards");
  throwIfError(c2.error, "Clear sample bank_accounts");
  throwIfError(c3.error, "Clear sample transactions");
  throwIfError(c4.error, "Clear sample snapshots");
  return getFinanceState();
}

export interface SyncedBankInput {
  externalId: string;
  name: string;
  institution: string;
  accountType: AccountType;
  last4: string;
  balance: number;
  isLiquid: boolean;
  provider: "simplefin" | "plaid";
}

export interface SyncedCardInput {
  externalId: string;
  name: string;
  issuer: string;
  last4: string;
  balance: number;
  creditLimit: number;
  apr?: number;
  minPayment?: number;
  provider: "simplefin" | "plaid";
}

export interface SyncedTxInput {
  externalId: string;
  accountName: string;
  date: string;
  merchant: string;
  category: string;
  amount: number;
  type: "expense" | "income" | "payment";
}

export interface SyncedAutoLoanInput {
  lender: string;
  vehicleName: string;
  currentBalance: number;
}

export async function applySyncedData(
  connectionId: number,
  banks: SyncedBankInput[],
  cards: SyncedCardInput[],
  txs: SyncedTxInput[],
  autoLoan?: SyncedAutoLoanInput | null
): Promise<FinanceState> {
  const supabase = await ensureReady();
  const now = new Date().toISOString();

  const defaultRewards = JSON.stringify({
    groceries: 1,
    dining: 1,
    gas: 1,
    travel: 1,
    streaming: 1,
    online: 1,
    other: 1,
  });

  if (banks.length > 0) {
    const { error } = await supabase.from("bank_accounts").upsert(
      banks.map((b) => ({
        external_id: b.externalId,
        name: b.name,
        institution: b.institution,
        account_type: b.accountType,
        last4: b.last4,
        balance: b.balance,
        apy: 0,
        is_liquid: b.isLiquid,
        connection_status: b.provider,
        last_synced_at: now,
      })),
      { onConflict: "external_id" }
    );
    throwIfError(error, "Upsert synced bank_accounts");
  }

  for (const c of cards) {
    const { data: existing } = await supabase
      .from("credit_cards")
      .select("id, apr, min_payment, credit_limit")
      .eq("external_id", c.externalId)
      .maybeSingle();

    if (existing) {
      const { error } = await supabase
        .from("credit_cards")
        .update({
          name: c.name,
          issuer: c.issuer,
          last4: c.last4,
          balance: c.balance,
          credit_limit: c.creditLimit > 0 ? c.creditLimit : existing.credit_limit,
          apr: c.apr && c.apr > 0 ? c.apr : existing.apr,
          min_payment: c.minPayment && c.minPayment > 0 ? c.minPayment : existing.min_payment,
          connection_status: c.provider,
          last_synced_at: now,
        })
        .eq("id", existing.id);
      throwIfError(error, "Update synced credit_card");
    } else {
      const { error } = await supabase.from("credit_cards").insert({
        external_id: c.externalId,
        name: c.name,
        issuer: c.issuer,
        last4: c.last4,
        balance: c.balance,
        credit_limit: c.creditLimit,
        apr: c.apr ?? 21.99,
        min_payment: c.minPayment ?? Math.max(25, Math.round(c.balance * 0.025)),
        due_day: 15,
        statement_day: 20,
        rewards_json: defaultRewards,
        color: "#0f172a",
        connection_status: c.provider,
        last_synced_at: now,
        notes: "",
      });
      throwIfError(error, "Insert synced credit_card");
    }
  }

  if (txs.length > 0) {
    const { error } = await supabase.from("transactions").upsert(
      txs.map((t) => ({
        external_id: t.externalId,
        account_id: null,
        card_id: null,
        account_name: t.accountName,
        date: t.date,
        merchant: t.merchant,
        category: t.category,
        amount: t.amount,
        type: t.type,
        notes: "Synced",
      })),
      { onConflict: "external_id", ignoreDuplicates: true }
    );
    throwIfError(error, "Upsert synced transactions");
  }

  if (autoLoan) {
    const { data: firstAuto } = await supabase
      .from("auto_loans")
      .select("id")
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (firstAuto) {
      const { error } = await supabase
        .from("auto_loans")
        .update({
          lender: autoLoan.lender,
          vehicle_name: autoLoan.vehicleName,
          current_balance: autoLoan.currentBalance,
        })
        .eq("id", firstAuto.id);
      throwIfError(error, "Update synced auto_loan");
    }
  }

  const { error: connErr } = await supabase
    .from("connections")
    .update({ last_synced_at: now })
    .eq("id", connectionId);
  throwIfError(connErr, "Update connection synced time");

  return getFinanceState();
}
