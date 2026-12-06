import type { FinanceState } from "./types.ts";
import {
  computeCategoryComparisons,
  computeSpendingBreakdown,
  computeTopMerchants,
  getEffectiveSplits,
  normalizeMerchantKey,
  resolveTimeRangeBounds,
  type DateRangeBounds,
} from "./spending-engine.ts";
import {
  computeNeedsAttention,
  computeThisMonthSummary,
  computeUpcomingBills,
} from "./dashboard-engine.ts";
import { computeBudgetProgress, computeGoalProgress } from "./budgets-goals-engine.ts";
import {
  computeCardOptimizer,
  computeFinancialSummary,
  simulateDebtPayoff,
} from "./finance-engine.ts";
import { detectRecurringCharges } from "./recurring-engine.ts";
import { computeEndOfMonthForecast, computeThirtyDayBillsTimeline } from "./forecast-engine.ts";
import { detectFeeCharges } from "./insights-engine.ts";
import { computePortfolioSummary } from "./investments-engine.ts";

export interface FinanceQaLink {
  label: string;
  href: string;
}

export interface FinanceQaResponse {
  answer: string;
  highlights?: Array<{ label: string; value: string }>;
  links?: FinanceQaLink[];
}

function money(n: number): string {
  const abs = Math.abs(n);
  const formatted = abs.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return n < 0 ? `-$${formatted}` : `$${formatted}`;
}

function moneyShort(n: number): string {
  const abs = Math.abs(Math.round(n));
  const formatted = abs.toLocaleString("en-US");
  return n < 0 ? `-$${formatted}` : `$${formatted}`;
}

function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function resolveQuestionBounds(
  qLower: string,
  defaultBounds: DateRangeBounds,
  referenceDate: Date
): DateRangeBounds {
  if (qLower.includes("last month") || qLower.includes("prior month")) {
    const start = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - 1, 1);
    const end = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 0);
    return {
      startDate: isoDate(start),
      endDate: isoDate(end),
      label: start.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
    };
  }
  if (qLower.includes("last 30 days") || qLower.includes("past 30 days")) {
    return resolveTimeRangeBounds({ preset: "last_30_days", customStart: "", customEnd: "" }, referenceDate);
  }
  if (qLower.includes("this week") || qLower.includes("last 7 days") || qLower.includes("past week")) {
    const start = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate() - 6);
    return {
      startDate: isoDate(start),
      endDate: isoDate(referenceDate),
      label: "Last 7 days",
    };
  }
  if (qLower.includes("ytd") || qLower.includes("year to date") || qLower.includes("this year")) {
    return resolveTimeRangeBounds({ preset: "ytd", customStart: "", customEnd: "" }, referenceDate);
  }
  if (qLower.includes("this month") || qLower.includes("current month")) {
    return resolveTimeRangeBounds({ preset: "this_month", customStart: "", customEnd: "" }, referenceDate);
  }
  return defaultBounds;
}

const CATEGORY_ALIASES: Array<{ keywords: string[]; category: string; spendCat?: string }> = [
  { keywords: ["grocer", "supermarket", "food shopping"], category: "Groceries & Household", spendCat: "groceries" },
  { keywords: ["dining", "restaurant", "coffee", "cafe", "eat out", "takeout"], category: "Dining & Coffee", spendCat: "dining" },
  { keywords: ["gas", "fuel", "auto insurance", "car insurance"], category: "Gas & Auto Insurance", spendCat: "gas" },
  { keywords: ["rent", "housing", "apartment", "mortgage", "lease"], category: "Rent & Housing" },
  { keywords: ["utilities", "electric", "water", "phone", "internet", "wifi"], category: "Utilities, Phone & Internet" },
  { keywords: ["streaming", "subscription", "netflix", "spotify", "hulu"], category: "Streaming & Subscriptions", spendCat: "streaming" },
  { keywords: ["shopping", "amazon", "personal", "clothes", "online"], category: "Shopping & Personal", spendCat: "online" },
  { keywords: ["health", "gym", "medical", "doctor", "pharmacy"], category: "Health & Gym" },
  { keywords: ["travel", "flight", "hotel", "airline"], category: "Travel", spendCat: "travel" },
  { keywords: ["credit card payment", "card payment", "cc payment"], category: "Credit Card Payment" },
  { keywords: ["iou payment", "paid back"], category: "IOU Payment" },
  { keywords: ["uncategorized"], category: "Uncategorized" },
];

