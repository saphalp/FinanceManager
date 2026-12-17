import type {
  AutoLoan,
  BudgetItem,
  CreditCard,
  FinanceState,
  PersonalDebt,
  SpendCategory,
  Transaction,
} from "./types.ts";
import {
  SPEND_CATEGORY_LABELS,
  categoryToRewardBucket,
  isBankCreditCardPaymentSignal,
  isPaymentCategory,
} from "./categories.ts";
import { getEffectiveSplits } from "./spending-engine.ts";

export type DebtStrategy = "avalanche" | "snowball" | "personal_first" | "utilization";

export interface DebtItemSim {
  key: string;
  id: number;
  type: "card" | "auto" | "personal";
  name: string;
  balance: number;
  apr: number;
  minPayment: number;
  creditLimit?: number;
}

export interface MonthlyDebtAllocation {
  key: string;
  id: number;
  type: "card" | "auto" | "personal";
  name: string;
  currentBalance: number;
  apr: number;
  minPayment: number;
  recommendedPayment: number;
  extraApplied: number;
  utilizationPct: number | null;
  reason: string;
}

export interface PayoffTrajectoryPoint {
  month: number;
  label: string;
  totalDebt: number;
  cardsDebt: number;
  autoDebt: number;
  personalDebt: number;
  baselineMinOnlyDebt: number;
}

export interface DebtSimulationResult {
  strategy: DebtStrategy;
  monthlyExtraBudget: number;
  totalMonthlyDebtPayment: number;
  monthsToDebtFree: number;
  monthsCardsFree: number;
  monthsPersonalFree: number;
  debtFreeDateLabel: string;
  totalInterestPaid: number;
  baselineInterestPaid: number;
  interestSaved: number;
  monthsSaved: number;
  thisMonthAllocations: MonthlyDebtAllocation[];
  trajectory: PayoffTrajectoryPoint[];
}

export interface CardRecommendation {
  category: SpendCategory;
  label: string;
  monthlySpend: number;
  bestCard: CreditCard | null;
  rewardRatePct: number;
  monthlyCashback: number;
  annualCashback: number;
  runnerUpCard: CreditCard | null;
  runnerUpRatePct: number;
}

export interface FinancialSummary {
  totalAssets: number;
  liquidCash: number;
  investmentAssets: number;
  vehicleValue: number;
  totalCardsDebt: number;
  totalCardsLimit: number;
  overallUtilizationPct: number;
  autoLoanDebt: number;
  personalDebtTotal: number;
  personalReceivableTotal: number;
  totalDebt: number;
  netWorth: number;
  monthlySpendingBudget: number;
  essentialMonthlySpending: number;
  totalMonthlyMinDebtPayments: number;
  essentialMonthlyBurn: number;
  runwayMonths: number;
  monthlyFreeCashFlow: number;
  debtToGrossIncomePct: number;
  avgCardAprPct: number;
  monthlyCardInterestEst: number;
  monthlyAutoInterestEst: number;
  monthlyTotalInterestEst: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function monthLabel(offsetMonths: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() + offsetMonths);
  return d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
}

