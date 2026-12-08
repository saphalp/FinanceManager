import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyCategoryRules,
  computeCategoryComparisons,
  computeSpendingBreakdown,
  computeTopMerchants,
  extractRulePattern,
  filterTransactions,
  resolveTimeRangeBounds,
} from "../src/lib/spending-engine.ts";
import {
  computeBudgetCategoryCardOptimizer,
  computeCardOptimizer,
  computeFinancialSummary,
  computeRecordedDebtPayments,
  simulateDebtPayoff,
} from "../src/lib/finance-engine.ts";
import {
  computeMonthlyCashFlowSeries,
  computeNeedsAttention,
  computeThisMonthSummary,
  computeUpcomingBills,
} from "../src/lib/dashboard-engine.ts";
import {
  computeBudgetProgress,
  computeGoalProgress,
} from "../src/lib/budgets-goals-engine.ts";
import {
  computePortfolioSummary,
  simulatePortfolioGrowth,
} from "../src/lib/investments-engine.ts";
import {
  deduplicateByExternalId,
  findSupersededPendingIds,
  foldPlaidSyncPages,
  formatRelativeSyncAge,
  getLatestSyncTimestamp,
  hasStaleConnections,
  isConnectionStale,
} from "../src/lib/sync-utils.ts";
import { computeOptimalCardPaymentPlan } from "../src/lib/card-payment-planner.ts";
import { localIsoDate } from "../src/lib/format.ts";
import {
  computeSubscriptionsSummary,
  resolveSubscriptionBrand,
} from "../src/lib/subscriptions-engine.ts";
import { detectRecurringCharges } from "../src/lib/recurring-engine.ts";
import {
  computeTrendCallouts,
  computeWeeklySummary,
  detectFeeCharges,
} from "../src/lib/insights-engine.ts";
import {
  BUDGET_CATEGORIES,
  STANDARD_CATEGORIES,
  categoryToRewardBucket,
  inferCategoryFromMerchant,
  isBankCreditCardPaymentSignal,
  isCreditCardPaymentSignal,
  isPaymentCategory,
  matchToUserBudgetCategory,
  normalizeLegacyCategory,
  shouldSkipSyncedCardPayment,
} from "../src/lib/categories.ts";
import {
  computeEndOfMonthForecast,
  computeNetWorthSeries,
  computeThirtyDayBillsTimeline,
} from "../src/lib/forecast-engine.ts";
import { transactionsToCsv } from "../src/lib/format.ts";
import {
  classifyExpenseTransaction,
  predictCategoryFromModel,
  trainCategoryClassifier,
} from "../src/lib/category-model.ts";
import {
  answerFinanceQuestion,
  buildFinanceChatContext,
} from "../src/lib/finance-qa.ts";
import type {
  CategoryRule,
  CreditCard,
  FinanceState,
  Transaction,
} from "../src/lib/types.ts";

const sampleRules: CategoryRule[] = [
  { id: 1, merchantPattern: "shell", category: "Gas & Auto Insurance", createdAt: "2026-11-01" },
  { id: 2, merchantPattern: "rouses market", category: "Groceries & Household", createdAt: "2026-11-01" },
];

const sampleTransactions: Transaction[] = [
  {
    id: 1,
    accountId: 1,
    cardId: null,
    accountName: "Checking",
    date: "2026-11-15",
    merchant: "SHELL OIL 4412",
    category: "Uncategorized",
    amount: 45,
    type: "expense",
    notes: "",
  },
  {
    id: 2,
    accountId: null,
    cardId: 1,
    accountName: "Amex",
    date: "2026-11-10",
    merchant: "Target #102",
    category: "Shopping & Personal",
    amount: 100,
    type: "expense",
    notes: "",
    splits: [
      { category: "Groceries & Household", amount: 60 },
      { category: "Shopping & Personal", amount: 40 },
    ],
  },
  {
    id: 3,
    accountId: null,
    cardId: 1,
    accountName: "Amex",
    date: "2026-10-12",
    merchant: "Rouses Market",
    category: "Groceries & Household",
    amount: 120,
    type: "expense",
    notes: "",
  },
  {
    id: 4,
    accountId: null,
    cardId: 1,
    accountName: "Amex",
    date: "2026-09-12",
    merchant: "Rouses Market",
    category: "Groceries & Household",
    amount: 90,
    type: "expense",
    notes: "",
  },
  {
    id: 5,
    accountId: null,
    cardId: 1,
    accountName: "Amex",
    date: "2026-08-12",
    merchant: "Rouses Market",
    category: "Groceries & Household",
    amount: 90,
    type: "expense",
    notes: "",
  },
  {
    id: 6,
    accountId: 1,
    cardId: null,
    accountName: "Checking",
    date: "2026-11-01",
    merchant: "Payroll",
    category: "Income",
    amount: 3000,
    type: "income",
    notes: "",
  },
];

describe("spending-engine", () => {
  it("extracts clean rule patterns and applies saved rules", () => {
    assert.equal(extractRulePattern("SHELL OIL #4412 BATON ROUGE"), "shell oil");
    assert.equal(
      applyCategoryRules("SHELL OIL 4412", "Uncategorized", sampleRules),
      "Gas & Auto Insurance"
    );
    assert.equal(
      applyCategoryRules("Rouses Market #12", "Other", sampleRules),
      "Groceries & Household"
    );
  });

  it("resolves global time range presets accurately", () => {
    const ref = new Date(2026, 10, 26); // Nov 26, 2026
    const thisMonth = resolveTimeRangeBounds(
      { preset: "this_month", customStart: "", customEnd: "" },
      ref
    );
    assert.equal(thisMonth.startDate, "2026-11-01");
    assert.equal(thisMonth.endDate, "2026-11-30");

    const ytd = resolveTimeRangeBounds({ preset: "ytd", customStart: "", customEnd: "" }, ref);
    assert.equal(ytd.startDate, "2026-01-01");
    assert.equal(ytd.endDate, "2026-11-26");
  });

  it("aggregates split transactions properly in category breakdown", () => {
    const bounds = resolveTimeRangeBounds(
      { preset: "this_month", customStart: "", customEnd: "" },
      new Date(2026, 10, 26)
    );
    const breakdown = computeSpendingBreakdown(sampleTransactions, bounds);
    assert.equal(breakdown.totalSpent, 145);
    const groceries = breakdown.items.find((i) => i.category === "Groceries & Household");
    const shopping = breakdown.items.find((i) => i.category === "Shopping & Personal");
    assert.equal(groceries?.amount, 60);
    assert.equal(shopping?.amount, 40);
  });

  it("filters transactions by category (including split), account, and amount range", () => {
    const filtered = filterTransactions(sampleTransactions, {
      category: "Groceries & Household",
      accountName: "Amex",
      minAmount: 95,
      maxAmount: 130,
    });
    assert.equal(filtered.length, 2);
  });

  it("computes top merchants and MoM / 3-month averages", () => {
    const bounds = resolveTimeRangeBounds(
      { preset: "this_month", customStart: "", customEnd: "" },
      new Date(2026, 10, 26)
    );
    const merchants = computeTopMerchants(sampleTransactions, bounds);
    assert.equal(merchants[0].displayName, "Target #102");
    assert.equal(merchants[0].amount, 100);

    const comparisons = computeCategoryComparisons(sampleTransactions, new Date(2026, 10, 26));
    const groceries = comparisons.find((c) => c.category === "Groceries & Household");
    assert.equal(groceries?.currentMonth, 60);
    assert.equal(groceries?.lastMonth, 120);
    assert.equal(groceries?.threeMonthAvg, 100); // (120 + 90 + 90) / 3
    assert.equal(groceries?.vsLastMonthPct, -50);
  });
});

describe("debt payoff and utilization", () => {
  it("computes overall utilization and avalanche savings", () => {
    const cards: CreditCard[] = [
      {
        id: 1,
        name: "High APR",
        issuer: "Bank",
        last4: "1111",
        balance: 3000,
        creditLimit: 5000,
        apr: 28,
        minPayment: 90,
        dueDay: 15,
        statementDay: 20,
        rewards: { groceries: 1, dining: 1, gas: 1, travel: 1, streaming: 1, online: 1, other: 1 },
        color: "#000",
        connectionStatus: "manual",
        lastSyncedAt: null,
        notes: "",
      },
      {
        id: 2,
        name: "Low APR",
        issuer: "Bank",
        last4: "2222",
        balance: 1000,
        creditLimit: 5000,
        apr: 15,
        minPayment: 35,
        dueDay: 20,
        statementDay: 25,
        rewards: { groceries: 1, dining: 1, gas: 1, travel: 1, streaming: 1, online: 1, other: 1 },
        color: "#000",
        connectionStatus: "manual",
        lastSyncedAt: null,
        notes: "",
      },
    ];

    const autoLoan = {
      id: 1,
      lender: "Lender",
      vehicleName: "Car",
      originalAmount: 10000,
      currentBalance: 0,
      apr: 6,
      monthlyPayment: 0,
      dueDay: 10,
      termMonths: 60,
      remainingMonths: 0,
      estimatedVehicleValue: 10000,
    };

    const avalanche = simulateDebtPayoff(cards, autoLoan, [], "avalanche", 500, false);
    const snowball = simulateDebtPayoff(cards, autoLoan, [], "snowball", 500, false);
    assert.ok(avalanche.interestSaved > 0);
    assert.ok(avalanche.totalInterestPaid <= snowball.totalInterestPaid);

    const mockState: FinanceState = {
      taxSettings: {
        id: 1,
        grossAnnual: 100000,
        stateCode: "LA",
        filingStatus: "single",
        preTax401kPct: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthMonthly: 0,
        payFrequency: "monthly",
        monthlyExtraDebtBudget: 500,
        updatedAt: "",
      },
      paycheck: {
        grossAnnual: 100000,
        preTax401kAnnual: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthAnnual: 0,
        totalPreTaxAnnual: 0,
        federalStandardDeduction: 16100,
        federalTaxableIncome: 83900,
        federalTaxAnnual: 13170,
        federalBrackets: [],
        laStandardDeduction: 12875,
        laTaxableIncome: 87125,
        laTaxAnnual: 2613.75,
        socialSecurityAnnual: 6200,
        medicareAnnual: 1450,
        ficaAnnual: 7650,
        totalTaxAnnual: 23433.75,
        netAnnual: 76566.25,
        netMonthly: 6380.52,
        netBiweekly: 2944.86,
        netWeekly: 1472.43,
        grossMonthly: 8333.33,
        grossBiweekly: 3846.15,
        grossWeekly: 1923.08,
        effectiveTaxRatePct: 23.43,
        marginalFederalRatePct: 22,
      },
      creditCards: cards,
      autoLoan,
      personalDebts: [],
      debtPaymentLogs: [],
      bankAccounts: [],
      transactions: [],
      budgets: [],
      goals: [],
      snapshots: [],
      connections: [],
      categoryRules: [],
    };
    const summary = computeFinancialSummary(mockState);
    assert.equal(summary.overallUtilizationPct, 40);
  });
});