export function answerFinanceQuestion(
  question: string,
  state: FinanceState,
  activeBounds?: DateRangeBounds,
  referenceDate: Date = new Date()
): FinanceQaResponse {
  const trimmed = question.trim();
  if (!trimmed) {
    return {
      answer: "Ask a question about your spending, budgets, cards, debts, direct deposits, or savings goals.",
    };
  }

  const q = trimmed.toLowerCase();
  const baseBounds =
    activeBounds ??
    resolveTimeRangeBounds({ preset: "this_month", customStart: "", customEnd: "" }, referenceDate);
  const bounds = resolveQuestionBounds(q, baseBounds, referenceDate);

  const monthSummary = computeThisMonthSummary(state, bounds, referenceDate);
  const finSummary = computeFinancialSummary(state);
  const breakdown = computeSpendingBreakdown(state.transactions, bounds);

  // 1. Card cashback / "which card should I use"
  if (
    q.includes("which card") ||
    q.includes("best card") ||
    q.includes("cashback") ||
    q.includes("reward")
  ) {
    const opt = computeCardOptimizer(state.creditCards, state.budgets, state.transactions);
    const matchedSpendCat = CATEGORY_ALIASES.find((a) =>
      a.spendCat && a.keywords.some((kw) => q.includes(kw))
    )?.spendCat;

    if (matchedSpendCat) {
      const rec = opt.recommendations.find((r) => r.category === matchedSpendCat);
      if (rec && rec.bestCard) {
        return {
          answer: `For ${rec.label}, use ${rec.bestCard.name} (${rec.rewardRatePct}% back). Based on ${moneyShort(rec.monthlySpend)}/mo spend, that earns ~${money(rec.monthlyCashback)}/mo (${moneyShort(rec.annualCashback)}/yr).${
            rec.runnerUpCard
              ? ` Backup: ${rec.runnerUpCard.name} (${rec.runnerUpRatePct}%).`
              : ""
          }`,
          highlights: [
            { label: "Best Card", value: rec.bestCard.name },
            { label: "Earn Rate", value: `${rec.rewardRatePct}%` },
            { label: "Est. Rewards", value: `${money(rec.monthlyCashback)}/mo` },
          ],
          links: [{ label: "Open Cashback Optimizer", href: "/debts?view=optimizer" }],
        };
      }
    }

    const topRecs = opt.recommendations
      .filter((r) => r.bestCard && r.monthlySpend > 0)
      .slice(0, 4)
      .map((r) => `${r.label}: ${r.bestCard!.name} (${r.rewardRatePct}%)`)
      .join(" | ");

    return {
      answer:
        state.creditCards.length === 0
          ? "No credit cards are currently added. Add or connect a card in Debts to see cashback recommendations."
          : `Optimal rewards yield ~${money(opt.estimatedMonthlyCashback)}/mo (${moneyShort(opt.estimatedAnnualCashback)}/yr). ${topRecs || "All cards currently share the same earn rates."}`,
      highlights: [
        { label: "Monthly Rewards", value: money(opt.estimatedMonthlyCashback) },
        { label: "Annual Rewards", value: moneyShort(opt.estimatedAnnualCashback) },
        {
          label: "vs 1.5% Flat",
          value: `${opt.extraRewardsVsFlat >= 0 ? "+" : "-"}${moneyShort(Math.abs(opt.extraRewardsVsFlat))}/yr`,
        },
      ],
      links: [{ label: "Open Cashback Optimizer", href: "/debts?view=optimizer" }],
    };
  }

  // 2. Specific merchant query (match normalized merchant names present in user's history)
  const qNorm = normalizeMerchantKey(trimmed);
  const merchantMatches = new Map<string, { displayName: string; total: number; count: number; latestDate: string }>();
  for (const tx of state.transactions) {
    if (tx.type !== "expense") continue;
    const key = normalizeMerchantKey(tx.merchant);
    if (!key || key.length < 3) continue;
    const tokens = key.split(" ").filter((w) => w.length >= 3);
    const matchesQuestion =
      q.includes(key) ||
      (qNorm.length >= 3 && key.includes(qNorm)) ||
      tokens.some((tok) => q.includes(tok) && !["card", "store", "market", "club", "llc", "inc"].includes(tok));

    if (!matchesQuestion) continue;
    if (tx.date < bounds.startDate || tx.date > bounds.endDate) continue;

    const entry = merchantMatches.get(key) ?? {
      displayName: tx.merchant,
      total: 0,
      count: 0,
      latestDate: tx.date,
    };
    entry.total += tx.amount;
    entry.count++;
    if (tx.date > entry.latestDate) entry.latestDate = tx.date;
    merchantMatches.set(key, entry);
  }

  if (merchantMatches.size > 0 && !q.includes("category") && !q.includes("budget")) {
    const entries = Array.from(merchantMatches.entries()).sort((a, b) => b[1].total - a[1].total);
    const [topKey, top] = entries[0];
    const totalAll = entries.reduce((s, [, e]) => s + e.total, 0);
    const countAll = entries.reduce((s, [, e]) => s + e.count, 0);
    return {
      answer: `In ${bounds.label}, you spent ${money(totalAll)} across ${countAll} transaction${countAll === 1 ? "" : "s"} matching "${top.displayName}" (latest on ${top.latestDate}).`,
      highlights: [
        { label: "Total Spent", value: money(totalAll) },
        { label: "Transactions", value: String(countAll) },
        { label: "Average", value: money(totalAll / Math.max(1, countAll)) },
      ],
      links: [{ label: `Filter "${top.displayName}"`, href: `/transactions?merchant=${encodeURIComponent(topKey)}` }],
    };
  }

  // 3. Credit Card Payments & IOU Payments in period
  if (
    q.includes("credit card payment") ||
    q.includes("card payment") ||
    q.includes("iou payment")
  ) {
    const isIouQuery = q.includes("iou");
    const catName = isIouQuery ? "IOU Payment" : "Credit Card Payment";
    const paid = isIouQuery ? monthSummary.iouPaymentsPaid : monthSummary.cardPaymentsPaid;
    return {
      answer: isIouQuery
        ? `In ${bounds.label}, you recorded ${money(paid)} in IOU Payments (counted in Money Out and applied to personal balances). Total Credit Card Payments in the same period: ${money(monthSummary.cardPaymentsPaid)}.`
        : `In ${bounds.label}, you recorded ${money(paid)} in Credit Card Payments (excluded from Money Out to avoid double-counting your card purchases, and credited toward your ${money(monthSummary.totalMinimumDebtPayments)} minimum debt obligations). IOU Payments in period: ${money(monthSummary.iouPaymentsPaid)}.`,
      highlights: [
        { label: catName, value: money(paid) },
        { label: "Card Payments", value: money(monthSummary.cardPaymentsPaid) },
        { label: "IOU Payments", value: money(monthSummary.iouPaymentsPaid) },
      ],
      links: [
        { label: `View ${catName}s`, href: `/transactions?category=${encodeURIComponent(catName)}` },
      ],
    };
  }

  // 3b. Specific category lookup
  const matchedAlias = CATEGORY_ALIASES.find((a) =>
    a.keywords.some((kw) => q.includes(kw))
  );
  const directCategoryMatch =
    matchedAlias?.category ??
    state.budgets.find((b) => q.includes(b.category.toLowerCase()))?.category ??
    breakdown.items.find((i) => q.includes(i.category.toLowerCase()))?.category ??
    null;

  if (
    directCategoryMatch &&
    !q.includes("fee") &&
    !q.includes("subscription") &&
    !q.includes("recurring")
  ) {
    const catItem = breakdown.items.find((i) => i.category === directCategoryMatch);
    const spent = catItem?.amount ?? 0;
    const txCount = catItem?.txCount ?? 0;
    const budget = state.budgets.find((b) => b.category === directCategoryMatch);
    const comparisons = computeCategoryComparisons(state.transactions, referenceDate);
    const comp = comparisons.find((c) => c.category === directCategoryMatch);

    let extra = "";
    if (budget) {
      const rem = budget.monthlyLimit - spent;
      extra += rem >= 0
        ? ` Budget is ${moneyShort(budget.monthlyLimit)}/mo (${money(rem)} left).`
        : ` Over budget of ${moneyShort(budget.monthlyLimit)}/mo by ${money(Math.abs(rem))}.`;
    }
    if (comp && comp.threeMonthAvg > 0) {
      extra += ` 3-month average is ${moneyShort(comp.threeMonthAvg)}/mo.`;
    }

    return {
      answer: `In ${bounds.label}, you spent ${money(spent)} on ${directCategoryMatch} across ${txCount} charge${txCount === 1 ? "" : "s"}.${extra}`,
      highlights: [
        { label: directCategoryMatch, value: money(spent) },
        ...(budget ? [{ label: "Monthly Budget", value: moneyShort(budget.monthlyLimit) }] : []),
        ...(comp && comp.threeMonthAvg > 0
          ? [{ label: "3-Mo Avg", value: moneyShort(comp.threeMonthAvg) }]
          : []),
      ],
      links: [
        {
          label: `View ${directCategoryMatch} transactions`,
          href: `/transactions?category=${encodeURIComponent(directCategoryMatch)}`,
        },
      ],
    };
  }

  // 4. Safe-to-spend, income, direct deposits, cashflow
  if (
    q.includes("safe to spend") ||
    q.includes("safe-to-spend") ||
    q.includes("can i spend") ||
    q.includes("direct deposit") ||
    q.includes("income") ||
    q.includes("paycheck") ||
    q.includes("money in")
  ) {
    return {
      answer: `For ${bounds.label}, Safe to Spend is ${money(monthSummary.safeToSpend)}. That equals verified deposits (${money(monthSummary.verifiedIncome)}) minus spent (${money(monthSummary.moneyOut)}), remaining debt minimums (${money(monthSummary.remainingDebtMinimums)}), and unspent budgets (${money(monthSummary.remainingBudgets)}). Verified direct deposits in period: ${monthSummary.directDepositCount} (${money(monthSummary.directDepositTotal)}).`,
      highlights: [
        { label: "Safe to Spend", value: money(monthSummary.safeToSpend) },
        { label: "Verified Deposits", value: money(monthSummary.verifiedIncome) },
        { label: "Money Out", value: money(monthSummary.moneyOut) },
      ],
      links: [
        { label: "View Deposits", href: "/transactions?type=income" },
        { label: "View Paycheck & Taxes", href: "/income" },
      ],
    };
  }

  // 5. Fees (late, overdraft, foreign transaction)
  if (q.includes("fee") || q.includes("overdraft") || q.includes("late")) {
    const fees = detectFeeCharges(state.transactions, bounds);
    const totalFees = fees.reduce((s, f) => s + f.tx.amount, 0);
    return {
      answer:
        fees.length === 0
          ? `No late, overdraft, or foreign transaction fees detected in ${bounds.label}.`
          : `Detected ${fees.length} fee${fees.length === 1 ? "" : "s"} totaling ${money(totalFees)} in ${bounds.label}: ${fees
              .slice(0, 3)
              .map((f) => `${f.tx.merchant} (${money(f.tx.amount)})`)
              .join(", ")}.`,
      highlights: [
        { label: "Fees Found", value: String(fees.length) },
        { label: "Total Cost", value: money(totalFees) },
      ],
      links: [{ label: "Inspect Transactions", href: "/transactions" }],
    };
  }

  // 6. Recurring & subscriptions
  if (q.includes("recurring") || q.includes("subscription") || q.includes("trial")) {
    const rec = detectRecurringCharges(state.transactions, referenceDate);
    return {
      answer:
        rec.items.length === 0
          ? "No recurring bills or subscriptions have been detected yet across your transaction history."
          : `Detected ${rec.items.length} recurring charge${rec.items.length === 1 ? "" : "s"} totaling ${money(rec.totalMonthly)}/mo (${moneyShort(rec.totalAnnual)}/yr). Top: ${rec.items
              .slice(0, 3)
              .map((i) => `${i.displayName} (${money(i.monthlyEquivalent)}/mo)`)
              .join(", ")}.${rec.flags.length > 0 ? ` Alerts: ${rec.flags.map((f) => f.title).join("; ")}.` : ""}`,
      highlights: [
        { label: "Monthly Total", value: money(rec.totalMonthly) },
        { label: "Annual Total", value: moneyShort(rec.totalAnnual) },
        { label: "Flags", value: String(rec.flags.length) },
      ],
      links: [{ label: "Open Recurring View", href: "/transactions" }],
    };
  }

  // 7. Budgets
  if (q.includes("budget") || q.includes("over") || q.includes("pace")) {
    const bp = computeBudgetProgress(state.budgets, state.transactions, referenceDate);
    const over = bp.items.filter((i) => i.status === "over");
    const warn = bp.items.filter((i) => i.status === "warning");
    return {
      answer: `Across ${bp.items.length} budgets, you have spent ${money(bp.totalSpent)} of ${moneyShort(bp.totalEffectiveBudget)} (${bp.overallUsedPct.toFixed(0)}% used, ${bp.monthElapsedPct.toFixed(0)}% through the month). ${
        over.length > 0
          ? `Over budget: ${over.map((i) => `${i.category} (${i.usedPct.toFixed(0)}%)`).join(", ")}.`
          : warn.length > 0
          ? `Approaching limit (>=80%): ${warn.map((i) => `${i.category} (${i.usedPct.toFixed(0)}%)`).join(", ")}.`
          : "All categories are currently within budget."
      }`,
      highlights: [
        { label: "Spent / Limit", value: `${moneyShort(bp.totalSpent)} / ${moneyShort(bp.totalEffectiveBudget)}` },
        { label: "Month Pace", value: `${bp.monthElapsedPct.toFixed(0)}%` },
      ],
      links: [{ label: "Open Budgets", href: "/budgets" }],
    };
  }

  // 8. Upcoming bills / due dates
  if (q.includes("bill") || q.includes("due")) {
    const timeline = computeThirtyDayBillsTimeline(state, referenceDate);
    const bills7 = computeUpcomingBills(state, 7, referenceDate);
    const total30 = timeline.length > 0 ? timeline[timeline.length - 1].cumulativeOutflow : 0;
    return {
      answer:
        timeline.length === 0
          ? "No upcoming bills or minimums are due in the next 30 days."
          : `${timeline.length} upcoming payment${timeline.length === 1 ? "" : "s"} in the next 30 days totaling ${money(total30)}. Next up: ${timeline
              .slice(0, 3)
              .map((b) => `${b.name} (${money(b.amount)} on ${b.date})`)
              .join(", ")}.`,
      highlights: [
        { label: "Due in 7 Days", value: String(bills7.length) },
        { label: "30-Day Outflow", value: money(total30) },
      ],
      links: [
        { label: "Due-Date Calendar", href: "/debts" },
        { label: "30-Day Timeline", href: "/assets" },
      ],
    };
  }

  // 9. Debt, payoff, utilization, interest, IOUs
  if (
    q.includes("debt") ||
    q.includes("payoff") ||
    q.includes("debt-free") ||
    q.includes("debt free") ||
    q.includes("avalanche") ||
    q.includes("snowball") ||
    q.includes("interest") ||
    q.includes("utilization") ||
    q.includes("iou") ||
    q.includes("owe") ||
    q.includes("auto loan") ||
    q.includes("credit card")
  ) {
    const extra = state.taxSettings.monthlyExtraDebtBudget;
    const av = simulateDebtPayoff(state.creditCards, state.autoLoan, state.personalDebts, "avalanche", extra, true);
    const sb = simulateDebtPayoff(state.creditCards, state.autoLoan, state.personalDebts, "snowball", extra, true);
    const topTarget = av.thisMonthAllocations.find((a) => a.extraApplied > 0) ?? av.thisMonthAllocations[0];

    return {
      answer: `Total debt is ${moneyShort(finSummary.totalDebt)} (cards ${moneyShort(finSummary.totalCardsDebt)} at ${finSummary.overallUtilizationPct.toFixed(1)}% utilization, auto ${moneyShort(finSummary.autoLoanDebt)}, personal IOUs ${moneyShort(finSummary.personalDebtTotal)}; owed to you: ${moneyShort(finSummary.personalReceivableTotal)}). Estimated monthly interest is ${money(finSummary.monthlyTotalInterestEst)}/mo. With ${moneyShort(extra)}/mo extra, Avalanche finishes in ${av.debtFreeDateLabel} (${av.monthsToDebtFree} mo, ${moneyShort(av.totalInterestPaid)} interest) vs Snowball in ${sb.debtFreeDateLabel} (${moneyShort(sb.totalInterestPaid)} interest).${
        topTarget ? ` Priority payment this month: ${topTarget.name} (${moneyShort(topTarget.recommendedPayment)}).` : ""
      }`,
      highlights: [
        { label: "Total Debt", value: moneyShort(finSummary.totalDebt) },
        { label: "Card Util", value: `${finSummary.overallUtilizationPct.toFixed(1)}%` },
        { label: "Debt-Free (Avalanche)", value: av.debtFreeDateLabel },
      ],
      links: [{ label: "Open Debts & Payoff", href: "/debts" }],
    };
  }

  // 10. Net worth, cash, runway, forecast, goals
  if (
    q.includes("net worth") ||
    q.includes("cash") ||
    q.includes("runway") ||
    q.includes("asset") ||
    q.includes("forecast") ||
    q.includes("end of month") ||
    q.includes("balance") ||
    q.includes("goal") ||
    q.includes("saving")
  ) {
    const eom = computeEndOfMonthForecast(state, referenceDate);
    const goals = computeGoalProgress(state.goals, referenceDate);
    const goalText =
      goals.length > 0
        ? ` Savings goals: ${goals
            .slice(0, 2)
            .map((g) => `${g.name} (${g.progressPct.toFixed(0)}%, est. ${g.projectedDateLabel})`)
            .join(", ")}.`
        : "";
    return {
      answer: `Liquid cash is ${money(finSummary.liquidCash)} (${finSummary.runwayMonths.toFixed(1)} months essential runway), total assets are ${moneyShort(finSummary.totalAssets)}, and live net worth is ${moneyShort(finSummary.netWorth)}. Projected end-of-month liquid balance is ${money(eom.projectedEndOfMonthBalance)}.${goalText}`,
      highlights: [
        { label: "Liquid Cash", value: money(finSummary.liquidCash) },
        { label: "Net Worth", value: moneyShort(finSummary.netWorth) },
        { label: "EOM Forecast", value: money(eom.projectedEndOfMonthBalance) },
      ],
      links: [
        { label: "Accounts & Assets", href: "/assets" },
        ...(goals.length > 0 ? [{ label: "Savings Goals", href: "/goals" }] : []),
      ],
    };
  }

  // 11. Needs attention / alerts / uncategorized
  if (q.includes("attention") || q.includes("alert") || q.includes("unusual") || q.includes("flag")) {
    const attention = computeNeedsAttention(state, bounds, referenceDate);
    return {
      answer:
        attention.length === 0
          ? `Nothing urgent flagged for ${bounds.label}: no uncategorized charges, unusual amounts, or bills due within 7 days.`
          : `${attention.length} item${attention.length === 1 ? "" : "s"} need attention: ${attention
              .slice(0, 4)
              .map((a) => `${a.title} (${a.detail})`)
              .join("; ")}.`,
      highlights: [{ label: "Items Flagged", value: String(attention.length) }],
      links: [{ label: "Review Dashboard", href: "/" }],
    };
  }

  // 12. General spending summary / top categories / top merchants
  if (
    q.includes("spend") ||
    q.includes("spent") ||
    q.includes("expense") ||
    q.includes("top") ||
    q.includes("merchant") ||
    q.includes("where") ||
    q.includes("summary")
  ) {
    const topCats = breakdown.items.slice(0, 3);
    const topMerchants = computeTopMerchants(state.transactions, bounds, 3);
    const catList =
      topCats.length > 0
        ? topCats.map((c) => `${c.category} (${money(c.amount)}, ${c.sharePct.toFixed(0)}%)`).join(", ")
        : "none recorded";
    const merchList =
      topMerchants.length > 0
        ? topMerchants.map((m) => `${m.displayName} (${money(m.amount)})`).join(", ")
        : "none recorded";

    return {
      answer: `In ${bounds.label}, total expense spending is ${money(breakdown.totalSpent)}. Top categories: ${catList}. Top merchants: ${merchList}.`,
      highlights: [
        { label: `Spent (${bounds.label})`, value: money(breakdown.totalSpent) },
        ...(topCats[0] ? [{ label: "Top Category", value: topCats[0].category }] : []),
        ...(topMerchants[0] ? [{ label: "Top Merchant", value: topMerchants[0].displayName }] : []),
      ],
      links: [{ label: "Inspect Spending", href: "/transactions" }],
    };
  }

  // Stocks / portfolio / Robinhood / ETF / dividend / holdings
  if (
    [
      "stock",
      "stocks",
      "portfolio",
      "robinhood",
      "holding",
      "holdings",
      "etf",
      "dividend",
      "crypto",
      "brokerage",
      "invested",
      "investment",
      "ticker",
    ].some((k) => q.includes(k))
  ) {
    const portfolio = computePortfolioSummary(state);
    if (portfolio.holdings.length === 0 && portfolio.totalValue <= 0) {
      return {
        answer:
          "No brokerage holdings or investment balances are synced yet. Visit the Stocks page to authorize holdings on your connected brokerage or add positions manually.",
        links: [{ label: "Open Stocks", href: "/stocks" }],
      };
    }
    const topStr = portfolio.holdings
      .slice(0, 4)
      .map((h) => `${h.ticker} (${money(h.value)}, ${h.weightPct.toFixed(1)}%)`)
      .join(", ");
    const glStr =
      portfolio.totalGainLoss !== null
        ? ` Unrealized G/L is ${portfolio.totalGainLoss >= 0 ? "+" : ""}${money(
            portfolio.totalGainLoss
          )} (${portfolio.totalGainLoss >= 0 ? "+" : ""}${portfolio.totalGainLossPct?.toFixed(1)}%).`
        : "";
    return {
      answer:
        portfolio.holdings.length > 0
          ? `Your portfolio totals ${money(portfolio.totalValue)} across ${portfolio.holdingsCount} holding(s) (${portfolio.shareOfAssetsPct.toFixed(1)}% of total assets). Top positions: ${topStr}.${glStr}`
          : `You have ${money(portfolio.totalValue)} in brokerage accounts, though individual tickers aren't itemized yet. Open the Stocks page to authorize Plaid holdings access or add positions.`,
      highlights: [
        { label: "Portfolio Total", value: money(portfolio.totalValue) },
        ...(portfolio.totalGainLoss !== null
          ? [
              {
                label: "Unrealized G/L",
                value: `${portfolio.totalGainLoss >= 0 ? "+" : ""}${money(
                  portfolio.totalGainLoss
                )}`,
              },
            ]
          : []),
        { label: "Holdings", value: `${portfolio.holdingsCount}` },
      ],
      links: [{ label: "Open Stocks", href: "/stocks" }],
    };
  }

  // Check if any transaction splits / notes mention a word in the question
  const splitTxHits = state.transactions.filter((tx) => {
    if (tx.date < bounds.startDate || tx.date > bounds.endDate) return false;
    const hay = `${tx.merchant} ${tx.notes} ${getEffectiveSplits(tx).map((s) => s.category).join(" ")}`.toLowerCase();
    return qNorm.length >= 3 && hay.includes(qNorm);
  });
  if (splitTxHits.length > 0) {
    const sum = splitTxHits.reduce((s, t) => s + t.amount, 0);
    return {
      answer: `Found ${splitTxHits.length} matching transaction${splitTxHits.length === 1 ? "" : "s"} in ${bounds.label} totaling ${money(sum)}.`,
      highlights: [{ label: "Matching Total", value: money(sum) }],
      links: [{ label: "Search Transactions", href: `/transactions?merchant=${encodeURIComponent(qNorm)}` }],
    };
  }

  return {
    answer: `Snapshot for ${bounds.label}: Verified deposits ${money(monthSummary.verifiedIncome)}, Money Out ${money(monthSummary.moneyOut)}, Safe to Spend ${money(monthSummary.safeToSpend)}, Total Debt ${moneyShort(finSummary.totalDebt)}. Try asking about a category (e.g. "How much on groceries?"), a merchant, your debt payoff date, or which card to use.`,
    highlights: [
      { label: "Safe to Spend", value: money(monthSummary.safeToSpend) },
      { label: "Total Spent", value: money(breakdown.totalSpent) },
      { label: "Total Debt", value: moneyShort(finSummary.totalDebt) },
    ],
    links: [
      { label: "Transactions", href: "/transactions" },
      { label: "Debts", href: "/debts" },
    ],
  };
}