export function computeFinancialSummary(state: FinanceState): FinancialSummary {
  const liquidCash = round2(
    state.bankAccounts
      .filter((a) => a.isLiquid)
      .reduce((acc, a) => acc + a.balance, 0)
  );
  const investmentAssets = round2(
    state.bankAccounts
      .filter((a) => !a.isLiquid)
      .reduce((acc, a) => acc + a.balance, 0)
  );
  const vehicleValue = round2(Math.max(0, state.autoLoan.estimatedVehicleValue));
  const totalAssets = round2(liquidCash + investmentAssets + vehicleValue);

  const totalCardsDebt = round2(state.creditCards.reduce((s, c) => s + c.balance, 0));
  const totalCardsLimit = round2(state.creditCards.reduce((s, c) => s + c.creditLimit, 0));
  const overallUtilizationPct =
    totalCardsLimit > 0 ? round2((totalCardsDebt / totalCardsLimit) * 100) : 0;

  const autoLoanDebt = round2(Math.max(0, state.autoLoan.currentBalance));
  const personalDebtTotal = round2(
    state.personalDebts
      .filter((p) => (p.direction ?? "owed_by_me") === "owed_by_me")
      .reduce((s, p) => s + Math.max(0, p.balance), 0)
  );
  const personalReceivableTotal = round2(
    state.personalDebts
      .filter((p) => p.direction === "owed_to_me")
      .reduce((s, p) => s + Math.max(0, p.balance), 0)
  );
  const totalDebt = round2(totalCardsDebt + autoLoanDebt + personalDebtTotal);
  const netWorth = round2(totalAssets - totalDebt);

  const monthlySpendingBudget = round2(
    state.budgets.reduce((s, b) => s + b.monthlyLimit, 0)
  );
  const essentialMonthlySpending = round2(
    state.budgets
      .filter((b) => b.isEssential)
      .reduce((s, b) => s + b.monthlyLimit, 0)
  );

  const totalCardMins = state.creditCards.reduce(
    (s, c) => s + (c.balance > 0 ? Math.min(c.balance, c.minPayment) : 0),
    0
  );
  const autoMin = autoLoanDebt > 0 ? Math.min(autoLoanDebt, state.autoLoan.monthlyPayment) : 0;
  const totalMonthlyMinDebtPayments = round2(totalCardMins + autoMin);

  const essentialMonthlyBurn = round2(essentialMonthlySpending + totalMonthlyMinDebtPayments);
  const runwayMonths =
    essentialMonthlyBurn > 0 ? round2(liquidCash / essentialMonthlyBurn) : 0;

  const monthlyFreeCashFlow = round2(
    state.paycheck.netMonthly - monthlySpendingBudget - totalMonthlyMinDebtPayments
  );

  const debtToGrossIncomePct =
    state.taxSettings.grossAnnual > 0
      ? round2((totalDebt / state.taxSettings.grossAnnual) * 100)
      : 0;

  const avgCardAprPct =
    totalCardsDebt > 0
      ? round2(
          state.creditCards.reduce((s, c) => s + c.balance * c.apr, 0) / totalCardsDebt
        )
      : 0;

  const monthlyCardInterestEst = round2(
    state.creditCards.reduce((s, c) => s + (c.balance * (c.apr / 100)) / 12, 0)
  );
  const monthlyAutoInterestEst = round2(
    (autoLoanDebt * (state.autoLoan.apr / 100)) / 12
  );
  const monthlyTotalInterestEst = round2(monthlyCardInterestEst + monthlyAutoInterestEst);

  return {
    totalAssets,
    liquidCash,
    investmentAssets,
    vehicleValue,
    totalCardsDebt,
    totalCardsLimit,
    overallUtilizationPct,
    autoLoanDebt,
    personalDebtTotal,
    personalReceivableTotal,
    totalDebt,
    netWorth,
    monthlySpendingBudget,
    essentialMonthlySpending,
    totalMonthlyMinDebtPayments,
    essentialMonthlyBurn,
    runwayMonths,
    monthlyFreeCashFlow,
    debtToGrossIncomePct,
    avgCardAprPct,
    monthlyCardInterestEst,
    monthlyAutoInterestEst,
    monthlyTotalInterestEst,
  };
}

function buildDebtItems(
  cards: CreditCard[],
  autoLoan: AutoLoan,
  personalDebts: PersonalDebt[],
  includeNonCards: boolean
): DebtItemSim[] {
  const items: DebtItemSim[] = cards
    .filter((c) => c.balance > 0.01)
    .map((c) => ({
      key: `card-${c.id}`,
      id: c.id,
      type: "card" as const,
      name: c.name,
      balance: c.balance,
      apr: c.apr,
      minPayment: Math.max(25, c.minPayment),
      creditLimit: c.creditLimit,
    }));

  if (includeNonCards) {
    if (autoLoan.currentBalance > 0.01) {
      items.push({
        key: `auto-${autoLoan.id}`,
        id: autoLoan.id,
        type: "auto",
        name: `${autoLoan.vehicleName} (${autoLoan.lender})`,
        balance: autoLoan.currentBalance,
        apr: autoLoan.apr,
        minPayment: autoLoan.monthlyPayment,
      });
    }
    for (const p of personalDebts) {
      if (p.balance > 0.01 && (p.direction ?? "owed_by_me") === "owed_by_me") {
        items.push({
          key: `personal-${p.id}`,
          id: p.id,
          type: "personal",
          name: p.personName,
          balance: p.balance,
          apr: 0,
          minPayment: 0,
        });
      }
    }
  }

  return items;
}

function sortPriority(items: DebtItemSim[], strategy: DebtStrategy): DebtItemSim[] {
  return [...items].sort((a, b) => {
    if (strategy === "avalanche") {
      if (b.apr !== a.apr) return b.apr - a.apr;
      return a.balance - b.balance;
    }
    if (strategy === "snowball") {
      return a.balance - b.balance;
    }
    if (strategy === "personal_first") {
      const rank = (t: DebtItemSim["type"]) => (t === "personal" ? 0 : t === "card" ? 1 : 2);
      if (rank(a.type) !== rank(b.type)) return rank(a.type) - rank(b.type);
      if (a.type === "personal" && b.type === "personal") return a.balance - b.balance;
      return b.apr - a.apr;
    }
    // utilization: prioritize cards over 30% utilization first, then highest APR
    const utilA = a.type === "card" && a.creditLimit ? a.balance / a.creditLimit : 0;
    const utilB = b.type === "card" && b.creditLimit ? b.balance / b.creditLimit : 0;
    const over30A = utilA > 0.3 ? 1 : 0;
    const over30B = utilB > 0.3 ? 1 : 0;
    if (over30A !== over30B) return over30B - over30A;
    if (over30A === 1 && utilA !== utilB) return utilB - utilA;
    if (b.apr !== a.apr) return b.apr - a.apr;
    return a.balance - b.balance;
  });
}

