import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { calculateLouisianaSinglePaycheck } from "./tax";
import { normalizeMerchantKey } from "./spending-engine";
import {
  categoryToRewardBucket,
  getCategoryDefaultType,
  inferCategoryFromMerchant,
  isBankCreditCardPaymentSignal,
  isCreditCardPaymentSignal,
  isPaymentCategory,
  isTransferCategory,
  matchToUserBudgetCategory,
  normalizeLegacyCategory,
} from "./categories";
import {
  classifyExpenseTransaction,
  trainCategoryClassifier,
  type TrainedCategoryModel,
} from "./category-model";
import {
  AccountType,
  AutoLoan,
  BankAccount,
  BudgetItem,
  CardRewards,
  CategoryRule,
  ConnectionRecord,
  CreditCard,
  DebtPaymentLog,
  FinanceState,
  InvestmentHolding,
  InvestmentTransaction,
  ManualSubscription,
  MonthlySnapshot,
  PayFrequency,
  PersonalDebt,
  SavingsGoal,
  SecurityType,
  SpendCategory,
  TaxSettings,
  Transaction,
  TransactionSplit,
} from "./types";
import { normalizeSecurityType } from "./investments-engine";
import {
  adjustSyncedCardBalanceForInFlightManualPayments,
  deduplicateByExternalId,
  findSupersededManualPaymentTxIds,
  findSupersededPendingIds,
  isSyncedTransactionNote,
} from "./sync-utils";
import {
  classifyTransactionFlow,
  reconcileInternalTransfers,
  type OwnBankAccountRef,
} from "./cashflow-separation";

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
      monthly_extra_debt_budget: 3000,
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
      color: "#14533c",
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