export function buildFinanceChatContext(
  question: string,
  state: FinanceState,
  activeBounds?: DateRangeBounds,
  referenceDate: Date = new Date()
) {
  const q = question.toLowerCase();
  const baseBounds =
    activeBounds ??
    resolveTimeRangeBounds({ preset: "this_month", customStart: "", customEnd: "" }, referenceDate);
  const bounds = resolveQuestionBounds(q, baseBounds, referenceDate);

  const monthSummary = computeThisMonthSummary(state, bounds, referenceDate);
  const finSummary = computeFinancialSummary(state);
  const breakdown = computeSpendingBreakdown(state.transactions, bounds);
  const topMerchants = computeTopMerchants(state.transactions, bounds, 12);
  const comparisons = computeCategoryComparisons(state.transactions, referenceDate);
  const budgets = computeBudgetProgress(state.budgets, state.transactions, referenceDate);
  const goals = computeGoalProgress(state.goals, referenceDate);
  const recurring = detectRecurringCharges(state.transactions, referenceDate);
  const bills30 = computeThirtyDayBillsTimeline(state, referenceDate);
  const forecast = computeEndOfMonthForecast(state, referenceDate);
  const attention = computeNeedsAttention(state, bounds, referenceDate);
  const optimizer = computeCardOptimizer(state.creditCards, state.budgets, state.transactions);
  const portfolio = computePortfolioSummary(state);

  const extra = state.taxSettings.monthlyExtraDebtBudget;
  const avalanche = simulateDebtPayoff(
    state.creditCards,
    state.autoLoan,
    state.personalDebts,
    "avalanche",
    extra,
    true
  );
  const snowball = simulateDebtPayoff(
    state.creditCards,
    state.autoLoan,
    state.personalDebts,
    "snowball",
    extra,
    true
  );

  const queryTokens = normalizeMerchantKey(question)
    .split(" ")
    .filter((w) => w.length >= 3);

  const inPeriodTxs = state.transactions.filter(
    (t) => t.date >= bounds.startDate && t.date <= bounds.endDate
  );

  const keywordMatchedTxs =
    queryTokens.length > 0
      ? state.transactions.filter((t) => {
          const hay = `${t.merchant} ${t.category} ${t.accountName} ${t.notes}`.toLowerCase();
          return queryTokens.some((tok) => hay.includes(tok));
        })
      : [];

  const relevantTxs = (keywordMatchedTxs.length > 0 ? keywordMatchedTxs : inPeriodTxs)
    .slice(0, 25)
    .map((t) => ({
      date: t.date,
      merchant: t.merchant,
      accountName: t.accountName,
      category: t.category,
      type: t.type,
      amount: t.amount,
      splits: t.splits ?? undefined,
    }));

  return {
    asOfDate: isoDate(referenceDate),
    activePeriod: bounds,
    thisMonthSummary: monthSummary,
    financialOverview: finSummary,
    spendingByCategory: breakdown.items.slice(0, 12),
    categoryComparisonsVs3MoAvg: comparisons.slice(0, 10),
    topMerchants,
    budgets: {
      monthElapsedPct: budgets.monthElapsedPct,
      totalSpent: budgets.totalSpent,
      totalEffectiveBudget: budgets.totalEffectiveBudget,
      items: budgets.items.map((b) => ({
        category: b.category,
        spent: b.spentThisMonth,
        limit: b.effectiveLimit,
        remaining: b.remaining,
        usedPct: b.usedPct,
        status: b.status,
      })),
    },
    debts: {
      creditCards: state.creditCards.map((c) => ({
        name: c.name,
        balance: c.balance,
        creditLimit: c.creditLimit,
        apr: c.apr,
        minPayment: c.minPayment,
        dueDay: c.dueDay,
        utilizationPct:
          c.creditLimit > 0 ? Math.round((c.balance / c.creditLimit) * 1000) / 10 : 0,
        rewards: c.rewards,
      })),
      autoLoan: {
        vehicleName: state.autoLoan.vehicleName,
        balance: state.autoLoan.currentBalance,
        apr: state.autoLoan.apr,
        monthlyPayment: state.autoLoan.monthlyPayment,
        dueDay: state.autoLoan.dueDay,
      },
      personalDebts: state.personalDebts.map((p) => ({
        personName: p.personName,
        direction: p.direction ?? "owed_by_me",
        balance: p.balance,
        originalAmount: p.originalAmount,
        dueNote: p.dueNote,
      })),
      payoffComparison: {
        extraMonthlyBudget: extra,
        avalanche: {
          monthsToDebtFree: avalanche.monthsToDebtFree,
          debtFreeDate: avalanche.debtFreeDateLabel,
          totalInterestPaid: avalanche.totalInterestPaid,
          interestSaved: avalanche.interestSaved,
        },
        snowball: {
          monthsToDebtFree: snowball.monthsToDebtFree,
          debtFreeDate: snowball.debtFreeDateLabel,
          totalInterestPaid: snowball.totalInterestPaid,
        },
        thisMonthAllocations: avalanche.thisMonthAllocations,
      },
    },
    cashbackOptimizer: {
      spendSourceUsed: optimizer.spendSourceUsed,
      estimatedMonthlyCashback: optimizer.estimatedMonthlyCashback,
      estimatedAnnualCashback: optimizer.estimatedAnnualCashback,
      bestCards: optimizer.recommendations.map((r) => ({
        category: r.label,
        monthlySpend: r.monthlySpend,
        bestCard: r.bestCard?.name ?? null,
        ratePct: r.rewardRatePct,
      })),
    },
    recurringCharges: {
      totalMonthly: recurring.totalMonthly,
      totalAnnual: recurring.totalAnnual,
      flags: recurring.flags,
      items: recurring.items.slice(0, 12),
    },
    upcomingBillsNext30Days: bills30,
    endOfMonthForecast: forecast,
    needsAttention: attention,
    savingsGoals: goals.map((g) => ({
      name: g.name,
      currentAmount: g.currentAmount,
      targetAmount: g.targetAmount,
      monthlyContribution: g.monthlyContribution,
      projectedDate: g.projectedDateLabel,
      onTrack: g.onTrack,
    })),
    accounts: state.bankAccounts.map((a) => ({
      name: a.name,
      institution: a.institution,
      type: a.accountType,
      balance: a.balance,
      isLiquid: a.isLiquid,
    })),
    portfolio: {
      totalValue: portfolio.totalValue,
      itemizedValue: portfolio.itemizedValue,
      unitemizedAccountValue: portfolio.unitemizedAccountValue,
      totalGainLoss: portfolio.totalGainLoss,
      totalGainLossPct: portfolio.totalGainLossPct,
      investedValue: portfolio.investedValue,
      cashValue: portfolio.cashValue,
      shareOfAssetsPct: portfolio.shareOfAssetsPct,
      estimatedAnnualDividends: portfolio.estimatedAnnualDividends,
      topHoldings: portfolio.holdings.slice(0, 12).map((h) => ({
        ticker: h.ticker,
        name: h.name,
        accountName: h.accountName,
        type: h.securityType,
        quantity: h.quantity,
        price: h.price,
        value: h.value,
        weightPct: h.weightPct,
        gainLoss: h.gainLoss,
        gainLossPct: h.gainLossPct,
      })),
      allocationByType: portfolio.allocationByType,
      alerts: portfolio.alerts,
    },
    paycheckEstimate: {
      grossAnnual: state.taxSettings.grossAnnual,
      netMonthlyEstimate: state.paycheck.netMonthly,
      payFrequency: state.taxSettings.payFrequency,
    },
    relevantTransactions: relevantTxs,
  };
}