function runMonthSimulation(
  initialItems: DebtItemSim[],
  strategy: DebtStrategy,
  extraBudget: number,
  maxMonths = 180
) {
  const balances = new Map<string, number>();
  for (const item of initialItems) balances.set(item.key, item.balance);

  let totalInterest = 0;
  let monthsCardsFree = -1;
  let monthsPersonalFree = -1;
  let monthsToDebtFree = maxMonths;

  const monthlySnapshots: Array<{
    month: number;
    total: number;
    cards: number;
    auto: number;
    personal: number;
  }> = [];

  const recordTotals = (m: number) => {
    let cards = 0;
    let auto = 0;
    let personal = 0;
    for (const item of initialItems) {
      const bal = balances.get(item.key) ?? 0;
      if (item.type === "card") cards += bal;
      else if (item.type === "auto") auto += bal;
      else personal += bal;
    }
    const total = cards + auto + personal;
    if (cards <= 0.01 && monthsCardsFree === -1) monthsCardsFree = m;
    if (personal <= 0.01 && monthsPersonalFree === -1) monthsPersonalFree = m;
    monthlySnapshots.push({
      month: m,
      total: round2(total),
      cards: round2(cards),
      auto: round2(auto),
      personal: round2(personal),
    });
    return total;
  };

  recordTotals(0);

  let firstMonthPayments = new Map<string, { total: number; min: number; extra: number }>();

  for (let m = 1; m <= maxMonths; m++) {
    // 1. Accrue monthly interest
    for (const item of initialItems) {
      const bal = balances.get(item.key) ?? 0;
      if (bal > 0 && item.apr > 0) {
        const interest = (bal * (item.apr / 100)) / 12;
        totalInterest += interest;
        balances.set(item.key, bal + interest);
      }
    }

    // 2. Pay minimum payments + free up rolled-over minimums from paid-off items
    const activeTotalMin = initialItems.reduce((s, it) => {
      const bal = balances.get(it.key) ?? 0;
      return bal > 0 ? s + it.minPayment : s;
    }, 0);

    const baselineMinSum = initialItems.reduce((s, it) => s + it.minPayment, 0);
    // Snowball rollover: freed minimums from paid-off debts stay in the debt payoff pool
    let poolExtra = Math.max(0, extraBudget) + Math.max(0, baselineMinSum - activeTotalMin);

    const monthPayMap = new Map<string, { total: number; min: number; extra: number }>();

    for (const item of initialItems) {
      const bal = balances.get(item.key) ?? 0;
      if (bal <= 0) {
        monthPayMap.set(item.key, { total: 0, min: 0, extra: 0 });
        continue;
      }
      const payMin = Math.min(bal, item.minPayment);
      balances.set(item.key, Math.max(0, bal - payMin));
      // If balance was smaller than minPayment, leftover min goes to extra pool
      poolExtra += Math.max(0, item.minPayment - payMin);
      monthPayMap.set(item.key, { total: payMin, min: payMin, extra: 0 });
    }

    // 3. Allocate extra pool according to strategy priority
    // Dynamically re-evaluate order using current balances
    const dynamicItems = initialItems
      .map((it) => ({ ...it, balance: balances.get(it.key) ?? 0 }))
      .filter((it) => it.balance > 0.01);

    const ordered = sortPriority(dynamicItems, strategy);
    for (const item of ordered) {
      if (poolExtra <= 0.01) break;
      const bal = balances.get(item.key) ?? 0;
      if (bal <= 0) continue;
      const extraPay = Math.min(bal, poolExtra);
      balances.set(item.key, Math.max(0, bal - extraPay));
      poolExtra -= extraPay;
      const prev = monthPayMap.get(item.key)!;
      monthPayMap.set(item.key, {
        total: prev.total + extraPay,
        min: prev.min,
        extra: prev.extra + extraPay,
      });
    }

    if (m === 1) {
      firstMonthPayments = monthPayMap;
    }

    const remaining = recordTotals(m);
    if (remaining <= 0.01) {
      monthsToDebtFree = m;
      break;
    }
  }

  return {
    monthsToDebtFree,
    monthsCardsFree: monthsCardsFree === -1 ? monthsToDebtFree : monthsCardsFree,
    monthsPersonalFree: monthsPersonalFree === -1 ? monthsToDebtFree : monthsPersonalFree,
    totalInterest: round2(totalInterest),
    monthlySnapshots,
    firstMonthPayments,
  };
}