function mapTransactionRow(t: {
  id: number;
  account_id: number | null;
  card_id: number | null;
  account_name: string;
  date: string;
  merchant: string;
  category: string;
  amount: number | string;
  type: "expense" | "income" | "payment" | "transfer";
  notes: string | null;
  splits_json?: string | null;
}): Transaction {
  let splits: TransactionSplit[] | null = null;
  if (t.splits_json) {
    try {
      splits = JSON.parse(t.splits_json) as TransactionSplit[];
    } catch {
      splits = null;
    }
  }
  return {
    id: t.id,
    accountId: t.account_id,
    cardId: t.card_id,
    accountName: t.account_name,
    date: t.date,
    merchant: t.merchant,
    category: t.category,
    amount: Number(t.amount),
    type: t.type,
    notes: t.notes ?? "",
    splits,
  };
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
    rulesRes,
    goalsRes,
  ] = await Promise.all([
    supabase.from("tax_settings").select("*").eq("id", 1).single(),
    supabase.from("credit_cards").select("*").order("apr", { ascending: false }).order("id", { ascending: true }),
    supabase.from("auto_loans").select("*").order("id", { ascending: true }).limit(1),
    supabase.from("personal_debts").select("*").order("priority", { ascending: true }).order("balance", { ascending: false }),
    supabase.from("debt_payment_logs").select("*").order("id", { ascending: false }).limit(40),
    supabase.from("bank_accounts").select("*").order("is_liquid", { ascending: false }).order("balance", { ascending: false }),
    supabase.from("transactions").select("*").order("date", { ascending: false }).order("id", { ascending: false }).limit(2000),
    supabase.from("budgets").select("*").order("is_essential", { ascending: false }).order("monthly_limit", { ascending: false }),
    supabase.from("monthly_snapshots").select("*").order("id", { ascending: true }),
    supabase
      .from("connections")
      .select("id, provider, label, credentials_json, last_synced_at, status, created_at")
      .order("id", { ascending: false }),
    supabase.from("category_rules").select("*").order("id", { ascending: false }),
    supabase.from("goals").select("*").order("id", { ascending: true }),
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
  if (rulesRes.error && rulesRes.error.code !== "42P01" && rulesRes.error.code !== "PGRST205") {
    throwIfError(rulesRes.error, "Fetch category_rules");
  }
  if (goalsRes.error && goalsRes.error.code !== "42P01" && goalsRes.error.code !== "PGRST205") {
    throwIfError(goalsRes.error, "Fetch goals");
  }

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
    direction: (p.direction as "owed_by_me" | "owed_to_me") ?? "owed_by_me",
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

  let transactions: Transaction[] = (txRes.data ?? []).map(mapTransactionRow);

  // Reconcile orphaned generic "Credit Card" transactions to a renamed/synced card when unambiguous
  const isGenericCreditCardName = (name: string) =>
    name.trim().toLowerCase() === "credit card";
  const hasGenericCardTx = transactions.some((t) => isGenericCreditCardName(t.accountName));
  const hasCardNamedCreditCard = creditCards.some((c) => isGenericCreditCardName(c.name));
  if (hasGenericCardTx && !hasCardNamedCreditCard) {
    const cardsWithZeroTx = creditCards.filter(
      (c) => !transactions.some((t) => t.accountName === c.name || t.cardId === c.id)
    );
    const syncedCardsWithZeroTx = cardsWithZeroTx.filter(
      (c) => c.connectionStatus !== "manual"
    );
    const nonManualCards = creditCards.filter((c) => c.connectionStatus !== "manual");
    const targetCard =
      syncedCardsWithZeroTx.length === 1
        ? syncedCardsWithZeroTx[0]
        : nonManualCards.length === 1
        ? nonManualCards[0]
        : cardsWithZeroTx.length === 1
        ? cardsWithZeroTx[0]
        : creditCards.length === 1
        ? creditCards[0]
        : null;

    if (targetCard) {
      await supabase
        .from("transactions")
        .update({ account_name: targetCard.name, card_id: targetCard.id })
        .ilike("account_name", "credit card");
      transactions = transactions.map((t) =>
        isGenericCreditCardName(t.accountName)
          ? { ...t, accountName: targetCard.name, cardId: targetCard.id }
          : t
      );
    }
  }

  // Normalize any credit card inflows previously stored as "income" into "payment"
  const creditCardIdSet = new Set(creditCards.map((c) => c.id));
  const creditCardNameSet = new Set(
    creditCards.map((c) => c.name.trim().toLowerCase())
  );
  const duplicateCardPaymentIds: number[] = [];
  const badCardTypeOnlyIds: number[] = [];
  const legacyDebtCatIds = new Map<string, number[]>();
  const paymentTypeSyncIds: number[] = [];
  const healedSyncedMistaggedRows: Array<{ id: number; category: string; type: "expense" | "payment" }> = [];
  const rawBudgetCats = (budgetsRes.data ?? [])
    .map((b) => String(b.category ?? "").trim())
    .filter(Boolean);
  transactions = transactions
    .filter((t) => {
      const belongsToCard =
        (t.cardId != null && creditCardIdSet.has(t.cardId)) ||
        creditCardNameSet.has(t.accountName.trim().toLowerCase());
      if (
        belongsToCard &&
        (t.type === "payment" || t.type === "income") &&
        (isCreditCardPaymentSignal(t.merchant, t.category) ||
          t.category === "Income" ||
          t.category === "Other" ||
          t.category === "Uncategorized")
      ) {
        duplicateCardPaymentIds.push(t.id);
        return false;
      }
      return true;
    })
    .map((t) => {
      const belongsToCard =
        (t.cardId != null && creditCardIdSet.has(t.cardId)) ||
        creditCardNameSet.has(t.accountName.trim().toLowerCase());
      if (belongsToCard && t.type === "income") {
        badCardTypeOnlyIds.push(t.id);
        return { ...t, type: "payment" };
      }
      // Heal synced bank transactions that were mistakenly tagged Credit Card Payment
      if (
        !belongsToCard &&
        isSyncedTransactionNote(t.notes) &&
        t.category === "Credit Card Payment" &&
        !isBankCreditCardPaymentSignal(t.merchant, "", undefined) &&
        !t.merchant.toLowerCase().includes("payment to ")
      ) {
        const guessed = inferCategoryFromMerchant(t.merchant);
        const healedCat = matchToUserBudgetCategory(guessed, rawBudgetCats, t.merchant, {
          allowPaymentCategories: false,
          unmappedFallback: guessed,
        });
        const healedType: "expense" | "payment" = isPaymentCategory(healedCat)
          ? "payment"
          : "expense";
        healedSyncedMistaggedRows.push({
          id: t.id,
          category: healedCat,
          type: healedType,
        });
        return { ...t, category: healedCat, type: healedType };
      }
      if (
        t.category === "Debt Payment" ||
        (t.type === "payment" && t.category === "Fees & Interest")
      ) {
        const nextCat = normalizeLegacyCategory(t.category, {
          merchant: t.merchant,
          isCardAccount: belongsToCard,
          txType: t.type,
        });
        if (nextCat !== t.category) {
          const list = legacyDebtCatIds.get(nextCat) ?? [];
          list.push(t.id);
          legacyDebtCatIds.set(nextCat, list);
          return { ...t, category: nextCat };
        }
      }
      if (isPaymentCategory(t.category) && t.type === "expense") {
        paymentTypeSyncIds.push(t.id);
        return { ...t, type: "payment" };
      }
      return t;
    });
  if (duplicateCardPaymentIds.length > 0) {
    await supabase
      .from("transactions")
      .delete()
      .in("id", duplicateCardPaymentIds);
  }
  if (badCardTypeOnlyIds.length > 0) {
    await supabase
      .from("transactions")
      .update({ type: "payment" })
      .in("id", badCardTypeOnlyIds);
  }
  for (const row of healedSyncedMistaggedRows) {
    await supabase
      .from("transactions")
      .update({ category: row.category, type: row.type })
      .eq("id", row.id);
  }
  for (const [nextCat, ids] of legacyDebtCatIds.entries()) {
    await supabase
      .from("transactions")
      .update({ category: nextCat })
      .in("id", ids);
  }
  if (paymentTypeSyncIds.length > 0) {
    await supabase
      .from("transactions")
      .update({ type: "payment" })
      .in("id", paymentTypeSyncIds);
  }

  // Separate internal bank-to-bank / savings transfers from income & expenses
  const transferReconcile = reconcileInternalTransfers(
    transactions,
    bankAccounts,
    creditCards
  );
  if (transferReconcile.updates.length > 0) {
    const transferIds = transferReconcile.updates.map((u) => u.id);
    const CHUNK = 200;
    for (let i = 0; i < transferIds.length; i += CHUNK) {
      await supabase
        .from("transactions")
        .update({ type: "transfer", category: "Transfer" })
        .in("id", transferIds.slice(i, i + CHUNK));
    }
    transactions = transferReconcile.reconciledTransactions;
  }

  const investmentHoldings: InvestmentHolding[] = [];
  const investmentTransactions: InvestmentTransaction[] = [];
  const connections: ConnectionRecord[] = [];
  let budgetDueDaysMeta: Record<string, number | null> = {};
  let manualSubscriptions: ManualSubscription[] = [];
  let hiddenSubscriptionKeys: string[] = [];
  let dismissedAlertIds: string[] = [];

  for (const c of connsRes.data ?? []) {
    let creds: Record<string, unknown> = {};
    try {
      creds = c.credentials_json ? (JSON.parse(c.credentials_json) as Record<string, unknown>) : {};
    } catch {
      creds = {};
    }

    if (c.provider === "app_meta") {
      if (creds.budgetDueDays && typeof creds.budgetDueDays === "object") {
        budgetDueDaysMeta = creds.budgetDueDays as Record<string, number | null>;
      }
      if (Array.isArray(creds.manualSubscriptions)) {
        manualSubscriptions = creds.manualSubscriptions as ManualSubscription[];
      }
      if (Array.isArray(creds.hiddenSubscriptionKeys)) {
        hiddenSubscriptionKeys = creds.hiddenSubscriptionKeys as string[];
      }
      if (Array.isArray(creds.dismissedAlertIds)) {
        dismissedAlertIds = creds.dismissedAlertIds as string[];
      }
      continue;
    }

    if (Array.isArray(creds.investmentHoldings)) {
      for (const h of creds.investmentHoldings as InvestmentHolding[]) {
        investmentHoldings.push(h);
      }
    }
    if (Array.isArray(creds.investmentTransactions)) {
      for (const itx of creds.investmentTransactions as InvestmentTransaction[]) {
        investmentTransactions.push(itx);
      }
    }

    if (c.provider === "manual_portfolio") {
      continue;
    }

    const invStatus = creds.investmentsStatus as ConnectionRecord["investmentsStatus"] | undefined;
    connections.push({
      id: c.id,
      provider: c.provider,
      label: c.label,
      lastSyncedAt: c.last_synced_at,
      status: c.status,
      createdAt: c.created_at,
      ...(invStatus ? { investmentsStatus: invStatus } : {}),
    });
  }

  investmentTransactions.sort((a, b) => b.date.localeCompare(a.date));

  const budgets: BudgetItem[] = (budgetsRes.data ?? []).map((b) => {
    const colDue =
      b.due_day !== undefined && b.due_day !== null ? Number(b.due_day) : null;
    const metaDue =
      budgetDueDaysMeta[String(b.id)] !== undefined
        ? budgetDueDaysMeta[String(b.id)]
        : null;
    const catName = String(b.category ?? "");
    const derivedSpendCat = (categoryToRewardBucket(catName) ??
      (b.spend_category as SpendCategory) ??
      "other") as SpendCategory;
    return {
      id: b.id,
      category: catName,
      monthlyLimit: Number(b.monthly_limit),
      isEssential: Boolean(b.is_essential),
      spendCategory: derivedSpendCat,
      rollover: Boolean(b.rollover ?? false),
      dueDay: colDue ?? metaDue,
    };
  });

  const goals: SavingsGoal[] = (goalsRes.data ?? []).map((g) => ({
    id: g.id,
    name: g.name,
    targetAmount: Number(g.target_amount),
    currentAmount: Number(g.current_amount),
    targetDate: g.target_date ?? null,
    monthlyContribution: Number(g.monthly_contribution ?? 0),
    notes: g.notes ?? "",
    updatedAt: g.updated_at,
  }));

  const snapshots: MonthlySnapshot[] = (snapsRes.data ?? []).map((s) => ({
    id: s.id,
    month: s.month,
    totalAssets: Number(s.total_assets),
    liquidCash: Number(s.liquid_cash),
    totalDebt: Number(s.total_debt),
    netWorth: Number(s.net_worth),
  }));

  const categoryRules: CategoryRule[] = (rulesRes.data ?? []).map((r) => ({
    id: r.id,
    merchantPattern: r.merchant_pattern,
    category: r.category,
    createdAt: r.created_at,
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
    goals,
    snapshots,
    connections,
    categoryRules,
    investmentHoldings,
    investmentTransactions,
    manualSubscriptions,
    hiddenSubscriptionKeys,
    dismissedAlertIds,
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
      const nextName = card.name ?? existing.name;
      const { error } = await supabase
        .from("credit_cards")
        .update({
          name: nextName,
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

      if (nextName !== existing.name) {
        await supabase
          .from("transactions")
          .update({ account_name: nextName, card_id: card.id })
          .eq("account_name", existing.name);
        await supabase
          .from("transactions")
          .update({ account_name: nextName })
          .eq("card_id", card.id);
      }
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
      const payload: Record<string, unknown> = {
        person_name: debt.personName ?? existing.person_name,
        balance: debt.balance ?? existing.balance,
        original_amount: debt.originalAmount ?? existing.original_amount,
        due_note: debt.dueNote ?? existing.due_note,
        priority: debt.priority ?? existing.priority,
        notes: debt.notes ?? existing.notes,
        updated_at: now,
      };
      if (debt.direction !== undefined || "direction" in existing) {
        payload.direction = debt.direction ?? existing.direction ?? "owed_by_me";
      }
      const { error } = await supabase
        .from("personal_debts")
        .update(payload)
        .eq("id", debt.id);
      throwIfError(error, "Update personal_debt");
    }
  } else {
    const bal = debt.balance ?? 0;
    const payload: Record<string, unknown> = {
      person_name: debt.personName ?? "Person",
      balance: bal,
      original_amount: debt.originalAmount ?? bal,
      due_note: debt.dueNote ?? "Flexible / 0% APR",
      priority: debt.priority ?? 5,
      notes: debt.notes ?? "",
      updated_at: now,
    };
    if (debt.direction !== undefined) {
      payload.direction = debt.direction;
    }
    const { error } = await supabase.from("personal_debts").insert(payload);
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

  const defaultPayCategory =
    targetType === "personal"
      ? "IOU Payment"
      : targetType === "auto"
      ? "Auto Loan"
      : "Credit Card Payment";

  const { data: budRows } = await supabase.from("budgets").select("category");
  const budgetCats = (budRows ?? [])
    .map((b) => String(b.category ?? "").trim())
    .filter(Boolean);
  const paymentCategory =
    budgetCats.length > 0
      ? matchToUserBudgetCategory(defaultPayCategory, budgetCats, targetName, {
          allowPaymentCategories: true,
          unmappedFallback: defaultPayCategory,
        })
      : defaultPayCategory;

  const { error: txErr } = await supabase.from("transactions").insert({
    account_id: null,
    card_id: null,
    account_name: "Primary Checking",
    date: now.slice(0, 10),
    merchant: `Payment to ${targetName}`,
    category: paymentCategory,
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
      const nextName = acc.name ?? existing.name;
      const { error } = await supabase
        .from("bank_accounts")
        .update({
          name: nextName,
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

      if (nextName !== existing.name) {
        await supabase
          .from("transactions")
          .update({ account_name: nextName, account_id: acc.id })
          .eq("account_name", existing.name);
        await supabase
          .from("transactions")
          .update({ account_name: nextName })
          .eq("account_id", acc.id);
      }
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

async function fetchCategoryRules(supabase: SupabaseClient): Promise<CategoryRule[]> {
  const { data, error } = await supabase
    .from("category_rules")
    .select("*")
    .order("id", { ascending: false });
  if (error && (error.code === "42P01" || error.code === "PGRST205")) {
    return [];
  }
  throwIfError(error, "Fetch category_rules");
  return (data ?? []).map((r) => ({
    id: r.id,
    merchantPattern: r.merchant_pattern,
    category: r.category,
    createdAt: r.created_at,
  }));
}

async function loadCategoryClassifier(
  supabase: SupabaseClient
): Promise<{ rules: CategoryRule[]; model: TrainedCategoryModel; budgetCategories: string[] }> {
  const [rules, txRes, budRes] = await Promise.all([
    fetchCategoryRules(supabase),
    supabase
      .from("transactions")
      .select("id, account_id, card_id, account_name, date, merchant, category, amount, type, notes, splits_json")
      .eq("type", "expense")
      .order("date", { ascending: false })
      .limit(1500),
    supabase.from("budgets").select("category").order("id", { ascending: true }),
  ]);
  const budgetCategories = (budRes.data ?? [])
    .map((b) => String(b.category ?? "").trim())
    .filter(Boolean);
  if (txRes.error && (txRes.error.code === "42P01" || txRes.error.code === "PGRST205")) {
    return { rules, model: trainCategoryClassifier([], rules), budgetCategories };
  }
  throwIfError(txRes.error, "Fetch training transactions");
  const history = (txRes.data ?? []).map(mapTransactionRow);
  return { rules, model: trainCategoryClassifier(history, rules), budgetCategories };
}

export async function addTransaction(tx: Omit<Transaction, "id">): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { rules, model, budgetCategories } = await loadCategoryClassifier(supabase);
  const normalizedType = isTransferCategory(tx.category)
    ? "transfer"
    : isPaymentCategory(tx.category) || (tx.cardId != null && tx.type === "income")
    ? "payment"
    : tx.type;
  const fallbackCategory =
    normalizedType === "transfer"
      ? "Transfer"
      : normalizedType === "payment" &&
        (tx.category === "Income" || tx.category === "Other" || tx.category === "Uncategorized")
      ? matchToUserBudgetCategory("Credit Card Payment", budgetCategories, tx.merchant, {
          allowPaymentCategories: true,
          unmappedFallback: "Credit Card Payment",
        })
      : normalizeLegacyCategory(tx.category, {
          merchant: tx.merchant,
          isCardAccount: tx.cardId != null,
          txType: normalizedType,
        });
  const rawResolved =
    normalizedType === "expense"
      ? classifyExpenseTransaction(
          {
            merchant: tx.merchant,
            amount: tx.amount,
            accountName: tx.accountName,
            fallbackCategory,
          },
          rules,
          model
        ).category
      : fallbackCategory;
  const resolvedCategory =
    budgetCategories.length > 0 && normalizedType !== "income" && normalizedType !== "transfer"
      ? matchToUserBudgetCategory(rawResolved, budgetCategories, tx.merchant, {
          allowPaymentCategories: normalizedType === "payment",
          unmappedFallback: rawResolved,
        })
      : rawResolved;
  const { error } = await supabase.from("transactions").insert({
    account_id: tx.accountId,
    card_id: tx.cardId,
    account_name: tx.accountName,
    date: tx.date,
    merchant: tx.merchant,
    category: resolvedCategory,
    amount: tx.amount,
    type: normalizedType,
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
    type: "expense" | "income" | "payment" | "transfer";
    accountName: string;
    cardId?: number | null;
    accountId?: number | null;
  }>
): Promise<FinanceState> {
  const supabase = await ensureReady();
  const now = new Date().toISOString();
  const { rules, model, budgetCategories } = await loadCategoryClassifier(supabase);

  if (rows.length > 0) {
    const { error } = await supabase.from("transactions").insert(
      rows.map((r) => {
        const normalizedType = isTransferCategory(r.category)
          ? "transfer"
          : isPaymentCategory(r.category) || (r.cardId != null && r.type === "income")
          ? "payment"
          : r.type;
        const baseCat =
          normalizedType === "transfer"
            ? "Transfer"
            : normalizedType === "payment" &&
              (r.category === "Income" || r.category === "Other" || r.category === "Uncategorized")
            ? matchToUserBudgetCategory("Credit Card Payment", budgetCategories, r.merchant, {
                allowPaymentCategories: true,
                unmappedFallback: "Credit Card Payment",
              })
            : normalizeLegacyCategory(r.category, {
                merchant: r.merchant,
                isCardAccount: r.cardId != null,
                txType: normalizedType,
              });
        const classified =
          normalizedType === "expense"
            ? classifyExpenseTransaction(
                {
                  merchant: r.merchant,
                  amount: Math.abs(r.amount),
                  accountName: r.accountName,
                  fallbackCategory: baseCat,
                },
                rules,
                model
              ).category
            : baseCat;
        return {
          account_id: r.accountId ?? null,
          card_id: r.cardId ?? null,
          account_name: r.accountName,
          date: r.date,
          merchant: r.merchant,
          category:
            budgetCategories.length > 0 && normalizedType !== "income" && normalizedType !== "transfer"
              ? matchToUserBudgetCategory(classified, budgetCategories, r.merchant, {
                  allowPaymentCategories: normalizedType === "payment",
                  unmappedFallback: classified,
                })
              : classified,
          amount: Math.abs(r.amount),
          type: normalizedType,
          notes: "CSV Import",
        };
      })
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

async function saveBudgetDueDayMeta(
  supabase: SupabaseClient,
  budgetId: number,
  dueDay: number | null
): Promise<void> {
  const now = new Date().toISOString();
  const { data: existingRow } = await supabase
    .from("connections")
    .select("id, credentials_json")
    .eq("provider", "app_meta")
    .maybeSingle();

  let creds: { budgetDueDays?: Record<string, number | null> } = {};
  if (existingRow?.credentials_json) {
    try {
      creds = JSON.parse(existingRow.credentials_json) as {
        budgetDueDays?: Record<string, number | null>;
      };
    } catch {
      creds = {};
    }
  }
  const budgetDueDays = { ...(creds.budgetDueDays ?? {}) };
  if (dueDay === null) {
    delete budgetDueDays[String(budgetId)];
  } else {
    budgetDueDays[String(budgetId)] = dueDay;
  }
  const payloadJson = JSON.stringify({ ...creds, budgetDueDays });
  if (existingRow) {
    await supabase
      .from("connections")
      .update({ credentials_json: payloadJson, last_synced_at: now })
      .eq("id", existingRow.id);
  } else {
    await supabase.from("connections").insert({
      provider: "app_meta",
      label: "App Metadata",
      credentials_json: payloadJson,
      last_synced_at: now,
      status: "active",
      created_at: now,
    });
  }
}

export async function upsertBudgetItem(
  item: Partial<BudgetItem> & { id?: number }
): Promise<FinanceState> {
  const supabase = await ensureReady();
  const normalizedDueDay =
    item.dueDay === undefined
      ? undefined
      : item.dueDay === null
      ? null
      : Math.max(1, Math.min(31, Math.round(Number(item.dueDay))));

  const isMissingDueColErr = (err: { code?: string; message?: string } | null) =>
    Boolean(
      err &&
        (err.code === "42703" ||
          err.code === "PGRST204" ||
          (err.message ?? "").includes("due_day"))
    );

  if (item.id) {
    const { data: existing } = await supabase
      .from("budgets")
      .select("*")
      .eq("id", item.id)
      .maybeSingle();
    if (existing) {
      const nextCategory = item.category ?? existing.category;
      const derivedSpendCat = categoryToRewardBucket(nextCategory) ?? "other";
      const payload: Record<string, unknown> = {
        category: nextCategory,
        monthly_limit: item.monthlyLimit ?? existing.monthly_limit,
        is_essential: item.isEssential !== undefined ? item.isEssential : existing.is_essential,
        spend_category: item.spendCategory ?? derivedSpendCat,
      };
      if (item.rollover !== undefined || "rollover" in existing) {
        payload.rollover = item.rollover !== undefined ? item.rollover : Boolean(existing.rollover);
      }
      if (normalizedDueDay !== undefined) {
        payload.due_day = normalizedDueDay;
      }

      let { error } = await supabase.from("budgets").update(payload).eq("id", item.id);
      if (isMissingDueColErr(error)) {
        delete payload.due_day;
        ({ error } = await supabase.from("budgets").update(payload).eq("id", item.id));
      }
      throwIfError(error, "Update budget");
      if (normalizedDueDay !== undefined) {
        await saveBudgetDueDayMeta(supabase, item.id, normalizedDueDay);
      }
      if (existing.category && existing.category !== nextCategory) {
        await supabase
          .from("transactions")
          .update({ category: nextCategory })
          .eq("category", existing.category);
        await supabase
          .from("category_rules")
          .update({ category: nextCategory })
          .eq("category", existing.category);
      }
    }
  } else {
    const nextCategory = item.category ?? "New Category";
    const derivedSpendCat = categoryToRewardBucket(nextCategory) ?? "other";
    const payload: Record<string, unknown> = {
      category: nextCategory,
      monthly_limit: item.monthlyLimit ?? 100,
      is_essential: item.isEssential ?? true,
      spend_category: item.spendCategory ?? derivedSpendCat,
    };
    if (item.rollover !== undefined) {
      payload.rollover = item.rollover;
    }
    if (normalizedDueDay !== undefined) {
      payload.due_day = normalizedDueDay;
    }
    let { data: inserted, error } = await supabase
      .from("budgets")
      .insert(payload)
      .select("id")
      .single();
    if (isMissingDueColErr(error)) {
      delete payload.due_day;
      ({ data: inserted, error } = await supabase
        .from("budgets")
        .insert(payload)
        .select("id")
        .single());
    }
    throwIfError(error, "Insert budget");
    if (inserted?.id && normalizedDueDay !== undefined) {
      await saveBudgetDueDayMeta(supabase, inserted.id, normalizedDueDay);
    }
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
  credentials: Record<string, unknown>;
  lastSyncedAt: string | null;
  status: string;
}

export async function saveConnection(
  provider: "simplefin" | "plaid",
  label: string,
  credentials: Record<string, unknown>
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
    credentials: JSON.parse(r.credentials_json) as Record<string, unknown>,
    lastSyncedAt: r.last_synced_at,
    status: r.status,
  }));
}

export async function updateConnectionCredentials(
  id: number,
  credentials: Record<string, unknown>,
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

export async function deleteConnection(
  id: number,
  deleteSyncedData = false
): Promise<FinanceState> {
  const supabase = await ensureReady();

  if (deleteSyncedData) {
    const conns = await getConnectionsWithSecrets(id);
    const conn = conns[0];
    if (conn) {
      const extIds = Array.isArray(conn.credentials.accountExternalIds)
        ? (conn.credentials.accountExternalIds as string[])
        : [];
      const acctNames = Array.isArray(conn.credentials.accountNames)
        ? (conn.credentials.accountNames as string[])
        : [];

      if (extIds.length > 0) {
        await Promise.all([
          supabase.from("bank_accounts").delete().in("external_id", extIds),
          supabase.from("credit_cards").delete().in("external_id", extIds),
        ]);
      } else {
        await Promise.all([
          supabase.from("bank_accounts").delete().eq("institution", conn.label),
          supabase.from("credit_cards").delete().eq("issuer", conn.label),
        ]);
      }

      if (acctNames.length > 0) {
        await supabase.from("transactions").delete().in("account_name", acctNames);
      }
    }
  }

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
  dueDay?: number;
  statementDay?: number;
  provider: "simplefin" | "plaid";
}

export interface SyncedTxInput {
  externalId: string;
  accountExternalId?: string;
  accountName: string;
  date: string;
  merchant: string;
  category: string;
  amount: number;
  type: "expense" | "income" | "payment" | "transfer";
  direction?: "inflow" | "outflow";
  pfcPrimary?: string;
  pfcDetailed?: string;
  pending?: boolean;
}

export interface SyncedTxApplyOptions {
  modifiedTxs?: SyncedTxInput[];
  removedExternalIds?: string[];
  reconcileWindow?: {
    externalIdPrefix: string;
    minDate: string;
    validExternalIds: string[];
  } | null;
}

export interface SyncedAutoLoanInput {
  lender: string;
  vehicleName: string;
  currentBalance: number;
}

function inferSyncedCardRewards(name: string, issuer: string): string {
  const key = `${name} ${issuer}`.toLowerCase();
  const base: CardRewards = {
    groceries: 1,
    dining: 1,
    gas: 1,
    travel: 1,
    streaming: 1,
    online: 1,
    other: 1,
  };

  if (key.includes("sapphire preferred")) {
    return JSON.stringify({ ...base, dining: 3, travel: 2, streaming: 3, online: 3 });
  }
  if (key.includes("sapphire reserve")) {
    return JSON.stringify({ ...base, dining: 3, travel: 3 });
  }
  if (key.includes("freedom unlimited")) {
    return JSON.stringify({ ...base, dining: 3, other: 1.5, groceries: 1.5, gas: 1.5, travel: 1.5, streaming: 1.5, online: 1.5 });
  }
  if (key.includes("blue cash preferred")) {
    return JSON.stringify({ ...base, groceries: 6, streaming: 6, gas: 3 });
  }
  if (key.includes("blue cash everyday")) {
    return JSON.stringify({ ...base, groceries: 3, gas: 3, online: 3 });
  }
  if (key.includes("amex") && key.includes("gold")) {
    return JSON.stringify({ ...base, groceries: 4, dining: 4, travel: 3 });
  }
  if (key.includes("savor")) {
    return JSON.stringify({ ...base, dining: 3, groceries: 3, streaming: 3 });
  }
  if (key.includes("quicksilver")) {
    return JSON.stringify({ groceries: 1.5, dining: 1.5, gas: 1.5, travel: 1.5, streaming: 1.5, online: 1.5, other: 1.5 });
  }
  if (key.includes("venture")) {
    return JSON.stringify({ groceries: 2, dining: 2, gas: 2, travel: 2, streaming: 2, online: 2, other: 2 });
  }
  if (key.includes("double cash") || key.includes("active cash") || key.includes("fidelity")) {
    return JSON.stringify({ groceries: 2, dining: 2, gas: 2, travel: 2, streaming: 2, online: 2, other: 2 });
  }
  if (key.includes("discover")) {
    return JSON.stringify({ ...base, gas: 5, other: 1 });
  }
  if (key.includes("autograph")) {
    return JSON.stringify({ ...base, dining: 3, travel: 3, gas: 3, streaming: 3 });
  }
  return JSON.stringify(base);
}

async function deleteTransactionsInChunks(
  supabase: SupabaseClient,
  column: "id" | "external_id",
  values: Array<number | string>,
  context: string
): Promise<void> {
  const unique = Array.from(new Set(values));
  const CHUNK_SIZE = 200;
  for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
    const chunk = unique.slice(i, i + CHUNK_SIZE);
    const { error } = await supabase.from("transactions").delete().in(column, chunk);
    throwIfError(error, context);
  }
}

export async function applySyncedData(
  connectionId: number,
  banks: SyncedBankInput[],
  cards: SyncedCardInput[],
  txs: SyncedTxInput[],
  autoLoan?: SyncedAutoLoanInput | null,
  txOptions?: SyncedTxApplyOptions
): Promise<FinanceState> {
  const supabase = await ensureReady();
  const now = new Date().toISOString();

  const syncedAccountNameMap = new Map<string, string>();
  const syncedCardIdByName = new Map<string, number>();
  const syncedBankIdByName = new Map<string, number>();
  const syncedBankIdByExtId = new Map<string, number>();
  const syncedBankNameByExtId = new Map<string, string>();
  const syncedCardIdByExtId = new Map<string, number>();
  const syncedCardNameByExtId = new Map<string, string>();

  for (const b of banks) {
    const { data: existing } = await supabase
      .from("bank_accounts")
      .select("id, name")
      .eq("external_id", b.externalId)
      .maybeSingle();

    if (existing) {
      const persistedName =
        existing.name && existing.name !== "Checking" && existing.name !== "Savings"
          ? existing.name
          : b.name;
      syncedAccountNameMap.set(b.name, persistedName);
      syncedBankIdByName.set(persistedName, existing.id);
      syncedBankIdByExtId.set(b.externalId, existing.id);
      syncedBankNameByExtId.set(b.externalId, persistedName);
      const { error } = await supabase
        .from("bank_accounts")
        .update({
          name: persistedName,
          institution: b.institution,
          account_type: b.accountType,
          last4: b.last4,
          balance: b.balance,
          is_liquid: b.isLiquid,
          connection_status: b.provider,
          last_synced_at: now,
        })
        .eq("id", existing.id);
      throwIfError(error, "Update synced bank_account");
    } else {
      const { data: inserted, error } = await supabase
        .from("bank_accounts")
        .insert({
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
        })
        .select("id")
        .single();
      throwIfError(error, "Insert synced bank_account");
      syncedAccountNameMap.set(b.name, b.name);
      if (inserted) {
        syncedBankIdByName.set(b.name, inserted.id);
        syncedBankIdByExtId.set(b.externalId, inserted.id);
      }
      syncedBankNameByExtId.set(b.externalId, b.name);
    }
  }

  const sevenDaysAgoIso = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
  const [{ data: recentCardLogs }, { data: recentSyncedCardPayTxs }] =
    cards.length > 0
      ? await Promise.all([
          supabase
            .from("debt_payment_logs")
            .select("target_id, amount, paid_at")
            .eq("target_type", "card")
            .gte("paid_at", `${sevenDaysAgoIso}T00:00:00.000Z`),
          supabase
            .from("transactions")
            .select("card_id, amount, date, notes")
            .eq("type", "payment")
            .not("card_id", "is", null)
            .in("notes", ["Synced", "Synced (Pending)"])
            .gte("date", sevenDaysAgoIso),
        ])
      : [{ data: [] }, { data: [] }];

  for (const c of cards) {
    const { data: existing } = await supabase
      .from("credit_cards")
      .select("id, name, balance, apr, min_payment, credit_limit, due_day, statement_day")
      .eq("external_id", c.externalId)
      .maybeSingle();

    if (existing) {
      const persistedName =
        existing.name && existing.name !== "Credit Card" ? existing.name : c.name;
      syncedAccountNameMap.set(c.name, persistedName);
      syncedCardIdByName.set(persistedName, existing.id);
      syncedCardIdByExtId.set(c.externalId, existing.id);
      syncedCardNameByExtId.set(c.externalId, persistedName);

      const cardLogs = (recentCardLogs ?? [])
        .filter((l) => Number(l.target_id) === existing.id)
        .map((l) => ({ amount: Number(l.amount), paidAt: String(l.paid_at ?? "") }));
      const cardSyncedPays = [
        ...(recentSyncedCardPayTxs ?? [])
          .filter((tx) => Number(tx.card_id) === existing.id)
          .map((tx) => ({ amount: Number(tx.amount), date: String(tx.date ?? "") })),
        ...[...txs, ...(txOptions?.modifiedTxs ?? [])]
          .filter(
            (t) =>
              t.accountExternalId === c.externalId &&
              (t.type === "payment" || isPaymentCategory(t.category))
          )
          .map((t) => ({ amount: Number(t.amount), date: t.date })),
      ];
      const safeBalance = adjustSyncedCardBalanceForInFlightManualPayments({
        incomingPlaidBalance: c.balance,
        existingDbBalance: Number(existing.balance ?? 0),
        recentLogs: cardLogs,
        syncedPaymentTxs: cardSyncedPays,
      });

      const { error } = await supabase
        .from("credit_cards")
        .update({
          name: persistedName,
          issuer: c.issuer,
          last4: c.last4,
          balance: safeBalance,
          credit_limit: c.creditLimit > 0 ? c.creditLimit : existing.credit_limit,
          apr: c.apr && c.apr > 0 ? c.apr : existing.apr,
          min_payment:
            typeof c.minPayment === "number" ? c.minPayment : existing.min_payment,
          due_day: c.dueDay ?? existing.due_day,
          statement_day: c.statementDay ?? existing.statement_day,
          connection_status: c.provider,
          last_synced_at: now,
        })
        .eq("id", existing.id);
      throwIfError(error, "Update synced credit_card");
    } else {
      const { data: inserted, error } = await supabase
        .from("credit_cards")
        .insert({
          external_id: c.externalId,
          name: c.name,
          issuer: c.issuer,
          last4: c.last4,
          balance: c.balance,
          credit_limit: c.creditLimit,
          apr: c.apr ?? 21.99,
          min_payment: c.minPayment ?? Math.max(25, Math.round(c.balance * 0.025)),
          due_day: c.dueDay ?? 15,
          statement_day: c.statementDay ?? 20,
          rewards_json: inferSyncedCardRewards(c.name, c.issuer),
          color: "#14533c",
          connection_status: c.provider,
          last_synced_at: now,
          notes: "",
        })
        .select("id")
        .single();
      throwIfError(error, "Insert synced credit_card");
      syncedAccountNameMap.set(c.name, c.name);
      if (inserted) {
        syncedCardIdByName.set(c.name, inserted.id);
        syncedCardIdByExtId.set(c.externalId, inserted.id);
      }
      syncedCardNameByExtId.set(c.externalId, c.name);
    }
  }

  // 1. Delete explicitly removed or replaced pending transactions first
  const removedExternalIds = txOptions?.removedExternalIds ?? [];
  if (removedExternalIds.length > 0) {
    await deleteTransactionsInChunks(
      supabase,
      "external_id",
      removedExternalIds,
      "Delete removed synced transactions"
    );
  }

  const syncedBankIds = Array.from(syncedBankIdByExtId.values());
  const syncedCardIds = Array.from(syncedCardIdByExtId.values());
  const syncedAccountNames = Array.from(
    new Set([
      ...syncedAccountNameMap.values(),
      ...syncedBankNameByExtId.values(),
      ...syncedCardNameByExtId.values(),
    ])
  );

  // 2. Reconcile authoritative active transaction window when provided (purges legacy pending duplicates)
  const reconcile = txOptions?.reconcileWindow;
  if (
    reconcile &&
    reconcile.minDate &&
    (syncedBankIds.length > 0 || syncedCardIds.length > 0 || syncedAccountNames.length > 0)
  ) {
    const validSet = new Set(reconcile.validExternalIds);
    const { data: existingWindowRows, error: winErr } = await supabase
      .from("transactions")
      .select("id, external_id, account_id, card_id, account_name")
      .like("external_id", `${reconcile.externalIdPrefix}%`)
      .gte("date", reconcile.minDate)
      .limit(15000);
    throwIfError(winErr, "Query synced transactions for reconciliation");

    const bankIdSet = new Set(syncedBankIds);
    const cardIdSet = new Set(syncedCardIds);
    const acctNameSet = new Set(syncedAccountNames);
    const orphanedIds = (existingWindowRows ?? [])
      .filter((r) => {
        if (!r.external_id || validSet.has(r.external_id)) return false;
        const belongsToBank = r.account_id != null && bankIdSet.has(r.account_id);
        const belongsToCard = r.card_id != null && cardIdSet.has(r.card_id);
        const belongsByName =
          r.account_id == null &&
          r.card_id == null &&
          acctNameSet.has(String(r.account_name ?? ""));
        return belongsToBank || belongsToCard || belongsByName;
      })
      .map((r) => r.id as number);

    if (orphanedIds.length > 0) {
      await deleteTransactionsInChunks(
        supabase,
        "id",
        orphanedIds,
        "Delete orphaned duplicate synced transactions"
      );
    }
  }

  const dedupedAdded = deduplicateByExternalId(txs);
  const dedupedModified = deduplicateByExternalId(txOptions?.modifiedTxs ?? []);

  if (dedupedAdded.length > 0 || dedupedModified.length > 0) {
    const [{ rules, model, budgetCategories }, allBanksRes] = await Promise.all([
      loadCategoryClassifier(supabase),
      supabase.from("bank_accounts").select("id, name, institution, last4, account_type"),
    ]);
    const ownBankRefs: OwnBankAccountRef[] = (allBanksRes.data ?? []).map((b) => ({
      id: b.id as number,
      name: String(b.name ?? ""),
      institution: String(b.institution ?? ""),
      last4: String(b.last4 ?? ""),
      accountType: String(b.account_type ?? ""),
    }));

    const resolveTargetAccount = (t: SyncedTxInput) => {
      const extBankId = t.accountExternalId
        ? syncedBankIdByExtId.get(t.accountExternalId) ?? null
        : null;
      const extCardId = t.accountExternalId
        ? syncedCardIdByExtId.get(t.accountExternalId) ?? null
        : null;
      const extName = t.accountExternalId
        ? syncedBankNameByExtId.get(t.accountExternalId) ??
          syncedCardNameByExtId.get(t.accountExternalId)
        : undefined;
      const finalAcctName =
        extName ?? syncedAccountNameMap.get(t.accountName) ?? t.accountName;
      const bankId = extBankId ?? syncedBankIdByName.get(finalAcctName) ?? null;
      const cardId = extCardId ?? syncedCardIdByName.get(finalAcctName) ?? null;
      return { finalAcctName, bankId, cardId };
    };

    const prepareTxRow = (t: SyncedTxInput) => {
      const { finalAcctName, bankId, cardId } = resolveTargetAccount(t);
      if (
        cardId != null &&
        (t.type === "payment" || isCreditCardPaymentSignal(t.merchant, t.category))
      ) {
        return null;
      }
      let resolvedFlowType = t.type;
      let resolvedFlowCat = t.category;
      if (cardId == null && resolvedFlowType !== "payment" && resolvedFlowType !== "transfer") {
        const direction =
          t.direction ?? (resolvedFlowType === "income" ? "inflow" : "outflow");
        const flow = classifyTransactionFlow({
          merchant: t.merchant,
          category: t.category,
          amount: t.amount,
          direction,
          isCardAccount: false,
          pfcPrimary: t.pfcPrimary,
          pfcDetailed: t.pfcDetailed,
          ownAccounts: ownBankRefs,
          currentAccountId: bankId,
          currentAccountName: finalAcctName,
        });
        resolvedFlowType = flow.type;
        resolvedFlowCat = flow.category;
      }
      const normalizedType = isTransferCategory(resolvedFlowCat) || resolvedFlowType === "transfer"
        ? "transfer"
        : isPaymentCategory(resolvedFlowCat) || (cardId != null && resolvedFlowType === "income")
        ? "payment"
        : resolvedFlowType;
      const baseCat =
        normalizedType === "transfer"
          ? "Transfer"
          : normalizedType === "payment" &&
            (resolvedFlowCat === "Income" || resolvedFlowCat === "Other" || resolvedFlowCat === "Uncategorized")
          ? matchToUserBudgetCategory("Credit Card Payment", budgetCategories, t.merchant, {
              allowPaymentCategories: true,
              unmappedFallback: "Credit Card Payment",
            })
          : normalizeLegacyCategory(resolvedFlowCat, {
              merchant: t.merchant,
              isCardAccount: cardId != null,
              txType: normalizedType,
            });
      const classified =
        normalizedType === "expense"
          ? classifyExpenseTransaction(
              {
                merchant: t.merchant,
                amount: t.amount,
                accountName: finalAcctName,
                fallbackCategory: baseCat,
              },
              rules,
              model
            ).category
          : baseCat;
      return {
        external_id: t.externalId,
        account_id: bankId,
        card_id: cardId,
        account_name: finalAcctName,
        date: t.date,
        merchant: t.merchant,
        category:
          budgetCategories.length > 0 &&
          normalizedType !== "income" &&
          normalizedType !== "transfer"
            ? matchToUserBudgetCategory(classified, budgetCategories, t.merchant, {
                allowPaymentCategories: normalizedType === "payment",
                unmappedFallback: classified,
              })
            : classified,
        amount: t.amount,
        type: normalizedType,
        notes: t.pending ? "Synced (Pending)" : "Synced",
      };
    };

    const preparedAdded = dedupedAdded
      .map(prepareTxRow)
      .filter((r): r is NonNullable<typeof r> => r !== null);
    const preparedModified = dedupedModified
      .map(prepareTxRow)
      .filter((r): r is NonNullable<typeof r> => r !== null);

    // 3. Fallback cleanup: delete any existing "Synced (Pending)" row superseded by a posted tx
    const postedCandidates = [...preparedAdded, ...preparedModified]
      .filter((r) => r.notes === "Synced")
      .map((r) => ({
        accountKey:
          r.card_id != null
            ? `card:${r.card_id}`
            : r.account_id != null
            ? `bank:${r.account_id}`
            : `name:${r.account_name}`,
        type: r.type,
        amount: r.amount,
        date: r.date,
        merchantNorm: normalizeMerchantKey(r.merchant),
      }));

    if (postedCandidates.length > 0) {
      const { data: pendingRows, error: pendErr } = await supabase
        .from("transactions")
        .select("id, account_id, card_id, account_name, date, merchant, amount, type")
        .eq("notes", "Synced (Pending)");
      throwIfError(pendErr, "Fetch pending synced transactions");

      if (pendingRows && pendingRows.length > 0) {
        const supersededIds = findSupersededPendingIds(
          postedCandidates,
          pendingRows.map((p) => ({
            id: p.id as number,
            accountKey:
              p.card_id != null
                ? `card:${p.card_id}`
                : p.account_id != null
                ? `bank:${p.account_id}`
                : `name:${String(p.account_name ?? "")}`,
            type: String(p.type),
            amount: Number(p.amount),
            date: String(p.date),
            merchantNorm: normalizeMerchantKey(String(p.merchant ?? "")),
          }))
        );
        if (supersededIds.length > 0) {
          await deleteTransactionsInChunks(
            supabase,
            "id",
            supersededIds,
            "Delete superseded pending transactions"
          );
        }
      }
    }

    // 3b. Deduplicate manual `"Payment to ..."` placeholder transactions once the synced card/bank payment posts (up to 7d lag)
    const incomingPaymentRows = [...preparedAdded, ...preparedModified].filter(
      (r) => r.type === "payment" || isPaymentCategory(r.category)
    );
    if (incomingPaymentRows.length > 0) {
      const [{ data: manualPayRows, error: manErr }, { data: cardMetaRows }] = await Promise.all([
        supabase
          .from("transactions")
          .select("id, amount, date, merchant, notes")
          .is("external_id", null)
          .eq("type", "payment"),
        supabase.from("credit_cards").select("id, name, issuer"),
      ]);
      throwIfError(manErr, "Fetch manual payment transactions");

      if (manualPayRows && manualPayRows.length > 0) {
        const knownCards = (cardMetaRows ?? []).map((c) => ({
          id: Number(c.id),
          name: String(c.name ?? ""),
          issuer: (c.issuer as string | null) ?? null,
        }));
        const cardById = new Map(knownCards.map((c) => [c.id, c]));
        const supersededManualIds = findSupersededManualPaymentTxIds(
          incomingPaymentRows.map((r) => {
            const linked = r.card_id != null ? cardById.get(r.card_id) : undefined;
            return {
              cardId: r.card_id,
              cardName: linked?.name ?? r.account_name,
              cardIssuer: linked?.issuer ?? null,
              amount: Number(r.amount),
              date: String(r.date),
              merchant: String(r.merchant),
            };
          }),
          manualPayRows.map((m) => ({
            id: Number(m.id),
            amount: Number(m.amount),
            date: String(m.date),
            merchant: String(m.merchant ?? ""),
            notes: (m.notes as string | null) ?? null,
          })),
          knownCards
        );
        if (supersededManualIds.length > 0) {
          await deleteTransactionsInChunks(
            supabase,
            "id",
            supersededManualIds,
            "Delete superseded manual debt payment placeholders"
          );
        }
      }
    }

    // 4. Apply modified transaction updates without clobbering manual categories/splits
    const missingModifiedRows: typeof preparedModified = [];
    if (preparedModified.length > 0) {
      const modExtIds = preparedModified.map((r) => r.external_id);
      const existingByExtId = new Map<
        string,
        { id: number; category: string; splits_json: string | null }
      >();
      const CHUNK = 200;
      for (let i = 0; i < modExtIds.length; i += CHUNK) {
        const { data: existingMods, error: modFetchErr } = await supabase
          .from("transactions")
          .select("id, external_id, category, splits_json")
          .in("external_id", modExtIds.slice(i, i + CHUNK));
        throwIfError(modFetchErr, "Fetch modified synced transactions");
        for (const row of existingMods ?? []) {
          if (row.external_id) {
            existingByExtId.set(row.external_id, {
              id: row.id as number,
              category: String(row.category ?? ""),
              splits_json: (row.splits_json as string | null) ?? null,
            });
          }
        }
      }

      for (const mod of preparedModified) {
        const existing = existingByExtId.get(mod.external_id);
        if (!existing) {
          missingModifiedRows.push(mod);
          continue;
        }
        const keepExistingCategory =
          Boolean(existing.splits_json) ||
          (existing.category !== "" &&
            existing.category !== "Uncategorized" &&
            existing.category !== "Other");
        const { error: updErr } = await supabase
          .from("transactions")
          .update({
            account_id: mod.account_id,
            card_id: mod.card_id,
            account_name: mod.account_name,
            date: mod.date,
            merchant: mod.merchant,
            category: keepExistingCategory ? existing.category : mod.category,
            amount: mod.amount,
            type: mod.type,
            notes: mod.notes,
          })
          .eq("id", existing.id);
        throwIfError(updErr, "Update modified synced transaction");
      }
    }

    // 5. Upsert new transactions (chunked, ignoreDuplicates prevents re-inserting existing external_ids)
    const rowsToInsert = [...preparedAdded, ...missingModifiedRows];
    const UPSERT_CHUNK = 500;
    for (let i = 0; i < rowsToInsert.length; i += UPSERT_CHUNK) {
      const chunk = rowsToInsert.slice(i, i + UPSERT_CHUNK);
      const { error } = await supabase
        .from("transactions")
        .upsert(chunk, { onConflict: "external_id", ignoreDuplicates: true });
      throwIfError(error, "Upsert synced transactions");
    }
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

export async function recategorizeTransaction(
  transactionId: number,
  category: string,
  alwaysRulePattern?: string | null
): Promise<FinanceState> {
  const supabase = await ensureReady();

  const { data: currentTx } = await supabase
    .from("transactions")
    .select("notes, type")
    .eq("id", transactionId)
    .maybeSingle();

  const updatePayload: Record<string, unknown> = { category, splits_json: null };
  if (isTransferCategory(category)) {
    updatePayload.type = "transfer";
  } else if (isPaymentCategory(category)) {
    updatePayload.type = "payment";
  } else if (
    currentTx &&
    (currentTx.type === "transfer" || currentTx.type === "payment")
  ) {
    updatePayload.type = getCategoryDefaultType(category);
  }
  if (
    currentTx &&
    (isSyncedTransactionNote(currentTx.notes) ||
      currentTx.notes === "CSV Import" ||
      !currentTx.notes ||
      isTransferCategory(category) ||
      currentTx.type === "transfer")
  ) {
    updatePayload.notes = "User categorized";
  }

  const { error: txErr } = await supabase
    .from("transactions")
    .update(updatePayload)
    .eq("id", transactionId);
  throwIfError(txErr, "Recategorize transaction");

  const cleanPattern = alwaysRulePattern?.trim().toLowerCase();
  if (cleanPattern) {
    const { error: ruleErr } = await supabase.from("category_rules").upsert(
      {
        merchant_pattern: cleanPattern,
        category,
        created_at: new Date().toISOString(),
      },
      { onConflict: "merchant_pattern" }
    );
    throwIfError(ruleErr, "Save category rule");

    // Re-apply rule to existing unsplit transactions matching the pattern
    const targetTypes = isTransferCategory(category)
      ? ["expense", "income", "payment", "transfer"]
      : ["expense", "payment"];
    const { data: allExpenses, error: listErr } = await supabase
      .from("transactions")
      .select("id, merchant, splits_json, type")
      .in("type", targetTypes);
    throwIfError(listErr, "List expenses for rule");

    const matchingIds = (allExpenses ?? [])
      .filter((t) => {
        if (t.splits_json) return false;
        const m = String(t.merchant).toLowerCase();
        const norm = normalizeMerchantKey(String(t.merchant));
        return m.includes(cleanPattern) || norm.includes(cleanPattern);
      })
      .map((t) => t.id);

    if (matchingIds.length > 0) {
      const bulkUpdate: Record<string, unknown> = { category };
      if (isTransferCategory(category)) {
        bulkUpdate.type = "transfer";
        bulkUpdate.notes = "User categorized";
      } else if (isPaymentCategory(category)) {
        bulkUpdate.type = "payment";
      }
      const { error: bulkErr } = await supabase
        .from("transactions")
        .update(bulkUpdate)
        .in("id", matchingIds);
      throwIfError(bulkErr, "Apply category rule to matching transactions");
    }
  }

  return getFinanceState();
}

export async function splitTransaction(
  transactionId: number,
  splits: TransactionSplit[]
): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { data: tx, error: fetchErr } = await supabase
    .from("transactions")
    .select("id, amount")
    .eq("id", transactionId)
    .single();
  throwIfError(fetchErr, "Fetch transaction to split");
  if (!tx) {
    throw new Error("Transaction not found.");
  }

  const validSplits = splits
    .map((s) => ({
      category: s.category.trim() || "Uncategorized",
      amount: Math.round(Number(s.amount) * 100) / 100,
    }))
    .filter((s) => s.amount > 0);

  if (validSplits.length < 2) {
    throw new Error("A split transaction requires at least 2 positive category lines.");
  }

  const sum = validSplits.reduce((acc, s) => acc + s.amount, 0);
  if (Math.abs(sum - Number(tx.amount)) > 0.02) {
    throw new Error("Split amounts must sum to the transaction total.");
  }

  const sorted = [...validSplits].sort((a, b) => b.amount - a.amount);
  const { error } = await supabase
    .from("transactions")
    .update({
      category: sorted[0].category,
      splits_json: JSON.stringify(validSplits),
    })
    .eq("id", transactionId);
  throwIfError(error, "Save split transaction");

  return getFinanceState();
}

export async function deleteCategoryRule(ruleId: number): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { error } = await supabase.from("category_rules").delete().eq("id", ruleId);
  throwIfError(error, "Delete category rule");
  return getFinanceState();
}

export async function upsertGoal(
  goal: Partial<SavingsGoal> & { id?: number }
): Promise<FinanceState> {
  const supabase = await ensureReady();
  const now = new Date().toISOString();
  if (goal.id) {
    const { data: existing } = await supabase
      .from("goals")
      .select("*")
      .eq("id", goal.id)
      .maybeSingle();
    if (existing) {
      const { error } = await supabase
        .from("goals")
        .update({
          name: goal.name ?? existing.name,
          target_amount: goal.targetAmount ?? existing.target_amount,
          current_amount: goal.currentAmount ?? existing.current_amount,
          target_date: goal.targetDate !== undefined ? goal.targetDate : existing.target_date,
          monthly_contribution: goal.monthlyContribution ?? existing.monthly_contribution,
          notes: goal.notes ?? existing.notes,
          updated_at: now,
        })
        .eq("id", goal.id);
      throwIfError(error, "Update goal");
    }
  } else {
    const { error } = await supabase.from("goals").insert({
      name: goal.name ?? "Savings Goal",
      target_amount: goal.targetAmount ?? 1000,
      current_amount: goal.currentAmount ?? 0,
      target_date: goal.targetDate ?? null,
      monthly_contribution: goal.monthlyContribution ?? 0,
      notes: goal.notes ?? "",
      updated_at: now,
    });
    throwIfError(error, "Insert goal");
  }
  return getFinanceState();
}

export async function contributeToGoal(id: number, amount: number): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { data: existing, error: fetchErr } = await supabase
    .from("goals")
    .select("current_amount")
    .eq("id", id)
    .single();
  throwIfError(fetchErr, "Fetch goal");
  const nextAmount = Math.max(0, Number(existing?.current_amount ?? 0) + Number(amount));
  const { error } = await supabase
    .from("goals")
    .update({ current_amount: nextAmount, updated_at: new Date().toISOString() })
    .eq("id", id);
  throwIfError(error, "Contribute to goal");
  return getFinanceState();
}

export async function deleteGoal(id: number): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { error } = await supabase.from("goals").delete().eq("id", id);
  throwIfError(error, "Delete goal");
  return getFinanceState();
}

export interface ManualHoldingInput {
  id?: string;
  ticker: string;
  name?: string;
  accountName?: string;
  institution?: string;
  securityType?: SecurityType | string;
  quantity: number;
  price: number;
  costBasis?: number | null;
}

export async function upsertManualHolding(input: ManualHoldingInput): Promise<FinanceState> {
  const supabase = await ensureReady();
  const now = new Date().toISOString();
  const { data: existingRow, error: fetchErr } = await supabase
    .from("connections")
    .select("id, credentials_json")
    .eq("provider", "manual_portfolio")
    .maybeSingle();
  throwIfError(fetchErr, "Fetch manual portfolio");

  let creds: { investmentHoldings?: InvestmentHolding[] } = {};
  if (existingRow?.credentials_json) {
    try {
      creds = JSON.parse(existingRow.credentials_json) as { investmentHoldings?: InvestmentHolding[] };
    } catch {
      creds = {};
    }
  }

  const holdings: InvestmentHolding[] = Array.isArray(creds.investmentHoldings)
    ? [...creds.investmentHoldings]
    : [];

  const ticker = String(input.ticker || "").trim().toUpperCase();
  if (!ticker) {
    throw new Error("Ticker symbol is required");
  }
  const qty = Math.max(0, Number(input.quantity || 0));
  const price = Math.max(0, Number(input.price || 0));
  const id = input.id?.trim() || `manual:${ticker}:${Date.now()}`;
  const nextHolding: InvestmentHolding = {
    id,
    accountName: input.accountName?.trim() || "Manual Brokerage",
    institution: input.institution?.trim() || "Manual",
    ticker,
    name: input.name?.trim() || ticker,
    securityType: normalizeSecurityType(input.securityType),
    quantity: qty,
    price,
    value: Math.round(qty * price * 100) / 100,
    costBasis: input.costBasis != null && Number.isFinite(Number(input.costBasis))
      ? Number(input.costBasis)
      : null,
    source: "manual",
    updatedAt: now,
  };

  const idx = holdings.findIndex((h) => h.id === id);
  if (idx >= 0) {
    holdings[idx] = nextHolding;
  } else {
    holdings.push(nextHolding);
  }

  const payloadJson = JSON.stringify({ ...creds, investmentHoldings: holdings });
  if (existingRow) {
    const { error } = await supabase
      .from("connections")
      .update({ credentials_json: payloadJson, last_synced_at: now })
      .eq("id", existingRow.id);
    throwIfError(error, "Update manual portfolio");
  } else {
    const { error } = await supabase.from("connections").insert({
      provider: "manual_portfolio",
      label: "Manual Portfolio",
      credentials_json: payloadJson,
      last_synced_at: now,
      status: "active",
      created_at: now,
    });
    throwIfError(error, "Create manual portfolio");
  }

  return getFinanceState();
}

export async function deleteManualHolding(id: string): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { data: existingRow, error: fetchErr } = await supabase
    .from("connections")
    .select("id, credentials_json")
    .eq("provider", "manual_portfolio")
    .maybeSingle();
  throwIfError(fetchErr, "Fetch manual portfolio");
  if (!existingRow) return getFinanceState();

  let creds: { investmentHoldings?: InvestmentHolding[] } = {};
  try {
    creds = JSON.parse(existingRow.credentials_json) as { investmentHoldings?: InvestmentHolding[] };
  } catch {
    creds = {};
  }
  const holdings = (Array.isArray(creds.investmentHoldings) ? creds.investmentHoldings : []).filter(
    (h) => h.id !== id
  );

  const { error } = await supabase
    .from("connections")
    .update({
      credentials_json: JSON.stringify({ ...creds, investmentHoldings: holdings }),
      last_synced_at: new Date().toISOString(),
    })
    .eq("id", existingRow.id);
  throwIfError(error, "Delete manual holding");
  return getFinanceState();
}

interface AppMetaCreds {
  budgetDueDays?: Record<string, number | null>;
  manualSubscriptions?: ManualSubscription[];
  hiddenSubscriptionKeys?: string[];
  dismissedAlertIds?: string[];
}

async function readAppMeta(supabase: SupabaseClient): Promise<{
  rowId: number | null;
  creds: AppMetaCreds;
}> {
  const { data: existingRow, error } = await supabase
    .from("connections")
    .select("id, credentials_json")
    .eq("provider", "app_meta")
    .maybeSingle();
  throwIfError(error, "Fetch app metadata");
  let creds: AppMetaCreds = {};
  if (existingRow?.credentials_json) {
    try {
      creds = JSON.parse(existingRow.credentials_json) as AppMetaCreds;
    } catch {
      creds = {};
    }
  }
  return { rowId: existingRow?.id ?? null, creds };
}

async function writeAppMeta(
  supabase: SupabaseClient,
  rowId: number | null,
  creds: AppMetaCreds
): Promise<void> {
  const now = new Date().toISOString();
  const payloadJson = JSON.stringify(creds);
  if (rowId !== null) {
    const { error } = await supabase
      .from("connections")
      .update({ credentials_json: payloadJson, last_synced_at: now })
      .eq("id", rowId);
    throwIfError(error, "Update app metadata");
  } else {
    const { error } = await supabase.from("connections").insert({
      provider: "app_meta",
      label: "App Metadata",
      credentials_json: payloadJson,
      last_synced_at: now,
      status: "active",
      created_at: now,
    });
    throwIfError(error, "Insert app metadata");
  }
}

export async function upsertManualSubscription(
  input: Omit<ManualSubscription, "id"> & { id?: string }
): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { rowId, creds } = await readAppMeta(supabase);

  const name = String(input.name || "").trim();
  if (!name) throw new Error("Subscription name is required");

  const list = Array.isArray(creds.manualSubscriptions)
    ? [...creds.manualSubscriptions]
    : [];
  const hidden = new Set(
    Array.isArray(creds.hiddenSubscriptionKeys) ? creds.hiddenSubscriptionKeys : []
  );

  const id = input.id?.trim() || `manual-sub:${Date.now()}`;
  const entry: ManualSubscription = {
    id,
    name,
    amount: Math.max(0, Math.round(Number(input.amount || 0) * 100) / 100),
    cadence:
      input.cadence === "weekly" || input.cadence === "annual"
        ? input.cadence
        : "monthly",
    group: String(input.group || "Memberships & Other").trim(),
    accountName: String(input.accountName || "Manual").trim(),
    nextDate: input.nextDate?.trim() || null,
    domain: input.domain?.trim() || null,
    replacesMerchantKey: input.replacesMerchantKey?.trim() || null,
  };

  if (entry.replacesMerchantKey) {
    hidden.add(entry.replacesMerchantKey);
  }

  const idx = list.findIndex((s) => s.id === id);
  if (idx >= 0) {
    list[idx] = entry;
  } else {
    list.push(entry);
  }

  await writeAppMeta(supabase, rowId, {
    ...creds,
    manualSubscriptions: list,
    hiddenSubscriptionKeys: Array.from(hidden),
  });
  return getFinanceState();
}

export async function updateSubscriptionVisibility(opts: {
  id?: string;
  merchantKey?: string;
  restoreMerchantKey?: string;
  restoreAll?: boolean;
  dismissAlertId?: string;
  restoreAlertId?: string;
  restoreAllAlerts?: boolean;
}): Promise<FinanceState> {
  const supabase = await ensureReady();
  const { rowId, creds } = await readAppMeta(supabase);

  let list = Array.isArray(creds.manualSubscriptions)
    ? [...creds.manualSubscriptions]
    : [];
  const hidden = new Set(
    Array.isArray(creds.hiddenSubscriptionKeys) ? creds.hiddenSubscriptionKeys : []
  );
  const dismissedAlerts = new Set(
    Array.isArray(creds.dismissedAlertIds) ? creds.dismissedAlertIds : []
  );

  if (opts.id) {
    list = list.filter((s) => s.id !== opts.id);
  }
  if (opts.merchantKey) {
    hidden.add(opts.merchantKey);
  }
  if (opts.restoreMerchantKey) {
    hidden.delete(opts.restoreMerchantKey);
  }
  if (opts.restoreAll) {
    hidden.clear();
  }
  if (opts.dismissAlertId) {
    dismissedAlerts.add(opts.dismissAlertId);
  }
  if (opts.restoreAlertId) {
    dismissedAlerts.delete(opts.restoreAlertId);
  }
  if (opts.restoreAllAlerts) {
    dismissedAlerts.clear();
  }

  await writeAppMeta(supabase, rowId, {
    ...creds,
    manualSubscriptions: list,
    hiddenSubscriptionKeys: Array.from(hidden),
    dismissedAlertIds: Array.from(dismissedAlerts),
  });
  return getFinanceState();
}