describe("dashboard-engine (safe-to-spend, attention, cash-flow)", () => {
  it("computes safe-to-spend, upcoming bills across month wrap, and attention flags", () => {
    const refDate = new Date(2026, 10, 26); // Nov 26, 2026
    const state: FinanceState = {
      taxSettings: {
        id: 1,
        grossAnnual: 100000,
        stateCode: "LA",
        filingStatus: "single",
        preTax401kPct: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthMonthly: 0,
        payFrequency: "monthly",
        monthlyExtraDebtBudget: 500,
        updatedAt: "",
      },
      paycheck: {
        grossAnnual: 100000,
        preTax401kAnnual: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthAnnual: 0,
        totalPreTaxAnnual: 0,
        federalStandardDeduction: 16100,
        federalTaxableIncome: 83900,
        federalTaxAnnual: 13170,
        federalBrackets: [],
        laStandardDeduction: 12875,
        laTaxableIncome: 87125,
        laTaxAnnual: 2613.75,
        socialSecurityAnnual: 6200,
        medicareAnnual: 1450,
        ficaAnnual: 7650,
        totalTaxAnnual: 23433.75,
        netAnnual: 76566.25,
        netMonthly: 6000,
        netBiweekly: 2944.86,
        netWeekly: 1472.43,
        grossMonthly: 8333.33,
        grossBiweekly: 3846.15,
        grossWeekly: 1923.08,
        effectiveTaxRatePct: 23.43,
        marginalFederalRatePct: 22,
      },
      creditCards: [
        {
          id: 1,
          name: "Near Limit Card",
          issuer: "Chase",
          last4: "4821",
          balance: 4500,
          creditLimit: 5000, // 90% utilization
          apr: 24,
          minPayment: 150,
          dueDay: 2, // Dec 2 -> 6 days from Nov 26
          statementDay: 10,
          rewards: { groceries: 1, dining: 1, gas: 1, travel: 1, streaming: 1, online: 1, other: 1 },
          color: "#000",
          connectionStatus: "manual",
          lastSyncedAt: null,
          notes: "",
        },
      ],
      autoLoan: {
        id: 1,
        lender: "Lender",
        vehicleName: "Car",
        originalAmount: 20000,
        currentBalance: 15000,
        apr: 6,
        monthlyPayment: 450,
        dueDay: 28, // Nov 28 -> 2 days away
        termMonths: 60,
        remainingMonths: 40,
        estimatedVehicleValue: 16000,
      },
      personalDebts: [],
      debtPaymentLogs: [],
      bankAccounts: [],
      transactions: [
        {
          id: 10,
          accountId: 1,
          cardId: null,
          accountName: "Checking",
          date: "2026-11-01",
          merchant: "Payroll",
          category: "Income",
          amount: 3000,
          type: "income",
          notes: "",
        },
        {
          id: 11,
          accountId: 1,
          cardId: null,
          accountName: "Checking",
          date: "2026-11-05",
          merchant: "Groceries Co",
          category: "Groceries & Household",
          amount: 200,
          type: "expense",
          notes: "",
        },
        {
          id: 12,
          accountId: 1,
          cardId: null,
          accountName: "Checking",
          date: "2026-11-10",
          merchant: "Coffee Spot",
          category: "Dining & Coffee",
          amount: 10,
          type: "expense",
          notes: "",
        },
        {
          id: 13,
          accountId: 1,
          cardId: null,
          accountName: "Checking",
          date: "2026-11-20",
          merchant: "Coffee Spot",
          category: "Dining & Coffee",
          amount: 40, // 4x typical ($10)
          type: "expense",
          notes: "",
        },
        {
          id: 14,
          accountId: 1,
          cardId: null,
          accountName: "Checking",
          date: "2026-11-22",
          merchant: "Mystery Store",
          category: "Uncategorized",
          amount: 75,
          type: "expense",
          notes: "",
        },
      ],
      budgets: [
        { id: 1, category: "Groceries & Household", monthlyLimit: 500, isEssential: true, spendCategory: "groceries" },
        { id: 2, category: "Dining & Coffee", monthlyLimit: 200, isEssential: false, spendCategory: "dining" },
      ],
      goals: [],
      snapshots: [],
      connections: [],
      categoryRules: [],
    };

    const bounds = resolveTimeRangeBounds({ preset: "this_month", customStart: "", customEnd: "" }, refDate);
    const monthSummary = computeThisMonthSummary(state, bounds, refDate);
    // Does not assume netMonthly ($6,000); uses verified Payroll deposit ($3,000)
    // verifiedIncome = 3000, moneyOut = 325, remainingDebtMins = 600, remainingBudgets = 450
    // safeToSpend = 3000 - 325 - 600 - 450 = 1625
    assert.equal(monthSummary.moneyIn, 3000);
    assert.equal(monthSummary.verifiedIncome, 3000);
    assert.equal(monthSummary.directDepositTotal, 3000);
    assert.equal(monthSummary.directDepositCount, 1);
    assert.equal(monthSummary.moneyOut, 325);
    assert.equal(monthSummary.safeToSpend, 1625);

    const noIncomeState: FinanceState = {
      ...state,
      transactions: state.transactions.filter((t) => t.type !== "income"),
    };
    const noIncomeSummary = computeThisMonthSummary(noIncomeState, bounds, refDate);
    assert.equal(noIncomeSummary.verifiedIncome, 0);
    assert.equal(noIncomeSummary.directDepositCount, 0);
    assert.equal(noIncomeSummary.safeToSpend, -1375);

    const bills = computeUpcomingBills(state, 7, refDate);
    assert.equal(bills.length, 2);
    assert.equal(bills[0].daysUntilDue, 2); // Auto loan Nov 28
    assert.equal(bills[1].daysUntilDue, 6); // Card Dec 2 (wraparound)

    const attention = computeNeedsAttention(state, bounds, refDate);
    assert.ok(attention.some((a) => a.category === "uncategorized"));
    assert.ok(attention.some((a) => a.category === "unusual"));
    assert.ok(attention.some((a) => a.category === "due_soon"));
    assert.ok(attention.some((a) => a.category === "near_limit"));

    const series = computeMonthlyCashFlowSeries(state, refDate);
    assert.equal(series.length, 30);
    assert.equal(series[25].actualNet, 2675); // day 26 actual net = 3000 - 325
    assert.equal(series[26].actualNet, null); // day 27 projected forward
  });
});