export function simulateDebtPayoff(
  cards: CreditCard[],
  autoLoan: AutoLoan,
  personalDebts: PersonalDebt[],
  strategy: DebtStrategy,
  monthlyExtraBudget: number,
  includeNonCards = true
): DebtSimulationResult {
  const items = buildDebtItems(cards, autoLoan, personalDebts, includeNonCards);
  if (items.length === 0) {
    return {
      strategy,
      monthlyExtraBudget,
      totalMonthlyDebtPayment: 0,
      monthsToDebtFree: 0,
      monthsCardsFree: 0,
      monthsPersonalFree: 0,
      debtFreeDateLabel: "Debt Free",
      totalInterestPaid: 0,
      baselineInterestPaid: 0,
      interestSaved: 0,
      monthsSaved: 0,
      thisMonthAllocations: [],
      trajectory: [],
    };
  }

  const plan = runMonthSimulation(items, strategy, monthlyExtraBudget);
  // Baseline: minimum payments only (note: personal debts have $0 min, so give them a small baseline fallback if comparing all debts)
  const baseline = runMonthSimulation(items, "avalanche", 0);

  const orderedForReasons = sortPriority(items, strategy);
  const rankMap = new Map<string, number>();
  orderedForReasons.forEach((it, idx) => rankMap.set(it.key, idx + 1));

  const thisMonthAllocations: MonthlyDebtAllocation[] = orderedForReasons.map((item) => {
    const pay = plan.firstMonthPayments.get(item.key) ?? {
      total: item.minPayment,
      min: item.minPayment,
      extra: 0,
    };
    const util =
      item.type === "card" && item.creditLimit && item.creditLimit > 0
        ? round2((item.balance / item.creditLimit) * 100)
        : null;

    let reason = "Minimum payment";
    if (pay.extra > 0.5) {
      if (strategy === "avalanche") reason = `Priority #${rankMap.get(item.key)} • Highest APR (${item.apr.toFixed(2)}%)`;
      else if (strategy === "snowball") reason = `Priority #${rankMap.get(item.key)} • Lowest balance`;
      else if (strategy === "personal_first")
        reason = item.type === "personal" ? "Clear personal debt first" : "Next highest APR";
      else
        reason =
          util !== null && util > 30
            ? `Reduce ${util}% utilization below 30%`
            : "Next highest APR";
    }

    return {
      key: item.key,
      id: item.id,
      type: item.type,
      name: item.name,
      currentBalance: round2(item.balance),
      apr: item.apr,
      minPayment: round2(pay.min),
      recommendedPayment: round2(pay.total),
      extraApplied: round2(pay.extra),
      utilizationPct: util,
      reason,
    };
  });

  const totalMonthlyDebtPayment = round2(
    thisMonthAllocations.reduce((s, a) => s + a.recommendedPayment, 0)
  );

  // Merge plan and baseline trajectories up to plan.monthsToDebtFree (or sample points if long)
  const maxLen = Math.min(plan.monthlySnapshots.length, 61);
  const trajectory: PayoffTrajectoryPoint[] = [];
  for (let i = 0; i < maxLen; i++) {
    const p = plan.monthlySnapshots[i];
    const b = baseline.monthlySnapshots[i] ?? baseline.monthlySnapshots[baseline.monthlySnapshots.length - 1];
    trajectory.push({
      month: p.month,
      label: monthLabel(p.month),
      totalDebt: p.total,
      cardsDebt: p.cards,
      autoDebt: p.auto,
      personalDebt: p.personal,
      baselineMinOnlyDebt: b ? b.total : p.total,
    });
  }

  return {
    strategy,
    monthlyExtraBudget,
    totalMonthlyDebtPayment,
    monthsToDebtFree: plan.monthsToDebtFree,
    monthsCardsFree: plan.monthsCardsFree,
    monthsPersonalFree: plan.monthsPersonalFree,
    debtFreeDateLabel: monthLabel(plan.monthsToDebtFree),
    totalInterestPaid: plan.totalInterest,
    baselineInterestPaid: baseline.totalInterest,
    interestSaved: round2(Math.max(0, baseline.totalInterest - plan.totalInterest)),
    monthsSaved: Math.max(0, baseline.monthsToDebtFree - plan.monthsToDebtFree),
    thisMonthAllocations,
    trajectory,
  };
}

export function computeCardOptimizer(
  cards: CreditCard[],
  budgets: BudgetItem[],
  transactions: Transaction[] = []
): {
  recommendations: CardRecommendation[];
  estimatedMonthlyCashback: number;
  estimatedAnnualCashback: number;
  baselineAnnualCashback: number;
  extraRewardsVsFlat: number;
  spendSourceUsed: "actual" | "mixed" | "budget";
  allCardsFlatRewards: boolean;
} {
  const categories: SpendCategory[] = [
    "groceries",
    "dining",
    "gas",
    "travel",
    "streaming",
    "online",
    "other",
  ];

  const budgetSpendByCategory: Record<SpendCategory, number> = {
    groceries: 0,
    dining: 0,
    gas: 0,
    travel: 0,
    streaming: 0,
    online: 0,
    other: 0,
  };

  for (const b of budgets) {
    const derivedBucket = categoryToRewardBucket(b.category);
    if (derivedBucket === null) {
      continue;
    }
    const bucket = b.spendCategory || derivedBucket;
    budgetSpendByCategory[bucket] += b.monthlyLimit;
  }

  // Compute monthly actual spend per SpendCategory across up to last 3 months of expenses
  const actualSpendByCategory: Record<SpendCategory, number> = {
    groceries: 0,
    dining: 0,
    gas: 0,
    travel: 0,
    streaming: 0,
    online: 0,
    other: 0,
  };
  const expenseTxs = transactions.filter((t) => t.type === "expense");
  let hasActualSpend = false;
  if (expenseTxs.length > 0) {
    const sortedDates = expenseTxs.map((t) => t.date).sort();
    const latestIso = sortedDates[sortedDates.length - 1];
    const cutoff = new Date(`${latestIso}T00:00:00`);
    cutoff.setDate(cutoff.getDate() - 89);
    const cutoffIso = cutoff.toISOString().slice(0, 10);

    const activeMonths = new Set<string>();
    const rawTotals: Record<SpendCategory, number> = {
      groceries: 0,
      dining: 0,
      gas: 0,
      travel: 0,
      streaming: 0,
      online: 0,
      other: 0,
    };

    for (const tx of expenseTxs) {
      if (tx.date < cutoffIso) continue;
      activeMonths.add(tx.date.slice(0, 7));
      for (const s of getEffectiveSplits(tx)) {
        const mapped = categoryToRewardBucket(s.category);
        if (!mapped) continue;
        rawTotals[mapped] += s.amount;
        hasActualSpend = true;
      }
    }

    const monthCount = Math.max(1, activeMonths.size);
    for (const cat of categories) {
      actualSpendByCategory[cat] = round2(rawTotals[cat] / monthCount);
    }
  }

  let usedActualCats = 0;
  let usedBudgetCats = 0;
  const spendByCategory: Record<SpendCategory, number> = {
    groceries: 0,
    dining: 0,
    gas: 0,
    travel: 0,
    streaming: 0,
    online: 0,
    other: 0,
  };

  for (const cat of categories) {
    if (actualSpendByCategory[cat] > 0) {
      spendByCategory[cat] = actualSpendByCategory[cat];
      usedActualCats++;
    } else {
      spendByCategory[cat] = budgetSpendByCategory[cat];
      if (budgetSpendByCategory[cat] > 0) usedBudgetCats++;
    }
  }

  const spendSourceUsed: "actual" | "mixed" | "budget" =
    hasActualSpend && usedActualCats > 0
      ? usedBudgetCats > 0
        ? "mixed"
        : "actual"
      : "budget";

  const allCardsFlatRewards =
    cards.length > 0 &&
    cards.every((c) =>
      categories.every((cat) => (c.rewards?.[cat] ?? 1) === (c.rewards?.other ?? 1))
    );

  const recommendations: CardRecommendation[] = categories.map((category) => {
    const sorted = [...cards].sort((a, b) => {
      const rateDiff = (b.rewards?.[category] ?? 1) - (a.rewards?.[category] ?? 1);
      if (rateDiff !== 0) return rateDiff;
      const baseDiff = (b.rewards?.other ?? 1) - (a.rewards?.other ?? 1);
      if (baseDiff !== 0) return baseDiff;
      const aprDiff = a.apr - b.apr;
      if (aprDiff !== 0) return aprDiff;
      return b.creditLimit - b.balance - (a.creditLimit - a.balance);
    });
    const bestCard = sorted[0] ?? null;
    const runnerUpCard = sorted[1] ?? null;
    const rewardRatePct = bestCard ? bestCard.rewards?.[category] ?? 1 : 0;
    const runnerUpRatePct = runnerUpCard ? runnerUpCard.rewards?.[category] ?? 1 : 0;
    const monthlySpend = round2(spendByCategory[category]);
    const monthlyCashback = round2(monthlySpend * (rewardRatePct / 100));
    const annualCashback = round2(monthlyCashback * 12);

    return {
      category,
      label: SPEND_CATEGORY_LABELS[category],
      monthlySpend,
      bestCard,
      rewardRatePct,
      monthlyCashback,
      annualCashback,
      runnerUpCard,
      runnerUpRatePct,
    };
  });

  const totalRewardableMonthlySpend = recommendations.reduce((s, r) => s + r.monthlySpend, 0);
  const estimatedMonthlyCashback = round2(
    recommendations.reduce((s, r) => s + r.monthlyCashback, 0)
  );
  const estimatedAnnualCashback = round2(estimatedMonthlyCashback * 12);
  const baselineAnnualCashback = round2(totalRewardableMonthlySpend * 0.015 * 12);

  return {
    recommendations,
    estimatedMonthlyCashback,
    estimatedAnnualCashback,
    baselineAnnualCashback,
    extraRewardsVsFlat: round2(estimatedAnnualCashback - baselineAnnualCashback),
    spendSourceUsed,
    allCardsFlatRewards,
  };
}