describe("budgets-goals-engine (pace, thresholds, rollover, goals)", () => {
  it("computes budget thresholds, pace indicator, and unspent rollover", () => {
    const refDate = new Date(2026, 10, 15); // 15/30 = 50% through month
    const budgets = [
      { id: 1, category: "Dining & Coffee", monthlyLimit: 200, isEssential: false, spendCategory: "dining" as const, rollover: false },
      { id: 2, category: "Groceries & Household", monthlyLimit: 400, isEssential: true, spendCategory: "groceries" as const, rollover: true },
      { id: 3, category: "Shopping & Personal", monthlyLimit: 100, isEssential: false, spendCategory: "online" as const, rollover: false },
    ];
    const txs: Transaction[] = [
      { id: 1, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-05", merchant: "Bistro", category: "Dining & Coffee", amount: 170, type: "expense", notes: "" }, // 85% -> warning
      { id: 2, accountId: 1, cardId: null, accountName: "Card", date: "2026-10-10", merchant: "Rouses", category: "Groceries & Household", amount: 300, type: "expense", notes: "" }, // 100 unspent rolls over -> 500 effective
      { id: 3, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-08", merchant: "Rouses", category: "Groceries & Household", amount: 250, type: "expense", notes: "" }, // 250/500 = 50% -> neutral
      { id: 4, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-12", merchant: "Amazon", category: "Shopping & Personal", amount: 120, type: "expense", notes: "" }, // 120% -> over
    ];

    const res = computeBudgetProgress(budgets, txs, refDate);
    assert.equal(res.monthElapsedPct, 50);

    const dining = res.items.find((i) => i.category === "Dining & Coffee");
    assert.equal(dining?.status, "warning");
    assert.equal(dining?.usedPct, 85);
    assert.equal(dining?.aheadOfPace, true);

    const groceries = res.items.find((i) => i.category === "Groceries & Household");
    assert.equal(groceries?.rolloverAmount, 100);
    assert.equal(groceries?.effectiveLimit, 500);
    assert.equal(groceries?.status, "neutral");

    const shopping = res.items.find((i) => i.category === "Shopping & Personal");
    assert.equal(shopping?.status, "over");
  });

  it("projects savings goal completion date and target pace", () => {
    const refDate = new Date(2026, 10, 1); // Nov 2026
    const goals = [
      {
        id: 1,
        name: "Emergency Fund",
        targetAmount: 6000,
        currentAmount: 2000,
        targetDate: "2027-07-01", // 8 months -> needs 500/mo
        monthlyContribution: 500,
        notes: "",
        updatedAt: "",
      },
    ];
    const res = computeGoalProgress(goals, refDate);
    assert.equal(res[0].remaining, 4000);
    assert.equal(res[0].monthsToGoal, 8);
    assert.equal(res[0].projectedDateLabel, "Jul 2027");
    assert.equal(res[0].onTrack, true);
  });

  it("excludes owed_to_me IOUs from totalDebt and includes auto loan in monthly interest", () => {
    const state: FinanceState = {
      taxSettings: {
        id: 1,
        grossAnnual: 100000,
        stateCode: "LA",
        filingStatus: "single",
        preTax401kPct: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthMonthly: 0,
        payFrequency: "monthly",
        monthlyExtraDebtBudget: 500,
        updatedAt: "",
      },
      paycheck: {
        grossAnnual: 100000,
        preTax401kAnnual: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthAnnual: 0,
        totalPreTaxAnnual: 0,
        federalStandardDeduction: 16100,
        federalTaxableIncome: 83900,
        federalTaxAnnual: 13170,
        federalBrackets: [],
        laStandardDeduction: 12875,
        laTaxableIncome: 87125,
        laTaxAnnual: 2613.75,
        socialSecurityAnnual: 6200,
        medicareAnnual: 1450,
        ficaAnnual: 7650,
        totalTaxAnnual: 23433.75,
        netAnnual: 76566.25,
        netMonthly: 6380.52,
        netBiweekly: 2944.86,
        netWeekly: 1472.43,
        grossMonthly: 8333.33,
        grossBiweekly: 3846.15,
        grossWeekly: 1923.08,
        effectiveTaxRatePct: 23.43,
        marginalFederalRatePct: 22,
      },
      creditCards: [
        {
          id: 1,
          name: "Card A",
          issuer: "Bank",
          last4: "1234",
          balance: 1200,
          creditLimit: 5000,
          apr: 24, // $24/mo
          minPayment: 50,
          dueDay: 15,
          statementDay: 20,
          rewards: { groceries: 1, dining: 1, gas: 1, travel: 1, streaming: 1, online: 1, other: 1 },
          color: "#000",
          connectionStatus: "manual",
          lastSyncedAt: null,
          notes: "",
        },
      ],
      autoLoan: {
        id: 1,
        lender: "Lender",
        vehicleName: "Car",
        originalAmount: 15000,
        currentBalance: 12000,
        apr: 6, // $60/mo
        monthlyPayment: 300,
        dueDay: 10,
        termMonths: 60,
        remainingMonths: 40,
        estimatedVehicleValue: 13000,
      },
      personalDebts: [
        { id: 1, personName: "Nemica", balance: 1000, originalAmount: 1000, dueNote: "", priority: 1, notes: "", direction: "owed_by_me", updatedAt: "" },
        { id: 2, personName: "Friend", balance: 400, originalAmount: 400, dueNote: "", priority: 2, notes: "", direction: "owed_to_me", updatedAt: "" },
      ],
      debtPaymentLogs: [],
      bankAccounts: [],
      transactions: [],
      budgets: [],
      goals: [],
      snapshots: [],
      connections: [],
      categoryRules: [],
    };

    const summary = computeFinancialSummary(state);
    assert.equal(summary.personalDebtTotal, 1000);
    assert.equal(summary.personalReceivableTotal, 400);
    assert.equal(summary.totalDebt, 14200);
    assert.equal(summary.monthlyCardInterestEst, 24);
    assert.equal(summary.monthlyAutoInterestEst, 60);
    assert.equal(summary.monthlyTotalInterestEst, 84);
  });
});

describe("recurring-engine", () => {
  it("detects recurring charges, price increases, duplicates, and trials", () => {
    const refDate = new Date(2026, 10, 26); // Nov 26, 2026
    const txs: Transaction[] = [
      { id: 1, accountId: 1, cardId: null, accountName: "Card", date: "2026-10-15", merchant: "Netflix", category: "Streaming & Subscriptions", amount: 15.49, type: "expense", notes: "" },
      { id: 2, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-15", merchant: "Netflix", category: "Streaming & Subscriptions", amount: 19.99, type: "expense", notes: "" }, // +29% price increase
      { id: 3, accountId: 1, cardId: null, accountName: "Card", date: "2026-10-10", merchant: "Hulu", category: "Streaming & Subscriptions", amount: 17.99, type: "expense", notes: "" },
      { id: 4, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-10", merchant: "Hulu", category: "Streaming & Subscriptions", amount: 17.99, type: "expense", notes: "" }, // overlaps with Netflix
      { id: 5, accountId: 1, cardId: null, accountName: "Card", date: "2026-10-05", merchant: "Planet Fitness", category: "Health & Gym", amount: 24.99, type: "expense", notes: "" },
      { id: 6, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-05", merchant: "Planet Fitness", category: "Health & Gym", amount: 24.99, type: "expense", notes: "" },
      { id: 7, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-12", merchant: "Planet Fitness", category: "Health & Gym", amount: 24.99, type: "expense", notes: "" }, // duplicate within 7 days
      { id: 8, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-16", merchant: "Adobe Creative Trial", category: "Shopping & Personal", amount: 0.99, type: "expense", notes: "" }, // trial
    ];

    const res = detectRecurringCharges(txs, refDate);
    assert.equal(res.items.length, 3);
    assert.equal(res.totalMonthly, 62.97); // 19.99 + 17.99 + 24.99
    assert.equal(res.totalAnnual, 755.64);
    assert.ok(res.flags.some((f) => f.kind === "price_increase" && f.merchantKey === "netflix"));
    assert.ok(res.flags.some((f) => f.kind === "duplicate" && f.title.includes("video streaming")));
    assert.ok(res.flags.some((f) => f.kind === "duplicate" && f.merchantKey === "planet fitness"));
    assert.ok(res.flags.some((f) => f.kind === "trial" && f.merchantKey === "adobe creative trial"));
  });

  it("does not mark regular grocery, dining, or shopping trips as recurring", () => {
    const refDate = new Date(2026, 10, 26);
    const txs: Transaction[] = [
      { id: 1, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-01", merchant: "Rouses Market", category: "Groceries & Household", amount: 84.12, type: "expense", notes: "" },
      { id: 2, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-08", merchant: "Rouses Market", category: "Groceries & Household", amount: 112.45, type: "expense", notes: "" },
      { id: 3, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-15", merchant: "Rouses Market", category: "Groceries & Household", amount: 67.3, type: "expense", notes: "" },
      { id: 4, accountId: 1, cardId: null, accountName: "Card", date: "2026-10-15", merchant: "Target", category: "Shopping & Personal", amount: 45, type: "expense", notes: "" },
      { id: 5, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-14", merchant: "Target", category: "Shopping & Personal", amount: 120, type: "expense", notes: "" },
      { id: 6, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-03", merchant: "Coffee Spot", category: "Dining & Coffee", amount: 6.5, type: "expense", notes: "" },
      { id: 7, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-10", merchant: "Coffee Spot", category: "Dining & Coffee", amount: 9.75, type: "expense", notes: "" },
    ];

    const res = detectRecurringCharges(txs, refDate);
    assert.equal(res.items.length, 0);
  });
});

describe("cashback optimizer", () => {
  it("picks highest multiplier card per category, breaks ties by APR, and uses actual spend", () => {
    const cards: CreditCard[] = [
      {
        id: 1,
        name: "High APR Card",
        issuer: "Bank",
        last4: "1111",
        balance: 500,
        creditLimit: 5000,
        apr: 26,
        minPayment: 25,
        dueDay: 10,
        statementDay: 15,
        rewards: { groceries: 3, dining: 3, gas: 1, travel: 1, streaming: 3, online: 1, other: 1 },
        color: "#000",
        connectionStatus: "manual",
        lastSyncedAt: null,
        notes: "",
      },
      {
        id: 2,
        name: "Low APR Dining Card",
        issuer: "Chase",
        last4: "2222",
        balance: 500,
        creditLimit: 5000,
        apr: 18,
        minPayment: 25,
        dueDay: 15,
        statementDay: 20,
        rewards: { groceries: 1, dining: 3, gas: 5, travel: 3, streaming: 1, online: 1, other: 1.5 },
        color: "#000",
        connectionStatus: "manual",
        lastSyncedAt: null,
        notes: "",
      },
    ];
    const budgets = [
      { id: 1, category: "Groceries & Household", monthlyLimit: 400, isEssential: true, spendCategory: "groceries" as const },
      { id: 2, category: "Dining & Coffee", monthlyLimit: 200, isEssential: false, spendCategory: "dining" as const },
    ];
    const txs: Transaction[] = [
      { id: 1, accountId: 1, cardId: 1, accountName: "High APR Card", date: "2026-11-10", merchant: "Rouses", category: "Groceries & Household", amount: 500, type: "expense", notes: "" },
      { id: 2, accountId: 1, cardId: 2, accountName: "Low APR Dining Card", date: "2026-11-12", merchant: "Shell", category: "Gas & Auto Insurance", amount: 100, type: "expense", notes: "" },
    ];

    const opt = computeCardOptimizer(cards, budgets, txs);
    const groceries = opt.recommendations.find((r) => r.category === "groceries");
    const dining = opt.recommendations.find((r) => r.category === "dining");
    const gas = opt.recommendations.find((r) => r.category === "gas");

    assert.equal(groceries?.bestCard?.id, 1);
    assert.equal(groceries?.monthlySpend, 500);
    assert.equal(groceries?.monthlyCashback, 15);
    assert.equal(dining?.bestCard?.id, 2); // ties 3% dining, wins on higher other rate + lower APR
    assert.equal(dining?.monthlySpend, 200); // budget fallback when no dining tx yet
    assert.equal(gas?.bestCard?.id, 2);
    assert.equal(gas?.monthlySpend, 100);
    assert.equal(gas?.monthlyCashback, 5);
    assert.equal(opt.spendSourceUsed, "mixed");
  });
});

describe("insights-engine (fees, trends, weekly summary)", () => {
  it("detects late, overdraft, and foreign transaction fees", () => {
    const txs: Transaction[] = [
      { id: 1, accountId: 1, cardId: null, accountName: "Checking", date: "2026-11-20", merchant: "Chase Overdraft Fee", category: "Other", amount: 34, type: "expense", notes: "" },
      { id: 2, accountId: null, cardId: 1, accountName: "Card", date: "2026-11-22", merchant: "Capital One Late Fee", category: "Fees & Interest", amount: 39, type: "expense", notes: "" },
      { id: 3, accountId: null, cardId: 1, accountName: "Card", date: "2026-11-24", merchant: "Foreign Transaction Fee", category: "Other", amount: 4.5, type: "expense", notes: "" },
      { id: 4, accountId: 1, cardId: null, accountName: "Checking", date: "2026-11-25", merchant: "Rouses Market", category: "Groceries & Household", amount: 80, type: "expense", notes: "" },
    ];
    const fees = detectFeeCharges(txs);
    assert.equal(fees.length, 3);
    assert.ok(fees.some((f) => f.feeKind === "overdraft"));
    assert.ok(fees.some((f) => f.feeKind === "late"));
    assert.ok(fees.some((f) => f.feeKind === "foreign_tx"));
  });

  it("computes category trend callouts and 7-day weekly summary", () => {
    const refDate = new Date(2026, 10, 26); // Nov 26, 2026
    const txs: Transaction[] = [
      { id: 1, accountId: 1, cardId: null, accountName: "Card", date: "2026-08-10", merchant: "Rouses", category: "Groceries & Household", amount: 300, type: "expense", notes: "" },
      { id: 2, accountId: 1, cardId: null, accountName: "Card", date: "2026-09-10", merchant: "Rouses", category: "Groceries & Household", amount: 300, type: "expense", notes: "" },
      { id: 3, accountId: 1, cardId: null, accountName: "Card", date: "2026-10-10", merchant: "Rouses", category: "Groceries & Household", amount: 300, type: "expense", notes: "" },
      { id: 4, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-24", merchant: "Rouses", category: "Groceries & Household", amount: 420, type: "expense", notes: "" }, // +40% vs 300 avg
      { id: 5, accountId: 1, cardId: null, accountName: "Card", date: "2026-11-15", merchant: "Cafe", category: "Dining & Coffee", amount: 100, type: "expense", notes: "" }, // prior 7d (Nov 13-19)
    ];

    const trends = computeTrendCallouts(txs, refDate);
    assert.equal(trends.length, 1);
    assert.equal(trends[0].category, "Groceries & Household");
    assert.equal(trends[0].direction, "up");
    assert.equal(trends[0].pctChange, 40);

    const weekly = computeWeeklySummary(txs, refDate);
    assert.equal(weekly.totalSpent, 420);
    assert.equal(weekly.priorWeekSpent, 100);
    assert.equal(weekly.deltaPct, 320);
    assert.equal(weekly.topCategory, "Groceries & Household");
  });
});

describe("forecast-engine (end-of-month, 30-day timeline, net worth)", () => {
  it("projects end-of-month liquid balance, 30-day bills timeline, and live net worth", () => {
    const refDate = new Date(2026, 10, 20); // Nov 20, 2026 (10 days remaining in Nov)
    const state: FinanceState = {
      taxSettings: {
        id: 1,
        grossAnnual: 100000,
        stateCode: "LA",
        filingStatus: "single",
        preTax401kPct: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthMonthly: 0,
        payFrequency: "monthly",
        monthlyExtraDebtBudget: 500,
        updatedAt: "",
      },
      paycheck: {
        grossAnnual: 100000,
        preTax401kAnnual: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthAnnual: 0,
        totalPreTaxAnnual: 0,
        federalStandardDeduction: 16100,
        federalTaxableIncome: 83900,
        federalTaxAnnual: 13170,
        federalBrackets: [],
        laStandardDeduction: 12875,
        laTaxableIncome: 87125,
        laTaxAnnual: 2613.75,
        socialSecurityAnnual: 6200,
        medicareAnnual: 1450,
        ficaAnnual: 7650,
        totalTaxAnnual: 23433.75,
        netAnnual: 76566.25,
        netMonthly: 6000,
        netBiweekly: 2944.86,
        netWeekly: 1472.43,
        grossMonthly: 8333.33,
        grossBiweekly: 3846.15,
        grossWeekly: 1923.08,
        effectiveTaxRatePct: 23.43,
        marginalFederalRatePct: 22,
      },
      creditCards: [
        {
          id: 1,
          name: "Sapphire",
          issuer: "Chase",
          last4: "4821",
          balance: 2000,
          creditLimit: 10000,
          apr: 22,
          minPayment: 100,
          dueDay: 25, // Nov 25 -> 5 days away (before month end)
          statementDay: 1,
          rewards: { groceries: 1, dining: 1, gas: 1, travel: 1, streaming: 1, online: 1, other: 1 },
          color: "#000",
          connectionStatus: "manual",
          lastSyncedAt: null,
          notes: "",
        },
      ],
      autoLoan: {
        id: 1,
        lender: "Lender",
        vehicleName: "Car",
        originalAmount: 20000,
        currentBalance: 10000,
        apr: 6,
        monthlyPayment: 400,
        dueDay: 5, // Dec 5 -> 15 days away (in 30-day timeline, after Nov 30)
        termMonths: 60,
        remainingMonths: 25,
        estimatedVehicleValue: 15000,
      },
      personalDebts: [],
      debtPaymentLogs: [],
      bankAccounts: [
        {
          id: 1,
          name: "Checking",
          institution: "Chase",
          accountType: "checking",
          last4: "1111",
          balance: 5000,
          apy: 0,
          isLiquid: true,
          connectionStatus: "manual",
          lastSyncedAt: null,
        },
      ],
      transactions: [
        { id: 1, accountId: 1, cardId: null, accountName: "Checking", date: "2026-11-01", merchant: "Payroll", category: "Income", amount: 6000, type: "income", notes: "" },
        { id: 2, accountId: 1, cardId: null, accountName: "Checking", date: "2026-10-28", merchant: "Netflix", category: "Streaming & Subscriptions", amount: 20, type: "expense", notes: "" },
        { id: 3, accountId: 1, cardId: null, accountName: "Checking", date: "2026-11-28", merchant: "Netflix", category: "Streaming & Subscriptions", amount: 20, type: "expense", notes: "" },
        { id: 4, accountId: 1, cardId: null, accountName: "Checking", date: "2026-11-10", merchant: "Rouses", category: "Groceries & Household", amount: 300, type: "expense", notes: "" }, // variable: 300 / 30 = $10/day
      ],
      budgets: [],
      goals: [],
      snapshots: [
        { id: 1, month: "Oct '26", totalAssets: 19000, liquidCash: 4000, totalDebt: 13000, netWorth: 6000 },
      ],
      connections: [],
      categoryRules: [],
    };

    const timeline = computeThirtyDayBillsTimeline(state, refDate);
    assert.ok(timeline.some((b) => b.name === "Sapphire" && b.daysUntilDue === 5));
    assert.ok(timeline.some((b) => b.name === "Car" && b.daysUntilDue === 15));

    const eom = computeEndOfMonthForecast(state, refDate);
    // currentLiquidCash=5000, remainingIncome=0, upcomingBeforeNov30=100 (Sapphire Nov 25), dailyAvgVariable=10 * 10d = 100
    assert.equal(eom.projectedEndOfMonthBalance, 4800);

    const nw = computeNetWorthSeries(state, refDate);
    assert.equal(nw.length, 2);
    // Assets: 5000 cash + 15000 car = 20000; Debt: 2000 + 10000 = 12000 -> netWorth 8000
    assert.equal(nw[1].netWorth, 8000);
  });

  it("exports filtered transactions to properly escaped CSV", () => {
    const csv = transactionsToCsv([
      {
        date: "2026-11-26",
        merchant: 'Bistro "Downtown", LLC',
        accountName: "Checking",
        category: "Dining & Coffee",
        type: "expense",
        amount: 42.5,
        notes: "Dinner",
        splits: null,
      },
    ]);
    const lines = csv.split("\n");
    assert.equal(lines.length, 2);
    assert.ok(lines[0].startsWith("Date,Merchant,Account,Category"));
    assert.ok(lines[1].includes('"Bistro ""Downtown"", LLC"'));
    assert.ok(lines[1].includes("42.50"));
  });
});

describe("category-model (incremental ML classifier)", () => {
  it("learns from labeled transactions and improves when user recategorizes", () => {
    const history: Transaction[] = [
      { id: 1, accountId: 1, cardId: null, accountName: "Amex", date: "2026-10-01", merchant: "COSTCO WHOLESALE #102", category: "Groceries & Household", amount: 145, type: "expense", notes: "User categorized" },
      { id: 2, accountId: 1, cardId: null, accountName: "Discover", date: "2026-10-05", merchant: "COSTCO GAS #102", category: "Gas & Auto Insurance", amount: 42, type: "expense", notes: "User categorized" },
      { id: 3, accountId: 1, cardId: null, accountName: "Sapphire", date: "2026-10-12", merchant: "GNC NUTRITION", category: "Shopping & Personal", amount: 55, type: "expense", notes: "Synced" },
    ];

    const initialModel = trainCategoryClassifier(history, []);
    const wholesaleGuess = classifyExpenseTransaction(
      { merchant: "COSTCO WHOLESALE #299", amount: 160, accountName: "Amex" },
      [],
      initialModel
    );
    const gasGuess = classifyExpenseTransaction(
      { merchant: "COSTCO GAS #299", amount: 39, accountName: "Discover" },
      [],
      initialModel
    );
    assert.equal(wholesaleGuess.category, "Groceries & Household");
    assert.equal(wholesaleGuess.source, "model");
    assert.equal(gasGuess.category, "Gas & Auto Insurance");

    // Simulate user recategorizing GNC from Plaid's "Shopping & Personal" to "Health & Gym"
    const updatedHistory: Transaction[] = [
      ...history.slice(0, 2),
      { ...history[2], category: "Health & Gym", notes: "User categorized" },
      { id: 4, accountId: 1, cardId: null, accountName: "Sapphire", date: "2026-11-18", merchant: "GNC SUPPLEMENT #41", category: "Health & Gym", amount: 62, type: "expense", notes: "User categorized" },
    ];
    const improvedModel = trainCategoryClassifier(updatedHistory, []);
    const gncPred = predictCategoryFromModel(improvedModel, {
      merchant: "GNC NUTRITION #88",
      amount: 58,
      accountName: "Sapphire",
    });
    assert.equal(gncPred?.category, "Health & Gym");
    assert.ok((gncPred?.confidence ?? 0) > 0.65);

    // Exact saved rule always overrides statistical model
    const ruleOverride = classifyExpenseTransaction(
      { merchant: "GNC NUTRITION #88", amount: 58, accountName: "Sapphire" },
      [{ id: 1, merchantPattern: "gnc", category: "Shopping & Personal", createdAt: "2026-11-20" }],
      improvedModel
    );
    assert.equal(ruleOverride.category, "Shopping & Personal");
    assert.equal(ruleOverride.source, "rule");
  });
});

describe("finance-qa (financial assistant answers)", () => {
  it("answers spending, merchant, safe-to-spend, and card cashback questions from live state", () => {
    const refDate = new Date(2026, 10, 26);
    const bounds = resolveTimeRangeBounds({ preset: "this_month", customStart: "", customEnd: "" }, refDate);
    const state: FinanceState = {
      taxSettings: {
        id: 1,
        grossAnnual: 100000,
        stateCode: "LA",
        filingStatus: "single",
        preTax401kPct: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthMonthly: 0,
        payFrequency: "biweekly",
        monthlyExtraDebtBudget: 500,
        updatedAt: "",
      },
      paycheck: {
        grossAnnual: 100000,
        preTax401kAnnual: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthAnnual: 0,
        totalPreTaxAnnual: 0,
        federalStandardDeduction: 16100,
        federalTaxableIncome: 83900,
        federalTaxAnnual: 13170,
        federalBrackets: [],
        laStandardDeduction: 12875,
        laTaxableIncome: 87125,
        laTaxAnnual: 2613.75,
        socialSecurityAnnual: 6200,
        medicareAnnual: 1450,
        ficaAnnual: 7650,
        totalTaxAnnual: 23433.75,
        netAnnual: 76566.25,
        netMonthly: 6000,
        netBiweekly: 2944.86,
        netWeekly: 1472.43,
        grossMonthly: 8333.33,
        grossBiweekly: 3846.15,
        grossWeekly: 1923.08,
        effectiveTaxRatePct: 23.43,
        marginalFederalRatePct: 22,
      },
      creditCards: [
        {
          id: 1,
          name: "Amex Blue Cash Everyday",
          issuer: "American Express",
          last4: "1008",
          balance: 1000,
          creditLimit: 5000,
          apr: 22,
          minPayment: 50,
          dueDay: 15,
          statementDay: 20,
          rewards: { groceries: 3, dining: 1, gas: 3, travel: 1, streaming: 1, online: 3, other: 1 },
          color: "#14533c",
          connectionStatus: "manual",
          lastSyncedAt: null,
          notes: "",
        },
      ],
      autoLoan: {
        id: 1,
        lender: "Lender",
        vehicleName: "Car",
        originalAmount: 15000,
        currentBalance: 0,
        apr: 6,
        monthlyPayment: 0,
        dueDay: 10,
        termMonths: 60,
        remainingMonths: 0,
        estimatedVehicleValue: 15000,
      },
      personalDebts: [],
      debtPaymentLogs: [],
      bankAccounts: [
        { id: 1, name: "Checking", institution: "Chase", accountType: "checking", last4: "1111", balance: 4000, apy: 0, isLiquid: true, connectionStatus: "manual", lastSyncedAt: null },
      ],
      transactions: [
        { id: 1, accountId: 1, cardId: null, accountName: "Checking", date: "2026-11-01", merchant: "Employer Direct Deposit", category: "Income", amount: 3000, type: "income", notes: "" },
        { id: 2, accountId: null, cardId: 1, accountName: "Amex Blue Cash Everyday", date: "2026-11-12", merchant: "Rouses Market", category: "Groceries & Household", amount: 120, type: "expense", notes: "" },
      ],
      budgets: [
        { id: 1, category: "Groceries & Household", monthlyLimit: 400, isEssential: true, spendCategory: "groceries" },
      ],
      goals: [],
      snapshots: [],
      connections: [],
      categoryRules: [],
    };

    const merchRes = answerFinanceQuestion("How much did I spend at Rouses?", state, bounds, refDate);
    assert.ok(merchRes.answer.includes("$120.00"));
    assert.ok(merchRes.links?.[0].href.includes("merchant=rouses"));

    const safeRes = answerFinanceQuestion("What's my safe to spend?", state, bounds, refDate);
    // 3000 - 120 - 50 - (400-120=280) = 2550
    assert.ok(safeRes.answer.includes("$2,550.00"));

    const cardRes = answerFinanceQuestion("Which card should I use for groceries?", state, bounds, refDate);
    assert.ok(cardRes.answer.includes("Amex Blue Cash Everyday"));
    assert.ok(cardRes.answer.includes("3%"));

    const ctx = buildFinanceChatContext("Rouses groceries", state, bounds, refDate);
    assert.equal(ctx.thisMonthSummary.safeToSpend, 2550);
    assert.equal(ctx.relevantTransactions[0].merchant, "Rouses Market");
  });
});

describe("investments-engine (portfolio summary & compounding growth)", () => {
  it("computes allocation, unrealized G/L, concentration alert, dividends, and unitemized fallback", () => {
    const state: FinanceState = {
      taxSettings: {
        id: 1,
        grossAnnual: 100000,
        stateCode: "LA",
        filingStatus: "single",
        preTax401kPct: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthMonthly: 0,
        payFrequency: "biweekly",
        monthlyExtraDebtBudget: 0,
        updatedAt: "",
      },
      paycheck: {
        grossAnnual: 100000,
        preTax401kAnnual: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthAnnual: 0,
        totalPreTaxAnnual: 0,
        federalStandardDeduction: 16100,
        federalTaxableIncome: 83900,
        federalTaxAnnual: 13170,
        federalBrackets: [],
        laStandardDeduction: 12875,
        laTaxableIncome: 87125,
        laTaxAnnual: 2613.75,
        socialSecurityAnnual: 6200,
        medicareAnnual: 1450,
        ficaAnnual: 7650,
        totalTaxAnnual: 23433.75,
        netAnnual: 76566.25,
        netMonthly: 6000,
        netBiweekly: 2944.86,
        netWeekly: 1472.43,
        grossMonthly: 8333.33,
        grossBiweekly: 3846.15,
        grossWeekly: 1923.08,
        effectiveTaxRatePct: 23.43,
        marginalFederalRatePct: 22,
      },
      creditCards: [],
      autoLoan: {
        id: 1,
        lender: "Lender",
        vehicleName: "Car",
        originalAmount: 15000,
        currentBalance: 0,
        apr: 6,
        monthlyPayment: 0,
        dueDay: 10,
        termMonths: 60,
        remainingMonths: 0,
        estimatedVehicleValue: 15000,
      },
      personalDebts: [],
      debtPaymentLogs: [],
      bankAccounts: [
        {
          id: 1,
          name: "Robinhood Individual",
          institution: "Robinhood",
          accountType: "investment",
          last4: "4401",
          balance: 10000,
          apy: 0,
          isLiquid: false,
          connectionStatus: "plaid",
          lastSyncedAt: null,
        },
        {
          id: 2,
          name: "401k Fidelity",
          institution: "Fidelity",
          accountType: "investment",
          last4: "8810",
          balance: 5000,
          apy: 0,
          isLiquid: false,
          connectionStatus: "manual",
          lastSyncedAt: null,
        },
      ],
      transactions: [],
      budgets: [],
      goals: [],
      snapshots: [],
      connections: [
        {
          id: 1,
          provider: "plaid",
          label: "Robinhood",
          lastSyncedAt: null,
          status: "active",
          createdAt: "2026-11-20T00:00:00Z",
          investmentsStatus: "consent_required",
        },
      ],
      categoryRules: [],
      investmentHoldings: [
        {
          id: "h1",
          accountName: "Robinhood Individual",
          institution: "Robinhood",
          ticker: "NVDA",
          name: "NVIDIA Corp",
          securityType: "equity",
          quantity: 50,
          price: 120,
          value: 6000,
          costBasis: 4000,
          source: "plaid",
          updatedAt: "2026-11-20T00:00:00Z",
        },
        {
          id: "h2",
          accountName: "Robinhood Individual",
          institution: "Robinhood",
          ticker: "VOO",
          name: "Vanguard S&P 500 ETF",
          securityType: "etf",
          quantity: 8,
          price: 500,
          value: 4000,
          costBasis: 3500,
          source: "plaid",
          updatedAt: "2026-11-20T00:00:00Z",
        },
      ],
      investmentTransactions: [
        {
          id: "itx1",
          accountName: "Robinhood Individual",
          date: "2026-11-10",
          ticker: "VOO",
          name: "VOO Quarterly Dividend",
          type: "dividend",
          quantity: 0,
          price: 0,
          amount: 25,
        },
      ],
    };

    const summary = computePortfolioSummary(state);
    assert.equal(summary.itemizedValue, 10000);
    assert.equal(summary.unitemizedAccountValue, 5000);
    assert.equal(summary.totalValue, 15000);
    assert.equal(summary.totalGainLoss, 2500);
    assert.equal(summary.totalGainLossPct, 33.33);
    assert.equal(summary.estimatedAnnualDividends, 100);
    assert.equal(summary.needsHoldingsConsent, true);
    assert.ok(summary.alerts.some((a) => a.id === "consent-needed"));
    assert.ok(summary.alerts.some((a) => a.id.startsWith("conc-")));
  });

  it("simulates monthly compounded portfolio growth across multi-year horizons", () => {
    const pts = simulatePortfolioGrowth({
      startingBalance: 10000,
      monthlyContribution: 500,
      annualReturnPct: 8,
      years: 10,
    });
    assert.equal(pts.length, 11);
    assert.equal(pts[0].projectedValue, 10000);
    assert.equal(pts[10].totalContributed, 10000 + 500 * 120);
    assert.ok(pts[10].projectedValue > pts[10].totalContributed);
    assert.equal(
      pts[10].investmentGrowth,
      Math.round((pts[10].projectedValue - pts[10].totalContributed) * 100) / 100
    );
  });
});

describe("sync-utils (automatic sync freshness checks)", () => {
  it("detects stale vs fresh connections and formats relative sync age", () => {
    const nowMs = Date.parse("2026-12-05T20:00:00Z");
    const tenMinsAgo = "2026-12-05T19:50:00Z";
    const fortyFiveMinsAgo = "2026-12-05T19:15:00Z";

    assert.equal(isConnectionStale(null, 30, nowMs), true);
    assert.equal(isConnectionStale(tenMinsAgo, 30, nowMs), false);
    assert.equal(isConnectionStale(fortyFiveMinsAgo, 30, nowMs), true);
    assert.equal(isConnectionStale(tenMinsAgo, 0, nowMs), true);

    assert.equal(
      hasStaleConnections(
        [
          {
            id: 1,
            provider: "plaid",
            label: "Chase",
            lastSyncedAt: tenMinsAgo,
            status: "active",
            createdAt: tenMinsAgo,
          },
        ],
        30,
        nowMs
      ),
      false
    );

    assert.equal(
      hasStaleConnections(
        [
          {
            id: 1,
            provider: "plaid",
            label: "Chase",
            lastSyncedAt: tenMinsAgo,
            status: "active",
            createdAt: tenMinsAgo,
          },
          {
            id: 2,
            provider: "simplefin",
            label: "Ally",
            lastSyncedAt: fortyFiveMinsAgo,
            status: "active",
            createdAt: fortyFiveMinsAgo,
          },
        ],
        30,
        nowMs
      ),
      true
    );

    const latest = getLatestSyncTimestamp([
      {
        id: 1,
        provider: "plaid",
        label: "Chase",
        lastSyncedAt: fortyFiveMinsAgo,
        status: "active",
        createdAt: fortyFiveMinsAgo,
      },
      {
        id: 2,
        provider: "plaid",
        label: "Robinhood",
        lastSyncedAt: tenMinsAgo,
        status: "active",
        createdAt: tenMinsAgo,
      },
    ]);
    assert.equal(latest, tenMinsAgo);
    assert.equal(formatRelativeSyncAge(latest, nowMs), "Synced 10m ago");
    assert.equal(formatRelativeSyncAge(null, nowMs), "Never synced");
  });
});

describe("card-payment-planner (optimal card payment schedule & calendar)", () => {
  it("allocates custom card budget across cards and avoids colliding with budget/auto expense due dates", () => {
    const refDate = new Date(2026, 11, 5); // Dec 2026 (31 days)
    const state: FinanceState = {
      taxSettings: {
        id: 1,
        grossAnnual: 100000,
        stateCode: "LA",
        filingStatus: "single",
        preTax401kPct: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthMonthly: 0,
        payFrequency: "biweekly",
        monthlyExtraDebtBudget: 400,
        updatedAt: "",
      },
      paycheck: {
        grossAnnual: 100000,
        preTax401kAnnual: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthAnnual: 0,
        totalPreTaxAnnual: 0,
        federalStandardDeduction: 16100,
        federalTaxableIncome: 83900,
        federalTaxAnnual: 13170,
        federalBrackets: [],
        laStandardDeduction: 12875,
        laTaxableIncome: 87125,
        laTaxAnnual: 2613.75,
        socialSecurityAnnual: 6200,
        medicareAnnual: 1450,
        ficaAnnual: 7650,
        totalTaxAnnual: 23433.75,
        netAnnual: 76566.25,
        netMonthly: 6000,
        netBiweekly: 2944.86,
        netWeekly: 1472.43,
        grossMonthly: 8333.33,
        grossBiweekly: 3846.15,
        grossWeekly: 1923.08,
        effectiveTaxRatePct: 23.43,
        marginalFederalRatePct: 22,
      },
      creditCards: [
        {
          id: 1,
          name: "Chase Freedom Flex",
          issuer: "Chase",
          last4: "1234",
          balance: 2000,
          creditLimit: 5000,
          apr: 26.99,
          minPayment: 60,
          dueDay: 18,
          statementDay: 22,
          rewards: { groceries: 1, dining: 3, gas: 1, travel: 1, streaming: 1, online: 1, other: 1 },
          color: "#14533c",
          connectionStatus: "plaid",
          lastSyncedAt: null,
          notes: "",
        },
        {
          id: 2,
          name: "Capital One Quicksilver",
          issuer: "Capital One",
          last4: "5678",
          balance: 1000,
          creditLimit: 4000,
          apr: 18.99,
          minPayment: 40,
          dueDay: 24,
          statementDay: 28,
          rewards: { groceries: 1.5, dining: 1.5, gas: 1.5, travel: 1.5, streaming: 1.5, online: 1.5, other: 1.5 },
          color: "#1f5c8a",
          connectionStatus: "plaid",
          lastSyncedAt: null,
          notes: "",
        },
      ],
      autoLoan: {
        id: 1,
        lender: "Credit Union",
        vehicleName: "Civic",
        originalAmount: 18000,
        currentBalance: 8000,
        apr: 5.5,
        monthlyPayment: 350,
        dueDay: 16,
        termMonths: 60,
        remainingMonths: 24,
        estimatedVehicleValue: 16000,
      },
      personalDebts: [],
      debtPaymentLogs: [],
      bankAccounts: [
        {
          id: 1,
          name: "Checking",
          institution: "Chase",
          accountType: "checking",
          last4: "9999",
          balance: 2500,
          apy: 0,
          isLiquid: true,
          connectionStatus: "plaid",
          lastSyncedAt: null,
        },
      ],
      transactions: [],
      budgets: [
        {
          id: 1,
          category: "Rent & Housing",
          monthlyLimit: 1800,
          isEssential: true,
          spendCategory: "other",
          dueDay: 1,
        },
        {
          id: 2,
          category: "Utilities, Phone & Internet",
          monthlyLimit: 200,
          isEssential: true,
          spendCategory: "streaming",
          dueDay: 15,
        },
      ],
      goals: [],
      snapshots: [],
      connections: [],
      categoryRules: [],
    };

    // Total budget = $600 ($100 minimums + $500 extra -> goes to highest APR Chase Freedom Flex)
    const plan = computeOptimalCardPaymentPlan(state, 600, "avalanche", 2026, 11, refDate);
    assert.equal(plan.daysInMonth, 31);
    assert.equal(plan.calendarDays.length, 31);
    assert.equal(plan.budgetsWithDueDateCount, 2);

    const chase = plan.cardPayments.find((p) => p.cardId === 1)!;
    const capOne = plan.cardPayments.find((p) => p.cardId === 2)!;

    assert.equal(chase.recommendedAmount, 560);
    assert.equal(capOne.recommendedAmount, 40);
    // Pay date must be on or before due date, preferably avoiding Day 15 (Utilities) and Day 16 (Auto)
    assert.ok(chase.recommendedPayDay <= 18);
    assert.notEqual(chase.recommendedPayDay, 15);
    assert.notEqual(chase.recommendedPayDay, 16);
    assert.ok(capOne.recommendedPayDay <= 24);

    // Calendar days carry card due dates, budget due dates, and optimal payment dates
    const day1 = plan.calendarDays[0];
    assert.ok(day1.expenses.some((e) => e.name === "Rent & Housing" && e.amount === 1800));
    const day18 = plan.calendarDays[17];
    assert.ok(day18.cardDues.some((d) => d.cardId === 1));
    const chasePayCell = plan.calendarDays[chase.recommendedPayDay - 1];
    assert.ok(chasePayCell.recommendedPays.some((p) => p.cardId === 1 && p.recommendedAmount === 560));
  });
});

describe("local date formatting", () => {
  it("formats local calendar date without shifting to UTC tomorrow at evening hours", () => {
    const eveningLocal = new Date(2026, 11, 5, 22, 30, 0);
    assert.equal(localIsoDate(eveningLocal), "2026-12-05");
  });

  it("does not double-count credit card payoff payments in Money Out", () => {
    const refDate = new Date(2026, 11, 5);
    const bounds = resolveTimeRangeBounds(
      { preset: "this_month", customStart: "", customEnd: "" },
      refDate
    );
    const state: FinanceState = {
      taxSettings: {
        id: 1,
        grossAnnual: 100000,
        stateCode: "LA",
        filingStatus: "single",
        preTax401kPct: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthMonthly: 0,
        payFrequency: "biweekly",
        monthlyExtraDebtBudget: 0,
        updatedAt: "",
      },
      paycheck: {
        grossAnnual: 100000,
        preTax401kAnnual: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthAnnual: 0,
        totalPreTaxAnnual: 0,
        federalStandardDeduction: 16100,
        federalTaxableIncome: 83900,
        federalTaxAnnual: 13170,
        federalBrackets: [],
        laStandardDeduction: 12875,
        laTaxableIncome: 87125,
        laTaxAnnual: 2613.75,
        socialSecurityAnnual: 6200,
        medicareAnnual: 1450,
        ficaAnnual: 7650,
        totalTaxAnnual: 23433.75,
        netAnnual: 76566.25,
        netMonthly: 6000,
        netBiweekly: 2944.86,
        netWeekly: 1472.43,
        grossMonthly: 8333.33,
        grossBiweekly: 3846.15,
        grossWeekly: 1923.08,
        effectiveTaxRatePct: 23.43,
        marginalFederalRatePct: 22,
      },
      creditCards: [
        {
          id: 1,
          name: "Chase Freedom Flex",
          issuer: "Chase",
          last4: "1234",
          balance: 500,
          creditLimit: 5000,
          apr: 24,
          minPayment: 100,
          dueDay: 15,
          statementDay: 20,
          rewards: { groceries: 1, dining: 3, gas: 1, travel: 1, streaming: 1, online: 1, other: 1 },
          color: "#14533c",
          connectionStatus: "plaid",
          lastSyncedAt: null,
          notes: "",
        },
      ],
      autoLoan: {
        id: 1,
        lender: "Lender",
        vehicleName: "Car",
        originalAmount: 10000,
        currentBalance: 0,
        apr: 5,
        monthlyPayment: 0,
        dueDay: 10,
        termMonths: 60,
        remainingMonths: 0,
        estimatedVehicleValue: 10000,
      },
      personalDebts: [],
      debtPaymentLogs: [],
      bankAccounts: [
        {
          id: 1,
          name: "Checking",
          institution: "Chase",
          accountType: "checking",
          last4: "9999",
          balance: 2000,
          apy: 0,
          isLiquid: true,
          connectionStatus: "plaid",
          lastSyncedAt: null,
        },
      ],
      transactions: [
        {
          id: 1,
          accountId: 1,
          cardId: null,
          accountName: "Checking",
          date: "2026-12-01",
          merchant: "Employer Direct Deposit",
          category: "Income",
          amount: 2000,
          type: "income",
          notes: "",
        },
        {
          id: 2,
          accountId: null,
          cardId: 1,
          accountName: "Chase Freedom Flex",
          date: "2026-12-02",
          merchant: "Groceries",
          category: "Groceries & Household",
          amount: 200,
          type: "expense",
          notes: "",
        },
        {
          id: 3,
          accountId: null,
          cardId: 1,
          accountName: "Chase Freedom Flex",
          date: "2026-12-04",
          merchant: "Payment Thank You - Web",
          category: "Debt Payment",
          amount: 220,
          type: "payment",
          notes: "",
        },
        {
          id: 4,
          accountId: 1,
          cardId: null,
          accountName: "Checking",
          date: "2026-12-04",
          merchant: "CHASE CREDIT CRD AUTOPAY",
          category: "Debt Payment",
          amount: 220,
          type: "payment",
          notes: "",
        },
      ],
      budgets: [],
      goals: [],
      snapshots: [],
      connections: [],
      categoryRules: [],
    };

    const summary = computeThisMonthSummary(state, bounds, refDate);
    assert.equal(summary.expenseOut, 200);
    assert.equal(summary.moneyOut, 200);
    assert.equal(summary.cardPaymentsPaid, 220);
    assert.equal(summary.remainingDebtMinimums, 0);
    assert.equal(summary.safeToSpend, 1800);
  });
});

describe("subscriptions-engine (brand detection, logos & spend summary)", () => {
  it("resolves canonical brand names & logo domains and aggregates verified vs recent subscriptions", () => {
    const nf = resolveSubscriptionBrand("NETFLIX.COM *1234", "Streaming & Subscriptions");
    assert.equal(nf.brandName, "Netflix");
    assert.equal(nf.domain, "netflix.com");
    assert.equal(nf.group, "Streaming & Media");

    const oai = resolveSubscriptionBrand("OPENAI *CHATGPT SUBSCR", "Shopping & Personal");
    assert.equal(oai.brandName, "ChatGPT / OpenAI");
    assert.equal(oai.domain, "openai.com");
    assert.equal(oai.group, "Software & Cloud");

    const refDate = new Date(2026, 11, 5);
    const state: FinanceState = {
      taxSettings: {
        id: 1,
        grossAnnual: 100000,
        stateCode: "LA",
        filingStatus: "single",
        preTax401kPct: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthMonthly: 0,
        payFrequency: "biweekly",
        monthlyExtraDebtBudget: 0,
        updatedAt: "",
      },
      paycheck: {
        grossAnnual: 100000,
        preTax401kAnnual: 0,
        preTaxHsaAnnual: 0,
        preTaxHealthAnnual: 0,
        totalPreTaxAnnual: 0,
        federalStandardDeduction: 16100,
        federalTaxableIncome: 83900,
        federalTaxAnnual: 13170,
        federalBrackets: [],
        laStandardDeduction: 12875,
        laTaxableIncome: 87125,
        laTaxAnnual: 2613.75,
        socialSecurityAnnual: 6200,
        medicareAnnual: 1450,
        ficaAnnual: 7650,
        totalTaxAnnual: 23433.75,
        netAnnual: 76566.25,
        netMonthly: 5000,
        netBiweekly: 2307.69,
        netWeekly: 1153.85,
        grossMonthly: 8333.33,
        grossBiweekly: 3846.15,
        grossWeekly: 1923.08,
        effectiveTaxRatePct: 23.43,
        marginalFederalRatePct: 22,
      },
      creditCards: [],
      autoLoan: {
        id: 1,
        lender: "Lender",
        vehicleName: "Car",
        originalAmount: 10000,
        currentBalance: 0,
        apr: 5,
        monthlyPayment: 0,
        dueDay: 10,
        termMonths: 60,
        remainingMonths: 0,
        estimatedVehicleValue: 10000,
      },
      personalDebts: [],
      debtPaymentLogs: [],
      bankAccounts: [],
      transactions: [
        {
          id: 1,
          accountId: null,
          cardId: 1,
          accountName: "Chase Freedom Flex",
          date: "2026-10-10",
          merchant: "NETFLIX.COM",
          category: "Streaming & Subscriptions",
          amount: 15.49,
          type: "expense",
          notes: "",
        },
        {
          id: 2,
          accountId: null,
          cardId: 1,
          accountName: "Chase Freedom Flex",
          date: "2026-11-10",
          merchant: "NETFLIX.COM",
          category: "Streaming & Subscriptions",
          amount: 17.99,
          type: "expense",
          notes: "",
        },
        {
          id: 3,
          accountId: null,
          cardId: 1,
          accountName: "Chase Freedom Flex",
          date: "2026-12-01",
          merchant: "OPENAI *CHATGPT SUBSCR",
          category: "Shopping & Personal",
          amount: 20,
          type: "expense",
          notes: "",
        },
        {
          id: 4,
          accountId: null,
          cardId: 1,
          accountName: "Chase Freedom Flex",
          date: "2026-12-02",
          merchant: "Rouses Market",
          category: "Groceries & Household",
          amount: 85,
          type: "expense",
          notes: "",
        },
      ],
      budgets: [],
      goals: [],
      snapshots: [],
      connections: [],
      categoryRules: [],
    };

    const sub = computeSubscriptionsSummary(state, refDate);
    assert.equal(sub.activeCount, 2);
    assert.equal(sub.verifiedCount, 1);
    assert.equal(sub.likelyCount, 1);
    assert.equal(sub.totalMonthly, 37.99);
    assert.equal(sub.dueNext14DaysCount, 1); // Netflix due Dec 10 (5d away)
    assert.equal(sub.items[0].displayName, "ChatGPT / OpenAI");
    assert.equal(sub.items[1].priceIncrease, true);
    assert.equal(sub.byGroup.length, 2);

    // Manual addition + hiding an auto-detected subscription
    const editedState: FinanceState = {
      ...state,
      hiddenSubscriptionKeys: ["netflix com"],
      manualSubscriptions: [
        {
          id: "m-1",
          name: "1Password",
          amount: 120,
          cadence: "annual",
          group: "Software & Cloud",
          accountName: "Chase Freedom Flex",
          nextDate: "2026-12-12",
          domain: "1password.com",
        },
      ],
    };
    const subEdited = computeSubscriptionsSummary(editedState, refDate);
    assert.equal(subEdited.activeCount, 2); // ChatGPT + manual 1Password; Netflix hidden
    assert.equal(subEdited.totalMonthly, 30); // $20 ChatGPT + $10/mo ($120/yr) 1Password
    assert.equal(subEdited.items[1].source, "manual");
    assert.equal(subEdited.items[1].domain, "1password.com");

    // Alert dismissal suppresses recurring price-increase / duplicate alerts
    const subWithAlertDismissed = computeSubscriptionsSummary(
      { ...state, dismissedAlertIds: ["inc-netflix com"] },
      refDate
    );
    assert.equal(subWithAlertDismissed.flags.length, 0);
  });
});

describe("unified categories & Credit Card Payment vs IOU Payment semantics", () => {
  it("unifies canonical categories without Fees & Interest or duplicate sets", () => {
    assert.ok(STANDARD_CATEGORIES.includes("Credit Card Payment"));
    assert.ok(STANDARD_CATEGORIES.includes("IOU Payment"));
    assert.ok(!STANDARD_CATEGORIES.includes("Fees & Interest"));
    assert.ok(!STANDARD_CATEGORIES.includes("Debt Payment"));
    assert.ok(!BUDGET_CATEGORIES.includes("Income"));

    assert.equal(categoryToRewardBucket("Groceries & Household"), "groceries");
    assert.equal(categoryToRewardBucket("Dining & Coffee"), "dining");
    assert.equal(categoryToRewardBucket("Shopping & Personal"), "online");
    assert.equal(categoryToRewardBucket("Credit Card Payment"), null);
    assert.equal(categoryToRewardBucket("IOU Payment"), null);
    assert.equal(categoryToRewardBucket("Rent & Housing"), null);

    assert.equal(isPaymentCategory("Credit Card Payment"), true);
    assert.equal(isPaymentCategory("IOU Payment"), true);
    assert.equal(isPaymentCategory("Dining & Coffee"), false);

    assert.equal(
      normalizeLegacyCategory("Debt Payment", { merchant: "IOU payback to Alex" }),
      "IOU Payment"
    );
    assert.equal(
      normalizeLegacyCategory("Debt Payment", { merchant: "Chase Card Autopay" }),
      "Credit Card Payment"
    );
    assert.equal(inferCategoryFromMerchant("CHASE CREDIT CRD AUTOPAY"), "Credit Card Payment");
  });

  it("distinguishes Credit Card Payment vs IOU Payment in dashboard, recurring, fees, and QA", () => {
    const refDate = new Date(2026, 11, 10); // Dec 10, 2026
    const bounds = resolveTimeRangeBounds({ preset: "this_month", customStart: "", customEnd: "" }, refDate);

    const state: FinanceState = {
      taxSettings: {
        id: 1,
        grossAnnual: 70000,
        stateCode: "LA",
        filingStatus: "single",
        preTax401kPct: 5,
        preTaxHsaAnnual: 0,
        preTaxHealthMonthly: 100,
        payFrequency: "biweekly",
        monthlyExtraDebtBudget: 100,
        updatedAt: "",
      },
      paycheck: {
        grossAnnual: 70000,
        preTax401kAnnual: 3500,
        preTaxHsaAnnual: 0,
        preTaxHealthAnnual: 1200,
        totalPreTaxAnnual: 4700,
        federalStandardDeduction: 16100,
        federalTaxableIncome: 49200,
        federalTaxAnnual: 6500,
        federalBrackets: [],
        laStandardDeduction: 12875,
        laTaxableIncome: 52425,
        laTaxAnnual: 1500,
        socialSecurityAnnual: 4340,
        medicareAnnual: 1015,
        ficaAnnual: 5355,
        totalTaxAnnual: 13355,
        netAnnual: 51945,
        netMonthly: 4328.75,
        netBiweekly: 1997.88,
        netWeekly: 998.94,
        grossMonthly: 5833.33,
        grossBiweekly: 2692.31,
        grossWeekly: 1346.15,
        effectiveTaxRatePct: 19.08,
        marginalFederalRatePct: 22,
      },
      bankAccounts: [
        {
          id: 1,
          name: "Primary Checking",
          institution: "Chase",
          accountType: "checking",
          last4: "1111",
          balance: 3000,
          apy: 0,
          isLiquid: true,
          connectionStatus: "plaid",
          lastSyncedAt: null,
        },
      ],
      creditCards: [
        {
          id: 1,
          name: "Sapphire",
          issuer: "Chase",
          last4: "4242",
          balance: 400,
          creditLimit: 5000,
          apr: 21,
          minPayment: 100,
          dueDay: 20,
          statementDay: 25,
          rewards: { groceries: 1, dining: 3, gas: 1, travel: 3, streaming: 1, online: 1, other: 1 },
          color: "#14533c",
          connectionStatus: "plaid",
          lastSyncedAt: null,
          notes: "",
        },
      ],
      autoLoan: {
        id: 1,
        lender: "Ally",
        vehicleName: "Car",
        originalAmount: 10000,
        currentBalance: 0,
        apr: 0,
        monthlyPayment: 0,
        dueDay: 1,
        termMonths: 60,
        remainingMonths: 0,
        estimatedVehicleValue: 10000,
      },
      personalDebts: [],
      debtPaymentLogs: [],
      investmentHoldings: [],
      investmentTransactions: [],
      transactions: [
        {
          id: 1,
          accountId: 1,
          cardId: null,
          accountName: "Primary Checking",
          date: "2026-12-01",
          merchant: "Employer Direct Deposit",
          category: "Income",
          amount: 2000,
          type: "income",
          notes: "",
        },
        {
          id: 2,
          accountId: null,
          cardId: 1,
          accountName: "Sapphire",
          date: "2026-12-02",
          merchant: "Rouses Market",
          category: "Groceries & Household",
          amount: 150,
          type: "expense",
          notes: "",
        },
        {
          id: 3,
          accountId: 1,
          cardId: null,
          accountName: "Primary Checking",
          date: "2026-12-05",
          merchant: "Sapphire Autopay",
          category: "Credit Card Payment",
          amount: 150,
          type: "payment",
          notes: "",
        },
        {
          id: 4,
          accountId: 1,
          cardId: null,
          accountName: "Primary Checking",
          date: "2026-12-06",
          merchant: "Zelle to Jordan",
          category: "IOU Payment",
          amount: 80,
          type: "payment",
          notes: "",
        },
        {
          id: 5,
          accountId: 1,
          cardId: null,
          accountName: "Primary Checking",
          date: "2026-11-06",
          merchant: "Zelle to Jordan",
          category: "IOU Payment",
          amount: 80,
          type: "payment",
          notes: "",
        },
      ],
      budgets: [],
      goals: [],
      snapshots: [],
      connections: [],
      categoryRules: [],
    };

    const summary = computeThisMonthSummary(state, bounds, refDate);
    assert.equal(summary.expenseOut, 150);
    assert.equal(summary.cardPaymentsPaid, 150);
    assert.equal(summary.iouPaymentsPaid, 80);
    assert.equal(summary.nonCardDebtPaymentsPaid, 80);
    // Money Out includes Rouses ($150) + IOU cash outflow ($80), excluding Credit Card Payment ($150)
    assert.equal(summary.moneyOut, 230);
    assert.equal(summary.remainingDebtMinimums, 0);

    // Neither payment category leaks into recurring subscriptions or bank fee alerts
    const recurring = detectRecurringCharges(state.transactions, refDate);
    assert.equal(recurring.items.length, 0);
    const fees = detectFeeCharges(state.transactions, bounds);
    assert.equal(fees.length, 0);

    // Penny QA answers Credit Card Payment & IOU Payment questions cleanly
    const ccQa = answerFinanceQuestion("How much did I spend on credit card payment this month?", state, bounds, refDate);
    assert.ok(ccQa.answer.includes("$150.00"));
    const iouQa = answerFinanceQuestion("How much was my iou payment this month?", state, bounds, refDate);
    assert.ok(iouQa.answer.includes("$80.00"));

    // Payment budgets track Credit Card Payment & IOU Payment progress accurately without double-counting Safe to Spend
    assert.ok(BUDGET_CATEGORIES.includes("Credit Card Payment"));
    assert.ok(BUDGET_CATEGORIES.includes("IOU Payment"));
    const budgetProg = computeBudgetProgress(
      [
        {
          id: 1,
          category: "Credit Card Payment",
          monthlyLimit: 300,
          isEssential: true,
          spendCategory: "other",
          rollover: false,
        },
        {
          id: 2,
          category: "IOU Payment",
          monthlyLimit: 100,
          isEssential: true,
          spendCategory: "other",
          rollover: false,
        },
      ],
      state.transactions,
      refDate
    );
    assert.equal(budgetProg.items[0].spentThisMonth, 150);
    assert.equal(budgetProg.items[1].spentThisMonth, 80);

    const summaryWithPaymentBudgets = computeThisMonthSummary(
      {
        ...state,
        budgets: [
          {
            id: 1,
            category: "Credit Card Payment",
            monthlyLimit: 300,
            isEssential: true,
            spendCategory: "other",
            rollover: false,
          },
        ],
      },
      bounds,
      refDate
    );
    assert.equal(summaryWithPaymentBudgets.remainingBudgets, 0);

    // Transactions Category Comparison includes Credit Card Payment & IOU Payment when includePayments: true
    const compsWithPayments = computeCategoryComparisons(state.transactions, refDate, {
      includePayments: true,
    });
    const ccComp = compsWithPayments.find((c) => c.category === "Credit Card Payment");
    const iouComp = compsWithPayments.find((c) => c.category === "IOU Payment");
    assert.ok(ccComp && ccComp.currentMonth === 150 && ccComp.isPayment === true);
    assert.ok(iouComp && iouComp.currentMonth === 80 && iouComp.lastMonth === 80 && iouComp.isPayment === true);

    // Budget-only strict categories across Comparison, Breakdown, Card Optimizer & sync matcher
    const userBudgets = [
      {
        id: 1,
        category: "Food & Groceries",
        monthlyLimit: 400,
        isEssential: true,
        spendCategory: "groceries" as const,
        rollover: false,
      },
      {
        id: 2,
        category: "IOU Payment",
        monthlyLimit: 100,
        isEssential: true,
        spendCategory: "other" as const,
        rollover: false,
      },
    ];
    const strictComps = computeCategoryComparisons(state.transactions, refDate, {
      includePayments: true,
      allowedCategories: userBudgets.map((b) => b.category),
    });
    assert.deepEqual(
      strictComps.map((c) => c.category).sort(),
      ["Food & Groceries", "IOU Payment"]
    );
    assert.equal(
      matchToUserBudgetCategory("Groceries & Household", userBudgets.map((b) => b.category), "Rouses"),
      "Food & Groceries"
    );
    const budgetCardOpt = computeBudgetCategoryCardOptimizer(
      state.creditCards,
      userBudgets,
      state.transactions
    );
    assert.deepEqual(
      budgetCardOpt.items.map((i) => i.budgetCategory),
      ["Food & Groceries", "IOU Payment"]
    );
    assert.equal(budgetCardOpt.items[0].isRewardable, true);
    assert.equal(budgetCardOpt.items[1].isRewardable, false);

    // Sync guard skips credit-card-side payment transactions while preserving bank-side payments & card refunds
    assert.equal(
      shouldSkipSyncedCardPayment({
        isCardAccount: true,
        isInflow: true,
        merchant: "Payment Thank You - Web",
        category: "Credit Card Payment",
        pfcPrimary: "LOAN_PAYMENTS",
      }),
      true
    );
    assert.equal(
      shouldSkipSyncedCardPayment({
        isCardAccount: false,
        isInflow: false,
        merchant: "CHASE CREDIT CRD AUTOPAY",
        category: "Credit Card Payment",
        pfcPrimary: "LOAN_PAYMENTS",
      }),
      false
    );
    assert.equal(
      shouldSkipSyncedCardPayment({
        isCardAccount: true,
        isInflow: true,
        merchant: "AMAZON MKTPLACE RETURN",
        category: "Shopping & Personal",
        pfcPrimary: "GENERAL_MERCHANDISE",
      }),
      false
    );
    assert.equal(isCreditCardPaymentSignal("CAPITAL ONE MOBILE PYMT"), true);
    assert.equal(isCreditCardPaymentSignal("ROUSES MARKET RETURN", "Groceries & Household"), false);

    // Recorded Debt Payments section pulls bank credit card & IOU payments and excludes card duplicates
    const debtLogRows = computeRecordedDebtPayments(state);
    assert.equal(debtLogRows.length, 3); // Sapphire Autopay ($150) + Dec & Nov Zelle to Jordan ($80 each)
    assert.ok(debtLogRows.some((r) => r.title === "Sapphire Autopay" && r.amount === 150));
    assert.ok(debtLogRows.some((r) => r.title === "Zelle to Jordan" && r.categoryLabel === "IOU Payment"));

    // Regression: unrecognized merchants / non-card payments must NEVER fall back to Credit Card Payment
    assert.equal(
      matchToUserBudgetCategory("Uncategorized", ["Food & Groceries", "Credit Card Payment"], "Local Hardware Store"),
      "Uncategorized"
    );
    assert.equal(isBankCreditCardPaymentSignal("RENT PAYMENT"), false);
    assert.equal(isBankCreditCardPaymentSignal("VENMO PAYMENT"), false);
    assert.equal(isBankCreditCardPaymentSignal("CHASE CREDIT CRD AUTOPAY"), true);
    assert.equal(isBankCreditCardPaymentSignal("ONLINE TRANSFER", "", "TRANSFER_OUT"), false);
  });
});

describe("transaction polling deduplication", () => {
  it("folds Plaid added, modified, removed, and pending_transaction_id without leaving pending duplicates", () => {
    const folded = foldPlaidSyncPages([
      {
        added: [
          {
            transaction_id: "tx_pending_1",
            account_id: "acct_1",
            date: "2026-12-05",
            name: "STARBUCKS #123",
            amount: 5.75,
            pending: true,
          },
          {
            transaction_id: "tx_regular_1",
            account_id: "acct_1",
            date: "2026-12-05",
            name: "ROUSES MARKET",
            amount: 42.1,
            pending: false,
          },
        ],
        removed: [{ transaction_id: "tx_old_pending_0" }],
      },
      {
        added: [
          {
            transaction_id: "tx_posted_1",
            account_id: "acct_1",
            date: "2026-12-06",
            name: "Starbucks",
            merchant_name: "Starbucks",
            amount: 5.75,
            pending: false,
            pending_transaction_id: "tx_pending_1",
          },
        ],
        modified: [
          {
            transaction_id: "tx_regular_1",
            account_id: "acct_1",
            date: "2026-12-05",
            name: "ROUSES MARKET #12",
            merchant_name: "Rouses Market",
            amount: 42.1,
            pending: false,
          },
        ],
        removed: [{ transaction_id: "tx_pending_1" }],
      },
    ]);

    assert.deepEqual(
      folded.added.map((t) => t.transaction_id),
      ["tx_posted_1"]
    );
    assert.deepEqual(
      folded.modified.map((t) => t.transaction_id),
      ["tx_regular_1"]
    );
    assert.deepEqual(
      folded.removedTransactionIds.sort(),
      ["tx_old_pending_0", "tx_pending_1"]
    );
  });

  it("deduplicates batch items by externalId and matches superseded pending rows 1-to-1", () => {
    const deduped = deduplicateByExternalId([
      { externalId: "plaid-tx:1", amount: 10 },
      { externalId: "plaid-tx:1", amount: 12 },
      { externalId: "plaid-tx:2", amount: 20 },
    ]);
    assert.deepEqual(deduped, [
      { externalId: "plaid-tx:1", amount: 12 },
      { externalId: "plaid-tx:2", amount: 20 },
    ]);

    // Two identical same-day pending coffees, only one posted so far -> removes only 1 pending row
    const superseded = findSupersededPendingIds(
      [
        {
          accountKey: "card:1",
          type: "expense",
          amount: 5.75,
          date: "2026-12-06",
          merchantNorm: "starbucks",
        },
      ],
      [
        {
          id: 101,
          accountKey: "card:1",
          type: "expense",
          amount: 5.75,
          date: "2026-12-05",
          merchantNorm: "starbucks",
        },
        {
          id: 102,
          accountKey: "card:1",
          type: "expense",
          amount: 5.75,
          date: "2026-12-05",
          merchantNorm: "starbucks",
        },
      ]
    );
    assert.deepEqual(superseded, [101]);
  });
});