export interface BudgetCardRecommendation {
  budgetCategory: string;
  rewardBucket: SpendCategory | null;
  isRewardable: boolean;
  monthlySpend: number;
  spendSource: "actual" | "budget";
  bestCard: CreditCard | null;
  rewardRatePct: number;
  monthlyCashback: number;
  annualCashback: number;
  runnerUpCard: CreditCard | null;
  runnerUpRatePct: number;
}

/**
 * Computes best-card vs runner-up recommendations strictly across the user's
 * defined budget categories on the Budgets page (no extra categories).
 */
export function computeBudgetCategoryCardOptimizer(
  cards: CreditCard[],
  budgets: BudgetItem[],
  transactions: Transaction[] = []
): {
  items: BudgetCardRecommendation[];
  estimatedMonthlyCashback: number;
  estimatedAnnualCashback: number;
  baselineAnnualCashback: number;
  extraRewardsVsFlat: number;
  allCardsFlatRewards: boolean;
} {
  const actualByBudgetCat = new Map<string, number>();
  const activeMonths = new Set<string>();
  const relevantTxs = transactions.filter((t) => t.type === "expense" || t.type === "payment");
  if (relevantTxs.length > 0) {
    const sortedDates = relevantTxs.map((t) => t.date).sort();
    const latestIso = sortedDates[sortedDates.length - 1];
    const cutoff = new Date(`${latestIso}T00:00:00`);
    cutoff.setDate(cutoff.getDate() - 89);
    const cutoffIso = cutoff.toISOString().slice(0, 10);

    const budgetByLower = new Map(budgets.map((b) => [b.category.trim().toLowerCase(), b.category]));
    for (const tx of relevantTxs) {
      if (tx.date < cutoffIso) continue;
      activeMonths.add(tx.date.slice(0, 7));
      if (tx.type === "expense") {
        for (const s of getEffectiveSplits(tx)) {
          const matched = budgetByLower.get(s.category.trim().toLowerCase());
          if (!matched) continue;
          actualByBudgetCat.set(matched, (actualByBudgetCat.get(matched) ?? 0) + s.amount);
        }
      } else {
        const matched = budgetByLower.get(tx.category.trim().toLowerCase());
        if (matched) {
          actualByBudgetCat.set(matched, (actualByBudgetCat.get(matched) ?? 0) + tx.amount);
        }
      }
    }
  }
  const monthCount = Math.max(1, activeMonths.size);

  const rewardBuckets: SpendCategory[] = [
    "groceries",
    "dining",
    "gas",
    "travel",
    "streaming",
    "online",
    "other",
  ];
  const allCardsFlatRewards =
    cards.length > 0 &&
    cards.every((c) =>
      rewardBuckets.every((cat) => (c.rewards?.[cat] ?? 1) === (c.rewards?.other ?? 1))
    );

  const items: BudgetCardRecommendation[] = budgets.map((b) => {
    const derivedBucket = categoryToRewardBucket(b.category);
    const rewardBucket =
      derivedBucket === null
        ? null
        : isPaymentCategory(b.category)
        ? null
        : b.spendCategory || derivedBucket;
    const rawActual = actualByBudgetCat.get(b.category) ?? 0;
    const actualMonthly = rawActual > 0 ? round2(rawActual / monthCount) : 0;
    const spendSource: "actual" | "budget" = actualMonthly > 0 ? "actual" : "budget";
    const monthlySpend = actualMonthly > 0 ? actualMonthly : round2(b.monthlyLimit);

    if (!rewardBucket) {
      return {
        budgetCategory: b.category,
        rewardBucket: null,
        isRewardable: false,
        monthlySpend,
        spendSource,
        bestCard: null,
        rewardRatePct: 0,
        monthlyCashback: 0,
        annualCashback: 0,
        runnerUpCard: null,
        runnerUpRatePct: 0,
      };
    }

    const sorted = [...cards].sort((a, bCard) => {
      const rateDiff =
        (bCard.rewards?.[rewardBucket] ?? 1) - (a.rewards?.[rewardBucket] ?? 1);
      if (rateDiff !== 0) return rateDiff;
      const baseDiff = (bCard.rewards?.other ?? 1) - (a.rewards?.other ?? 1);
      if (baseDiff !== 0) return baseDiff;
      const aprDiff = a.apr - bCard.apr;
      if (aprDiff !== 0) return aprDiff;
      return bCard.creditLimit - bCard.balance - (a.creditLimit - a.balance);
    });
    const bestCard = sorted[0] ?? null;
    const runnerUpCard = sorted[1] ?? null;
    const rewardRatePct = bestCard ? bestCard.rewards?.[rewardBucket] ?? 1 : 0;
    const runnerUpRatePct = runnerUpCard ? runnerUpCard.rewards?.[rewardBucket] ?? 1 : 0;
    const monthlyCashback = round2(monthlySpend * (rewardRatePct / 100));
    const annualCashback = round2(monthlyCashback * 12);

    return {
      budgetCategory: b.category,
      rewardBucket,
      isRewardable: true,
      monthlySpend,
      spendSource,
      bestCard,
      rewardRatePct,
      monthlyCashback,
      annualCashback,
      runnerUpCard,
      runnerUpRatePct,
    };
  });

  const totalRewardableMonthlySpend = items
    .filter((i) => i.isRewardable)
    .reduce((s, i) => s + i.monthlySpend, 0);
  const estimatedMonthlyCashback = round2(
    items.reduce((s, i) => s + i.monthlyCashback, 0)
  );
  const estimatedAnnualCashback = round2(estimatedMonthlyCashback * 12);
  const baselineAnnualCashback = round2(totalRewardableMonthlySpend * 0.015 * 12);

  return {
    items,
    estimatedMonthlyCashback,
    estimatedAnnualCashback,
    baselineAnnualCashback,
    extraRewardsVsFlat: round2(estimatedAnnualCashback - baselineAnnualCashback),
    allCardsFlatRewards,
  };
}

export interface RecordedDebtPaymentItem {
  id: string;
  title: string;
  categoryLabel: string;
  date: string;
  amount: number;
  subtitle: string;
  source: "manual" | "synced" | "ledger";
}

/**
 * Combines manual Debt Payment logs with bank-side payment transactions
 * (credit card autopays, IOU repayments, auto loan payments) while avoiding
 * duplicates with paired card transactions or already-logged debt payments.
 */
export function computeRecordedDebtPayments(
  state: FinanceState,
  limit = 40
): RecordedDebtPaymentItem[] {
  const cardIdSet = new Set(state.creditCards.map((c) => c.id));
  const cardNameSet = new Set(state.creditCards.map((c) => c.name.trim().toLowerCase()));

  const items: RecordedDebtPaymentItem[] = state.debtPaymentLogs.map((log) => ({
    id: `log-${log.id}`,
    title: log.targetName,
    categoryLabel:
      log.targetType === "personal"
        ? "IOU Payment"
        : log.targetType === "auto"
        ? "Auto Loan"
        : "Credit Card Payment",
    date: log.paidAt.slice(0, 10),
    amount: round2(log.amount),
    subtitle: log.note || "Recorded debt payment",
    source: "manual",
  }));

  const cardById = new Map(state.creditCards.map((c) => [c.id, c]));

  for (const tx of state.transactions) {
    const belongsToCard =
      (tx.cardId != null && cardIdSet.has(tx.cardId)) ||
      cardNameSet.has(tx.accountName.trim().toLowerCase());
    if (belongsToCard) continue;

    const isPayment =
      tx.type === "payment" ||
      isPaymentCategory(tx.category) ||
      isBankCreditCardPaymentSignal(tx.merchant, tx.category);
    if (!isPayment) continue;

    // Avoid duplicating a manual debt_payment_log + its companion/delayed posted transaction (up to 7d lag)
    const txMs = new Date(`${tx.date}T12:00:00`).getTime();
    const matchesManualLog = state.debtPaymentLogs.some((log) => {
      if (Math.abs(log.amount - tx.amount) > 0.02) return false;
      const logMs = new Date(`${log.paidAt.slice(0, 10)}T12:00:00`).getTime();
      const diffDays = (txMs - logMs) / (24 * 3600 * 1000);
      if (diffDays < -1 || diffDays > 7) return false;
      const merch = tx.merchant.toLowerCase();
      const linkedCard = log.targetType === "card" ? cardById.get(log.targetId) : undefined;
      return (
        merch.includes(log.targetName.toLowerCase()) ||
        (linkedCard?.issuer ? merch.includes(linkedCard.issuer.toLowerCase()) : false) ||
        merch.startsWith("payment to ")
      );
    });
    if (matchesManualLog) continue;

    const categoryLabel =
      tx.category && tx.category !== "Uncategorized" && tx.category !== "Other"
        ? tx.category
        : isBankCreditCardPaymentSignal(tx.merchant, tx.category)
        ? "Credit Card Payment"
        : "Debt Payment";

    items.push({
      id: `tx-${tx.id}`,
      title: tx.merchant,
      categoryLabel,
      date: tx.date,
      amount: round2(tx.amount),
      subtitle: tx.notes ? `${tx.accountName} • ${tx.notes}` : tx.accountName,
      source:
        tx.notes === "Synced" || tx.notes === "Synced (Pending)" ? "synced" : "ledger",
    });
  }

  return items
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .slice(0, limit);
}

export interface LocalInsight {
  id: string;
  severity: "high" | "medium" | "positive";
  title: string;
  detail: string;
  actionPage: string;
  actionLabel: string;
}

export function generateFreeLocalInsights(state: FinanceState): LocalInsight[] {
  const summary = computeFinancialSummary(state);
  const insights: LocalInsight[] = [];

  // 1. High APR credit card interest bleed
  if (summary.monthlyCardInterestEst > 100) {
    const highestCard = [...state.creditCards]
      .filter((c) => c.balance > 0)
      .sort((a, b) => b.apr - a.apr)[0];
    if (highestCard) {
      insights.push({
        id: "high-apr-card",
        severity: "high",
        title: `Credit card interest is costing ~\$${summary.monthlyCardInterestEst.toFixed(0)}/mo`,
        detail: `${highestCard.name} (${highestCard.apr.toFixed(2)}% APR, \$${highestCard.balance.toLocaleString()} balance) is your most expensive debt. Directing extra cash flow here first saves guaranteed ${highestCard.apr.toFixed(1)}% return.`,
        actionPage: "/debts",
        actionLabel: "View Card Payoff Plan",
      });
    }
  }

  // 2. Credit utilization check
  const highUtilCards = state.creditCards.filter(
    (c) => c.creditLimit > 0 && c.balance / c.creditLimit > 0.3
  );
  if (highUtilCards.length > 0) {
    insights.push({
      id: "high-util",
      severity: "medium",
      title: `${highUtilCards.length} card${highUtilCards.length > 1 ? "s" : ""} above 30% credit utilization`,
      detail: `Overall card utilization is ${summary.overallUtilizationPct}%. Dropping high-utilization cards (${highUtilCards.map((c) => c.name).join(", ")}) under 30% will significantly boost your credit score.`,
      actionPage: "/debts",
      actionLabel: "Check Utilization",
    });
  }

  // 3. Runway vs emergency fund balance
  if (summary.runwayMonths < 3) {
    insights.push({
      id: "low-runway",
      severity: "high",
      title: `Liquid runway is ${summary.runwayMonths.toFixed(1)} months`,
      detail: `Your liquid cash (\$${summary.liquidCash.toLocaleString()}) covers ${summary.runwayMonths.toFixed(1)} months of essential expenses (\$${summary.essentialMonthlyBurn.toLocaleString()}/mo). Keep at least 1–2 months buffer while attacking 20%+ APR cards, then build toward 3–6 months.`,
      actionPage: "/assets",
      actionLabel: "Review Cash & Runway",
    });
  } else {
    insights.push({
      id: "healthy-runway",
      severity: "positive",
      title: `Solid ${summary.runwayMonths.toFixed(1)}-month cash runway`,
      detail: `With \$${summary.liquidCash.toLocaleString()} in liquid cash against \$${summary.essentialMonthlyBurn.toLocaleString()}/mo essentials, you have breathing room to put surplus cash straight toward high-APR debt.`,
      actionPage: "/debts",
      actionLabel: "Accelerate Debt Payoff",
    });
  }

  // 4. Personal debts quick win
  if (summary.personalDebtTotal > 0) {
    const smallest = [...state.personalDebts]
      .filter((p) => p.balance > 0)
      .sort((a, b) => a.balance - b.balance)[0];
    if (smallest) {
      insights.push({
        id: "personal-debt",
        severity: "medium",
        title: `\$${summary.personalDebtTotal.toLocaleString()} owed across personal loans`,
        detail: `You can knock out ${smallest.personName} (\$${smallest.balance.toLocaleString()}) in roughly 1–2 paychecks with your \$${Math.max(0, summary.monthlyFreeCashFlow).toLocaleString()}/mo free cash flow to simplify your obligations.`,
        actionPage: "/debts",
        actionLabel: "Manage Personal Debts",
      });
    }
  }

  // 5. Cashback optimization note
  const optimizer = computeCardOptimizer(state.creditCards, state.budgets, state.transactions);
  if (optimizer.extraRewardsVsFlat > 50) {
    insights.push({
      id: "cashback-opt",
      severity: "positive",
      title: `Earn ~\$${optimizer.estimatedAnnualCashback.toLocaleString()}/yr in cashback`,
      detail: `Routing groceries, dining, and gas to your highest-multiplier cards earns ~\$${optimizer.extraRewardsVsFlat.toFixed(0)}/yr more than a flat 1.5% card—just make sure to pay new charges off in full if avoiding interest.`,
      actionPage: "/debts?view=optimizer",
      actionLabel: "Open Cashback Optimizer",
    });
  }

  return insights;
}
