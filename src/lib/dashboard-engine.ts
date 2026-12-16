import type { FinanceState, Transaction } from "./types.ts";
import { isPaymentCategory, isTransferCategory, normalizeLegacyCategory } from "./categories.ts";
import { reconcileInternalTransfers } from "./cashflow-separation.ts";
import {
  computeSpendingBreakdown,
  getEffectiveSplits,
  normalizeMerchantKey,
  resolveTimeRangeBounds,
} from "./spending-engine.ts";
import type { DateRangeBounds } from "./spending-engine.ts";
import { detectFeeCharges } from "./insights-engine.ts";

export interface ThisMonthSummary {
  moneyIn: number;
  verifiedIncome: number;
  directDepositTotal: number;
  directDepositCount: number;
  lastDirectDepositDate: string | null;
  lastDirectDepositAmount: number | null;
  estimatedPaycheckNetMonthly: number;
  moneyOut: number;
  expenseOut: number;
  cardPaymentsPaid: number;
  iouPaymentsPaid: number;
  nonCardDebtPaymentsPaid: number;
  transfersMoved: number;
  net: number;
  totalMinimumDebtPayments: number;
  remainingDebtMinimums: number;
  totalBudgets: number;
  remainingBudgets: number;
  safeToSpend: number;
}

export interface UpcomingBillItem {
  id: string;
  name: string;
  dueDate: string;
  daysUntilDue: number;
  amount: number;
  kind: "card" | "auto";
  href: string;
}

export interface AttentionItem {
  id: string;
  severity: "danger" | "warning" | "neutral";
  category: "uncategorized" | "unusual" | "due_soon" | "near_limit" | "fee";
  title: string;
  detail: string;
  href: string;
}

export interface CashFlowDayPoint {
  day: number;
  date: string;
  label: string;
  actualNet: number | null;
  projectedNet: number;
  events: string[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function nextDueDateForDay(dueDay: number, referenceDate: Date): { dueDate: string; daysUntil: number } {
  const ref = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const clampedThisMonth = Math.min(
    dueDay,
    new Date(ref.getFullYear(), ref.getMonth() + 1, 0).getDate()
  );
  let candidate = new Date(ref.getFullYear(), ref.getMonth(), clampedThisMonth);
  if (candidate < ref) {
    const nextMonthDays = new Date(ref.getFullYear(), ref.getMonth() + 2, 0).getDate();
    candidate = new Date(ref.getFullYear(), ref.getMonth() + 1, Math.min(dueDay, nextMonthDays));
  }
  const daysUntil = Math.round((candidate.getTime() - ref.getTime()) / (24 * 3600 * 1000));
  return { dueDate: isoDate(candidate), daysUntil };
}

export function computeUpcomingBills(
  state: FinanceState,
  withinDays = 30,
  referenceDate: Date = new Date()
): UpcomingBillItem[] {
  const bills: UpcomingBillItem[] = [];

  for (const card of state.creditCards) {
    if (card.balance <= 0 || card.minPayment <= 0) continue;
    const { dueDate, daysUntil } = nextDueDateForDay(card.dueDay, referenceDate);
    if (daysUntil <= withinDays) {
      bills.push({
        id: `card-${card.id}`,
        name: card.name,
        dueDate,
        daysUntilDue: daysUntil,
        amount: round2(Math.min(card.balance, card.minPayment)),
        kind: "card",
        href: "/debts",
      });
    }
  }

  if (state.autoLoan.currentBalance > 0 && state.autoLoan.monthlyPayment > 0) {
    const { dueDate, daysUntil } = nextDueDateForDay(state.autoLoan.dueDay, referenceDate);
    if (daysUntil <= withinDays) {
      bills.push({
        id: `auto-${state.autoLoan.id}`,
        name: state.autoLoan.vehicleName || "Auto Loan",
        dueDate,
        daysUntilDue: daysUntil,
        amount: round2(Math.min(state.autoLoan.currentBalance, state.autoLoan.monthlyPayment)),
        kind: "auto",
        href: "/debts",
      });
    }
  }

  return bills.sort((a, b) => a.daysUntilDue - b.daysUntilDue);
}

const DIRECT_DEPOSIT_KEYWORDS = [
  "direct deposit",
  "payroll",
  "salary",
  "paycheck",
  "wage",
  "ach credit",
  "adp",
  "gusto",
  "paychex",
  "workday",
  "employer",
  "dir dep",
];

export function isDirectDepositTransaction(
  tx: Transaction,
  recurringIncomeKeys?: Set<string>
): boolean {
  if (tx.type !== "income") return false;
  const hay = `${tx.merchant} ${tx.category} ${tx.notes}`.toLowerCase();
  if (DIRECT_DEPOSIT_KEYWORDS.some((kw) => hay.includes(kw))) return true;
  if (recurringIncomeKeys && tx.amount >= 400) {
    const key = normalizeMerchantKey(tx.merchant);
    if (key && recurringIncomeKeys.has(key)) return true;
  }
  return false;
}

export function getRecurringIncomeKeys(transactions: Transaction[]): Set<string> {
  const byMerchant = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    if (tx.type !== "income" || tx.amount < 400) continue;
    const key = normalizeMerchantKey(tx.merchant);
    if (!key) continue;
    const list = byMerchant.get(key) ?? [];
    list.push(tx);
    byMerchant.set(key, list);
  }
  const recurringKeys = new Set<string>();
  for (const [key, list] of byMerchant.entries()) {
    const distinctDates = new Set(list.map((t) => t.date));
    if (distinctDates.size >= 2) {
      recurringKeys.add(key);
    }
  }
  return recurringKeys;
}

function isCreditCardPaymentTx(
  tx: Transaction,
  state: FinanceState,
  cardPayEvents: Array<{ date: string; amount: number }>
): boolean {
  const catLower = tx.category.trim().toLowerCase();
  if (catLower === "credit card payment") return true;
  if (catLower === "iou payment" || catLower === "auto loan") return false;
  if (tx.type !== "payment") return false;
  const cardIds = new Set(state.creditCards.map((c) => c.id));
  const cardNames = new Set(state.creditCards.map((c) => c.name.trim().toLowerCase()));
  if (
    (tx.cardId != null && cardIds.has(tx.cardId)) ||
    cardNames.has(tx.accountName.trim().toLowerCase())
  ) {
    return true;
  }
  const m = `${tx.merchant} ${tx.notes}`.toLowerCase();
  if (
    m.includes("credit crd") ||
    m.includes("credit card") ||
    m.includes("card payment") ||
    m.includes("card autopay") ||
    m.includes("thank you") ||
    Array.from(cardNames).some((cn) => cn.length >= 4 && m.includes(cn))
  ) {
    return true;
  }

  // Matches a credit-card-side payment leg within +/- 4 days and $0.01
  const txMs = new Date(`${tx.date}T12:00:00`).getTime();
  if (
    cardPayEvents.some((ev) => {
      if (Math.abs(ev.amount - tx.amount) > 0.02) return false;
      const evMs = new Date(`${ev.date}T12:00:00`).getTime();
      return Math.abs(evMs - txMs) <= 4 * 24 * 3600 * 1000;
    })
  ) {
    return true;
  }

  const isExplicitNonCard =
    /\bauto\b/.test(m) ||
    m.includes("car loan") ||
    m.includes("personal") ||
    (state.autoLoan.lender && m.includes(state.autoLoan.lender.toLowerCase()));
  if (isExplicitNonCard) return false;

  return false;
}

export function computeThisMonthSummary(
  state: FinanceState,
  bounds?: DateRangeBounds,
  referenceDate: Date = new Date()
): ThisMonthSummary {
  const activeBounds =
    bounds ??
    resolveTimeRangeBounds({ preset: "this_month", customStart: "", customEnd: "" }, referenceDate);

  const reconciled = reconcileInternalTransfers(
    state.transactions,
    state.bankAccounts,
    state.creditCards
  );
  const txs = reconciled.reconciledTransactions;
  const pairedOutflowIds = new Set(reconciled.pairs.map((p) => p.outflowId));
  const pairedInflowIds = new Set(reconciled.pairs.map((p) => p.inflowId));

  const recurringIncomeKeys = getRecurringIncomeKeys(txs);

  const cardIds = new Set(state.creditCards.map((c) => c.id));
  const cardNames = new Set(state.creditCards.map((c) => c.name.trim().toLowerCase()));
  const cardPayEvents = txs
    .filter(
      (t) =>
        t.type === "payment" &&
        ((t.cardId != null && cardIds.has(t.cardId)) ||
          cardNames.has(t.accountName.trim().toLowerCase()))
    )
    .map((t) => ({ date: t.date, amount: t.amount }));

  let moneyIn = 0;
  let directDepositTotal = 0;
  let directDepositCount = 0;
  let expenseOut = 0;
  let cardPaymentsPaid = 0;
  let iouPaymentsPaid = 0;
  let nonCardDebtPaymentsPaid = 0;
  let transfersMoved = 0;
  const seenCardPayKeys: Array<{ date: string; amount: number; fromCard: boolean }> = [];

  let lastDirectDepositDate: string | null = null;
  let lastDirectDepositAmount: number | null = null;

  for (const tx of txs) {
    if (tx.type === "income" && isDirectDepositTransaction(tx, recurringIncomeKeys)) {
      if (!lastDirectDepositDate || tx.date > lastDirectDepositDate) {
        lastDirectDepositDate = tx.date;
        lastDirectDepositAmount = round2(tx.amount);
      }
    }
    if (tx.date < activeBounds.startDate || tx.date > activeBounds.endDate) continue;
    if (tx.type === "transfer" || isTransferCategory(tx.category)) {
      // Count paired transfers once (via outflow leg) and any unpaired single-leg transfer once
      if (!pairedInflowIds.has(tx.id) || !pairedOutflowIds.has(tx.id)) {
        if (!pairedInflowIds.has(tx.id)) {
          transfersMoved += tx.amount;
        }
      }
      continue;
    }
    if (tx.type === "income") {
      moneyIn += tx.amount;
      if (isDirectDepositTransaction(tx, recurringIncomeKeys)) {
        directDepositTotal += tx.amount;
        directDepositCount++;
      }
    } else if (
      tx.type === "payment" ||
      tx.category === "Credit Card Payment" ||
      tx.category === "IOU Payment"
    ) {
      if (isCreditCardPaymentTx(tx, state, cardPayEvents)) {
        const onCard =
          (tx.cardId != null && cardIds.has(tx.cardId)) ||
          cardNames.has(tx.accountName.trim().toLowerCase());
        // Deduplicate paired checking outflow + card payoff credit for the same card payment
        const txMs = new Date(`${tx.date}T12:00:00`).getTime();
        const isPairDup = seenCardPayKeys.some((prev) => {
          if (prev.fromCard === onCard) return false;
          if (Math.abs(prev.amount - tx.amount) > 0.02) return false;
          const prevMs = new Date(`${prev.date}T12:00:00`).getTime();
          return Math.abs(prevMs - txMs) <= 4 * 24 * 3600 * 1000;
        });
        if (!isPairDup) {
          cardPaymentsPaid += tx.amount;
          seenCardPayKeys.push({ date: tx.date, amount: tx.amount, fromCard: onCard });
        }
      } else {
        nonCardDebtPaymentsPaid += tx.amount;
        if (normalizeLegacyCategory(tx.category, { merchant: tx.merchant, txType: "payment" }) === "IOU Payment") {
          iouPaymentsPaid += tx.amount;
        }
      }
    } else if (tx.type === "expense") {
      expenseOut += tx.amount;
    }
  }

  expenseOut = round2(expenseOut);
  cardPaymentsPaid = round2(cardPaymentsPaid);
  iouPaymentsPaid = round2(iouPaymentsPaid);
  nonCardDebtPaymentsPaid = round2(nonCardDebtPaymentsPaid);
  transfersMoved = round2(transfersMoved);
  const debtPaymentsPaid = round2(cardPaymentsPaid + nonCardDebtPaymentsPaid);
  // Card balance payoffs settle previously/currently recorded card expenses, so exclude them from Money Out
  const moneyOut = round2(expenseOut + nonCardDebtPaymentsPaid);
  moneyIn = round2(moneyIn);
  directDepositTotal = round2(directDepositTotal);
  const net = round2(moneyIn - moneyOut);

  const cardMins = state.creditCards.reduce(
    (s, c) => s + (c.balance > 0 ? Math.min(c.balance, c.minPayment) : 0),
    0
  );
  const autoMin =
    state.autoLoan.currentBalance > 0
      ? Math.min(state.autoLoan.currentBalance, state.autoLoan.monthlyPayment)
      : 0;
  const totalMinimumDebtPayments = round2(cardMins + autoMin);
  const remainingDebtMinimums = round2(Math.max(0, totalMinimumDebtPayments - debtPaymentsPaid));

  const breakdown = computeSpendingBreakdown(txs, activeBounds);
  const spentByCategory = new Map<string, number>();
  for (const item of breakdown.items) {
    spentByCategory.set(item.category, item.amount);
  }

  const spendingBudgets = state.budgets.filter((b) => !isPaymentCategory(b.category));
  const totalBudgets = round2(spendingBudgets.reduce((s, b) => s + b.monthlyLimit, 0));
  const remainingBudgets = round2(
    spendingBudgets.reduce((s, b) => {
      const spent = spentByCategory.get(b.category) ?? 0;
      return s + Math.max(0, b.monthlyLimit - spent);
    }, 0)
  );

  // Do not assume salary income; rely strictly on verified inflows/deposits in the period
  const verifiedIncome = moneyIn;
  const safeToSpend = round2(
    verifiedIncome - moneyOut - remainingDebtMinimums - remainingBudgets
  );

  return {
    moneyIn,
    verifiedIncome,
    directDepositTotal,
    directDepositCount,
    lastDirectDepositDate,
    lastDirectDepositAmount,
    estimatedPaycheckNetMonthly: round2(state.paycheck.netMonthly),
    moneyOut,
    expenseOut,
    cardPaymentsPaid,
    iouPaymentsPaid,
    nonCardDebtPaymentsPaid,
    transfersMoved,
    net,
    totalMinimumDebtPayments,
    remainingDebtMinimums,
    totalBudgets,
    remainingBudgets,
    safeToSpend,
  };
}

export function detectUnusualCharges(
  transactions: Transaction[],
  bounds: DateRangeBounds
): Array<{ tx: Transaction; typicalAvg: number; ratio: number }> {
  const historyByMerchant = new Map<string, number[]>();
  for (const tx of transactions) {
    if (tx.type !== "expense") continue;
    const key = normalizeMerchantKey(tx.merchant);
    if (!key) continue;
    const list = historyByMerchant.get(key) ?? [];
    list.push(tx.amount);
    historyByMerchant.set(key, list);
  }

  const flagged: Array<{ tx: Transaction; typicalAvg: number; ratio: number }> = [];
  for (const tx of transactions) {
    if (tx.type !== "expense") continue;
    if (tx.date < bounds.startDate || tx.date > bounds.endDate) continue;
    const key = normalizeMerchantKey(tx.merchant);
    const amounts = historyByMerchant.get(key) ?? [];
    if (amounts.length < 2) continue;
    const otherAmounts = amounts.filter((a, idx) => !(a === tx.amount && idx === amounts.indexOf(tx.amount)));
    const avg =
      otherAmounts.length > 0
        ? otherAmounts.reduce((s, a) => s + a, 0) / otherAmounts.length
        : amounts.reduce((s, a) => s + a, 0) / amounts.length;
    if (avg > 5 && tx.amount >= avg * 2.5) {
      flagged.push({
        tx,
        typicalAvg: round2(avg),
        ratio: round2(tx.amount / avg),
      });
    }
  }

  return flagged.sort((a, b) => b.ratio - a.ratio);
}

export function computeNeedsAttention(
  state: FinanceState,
  bounds?: DateRangeBounds,
  referenceDate: Date = new Date()
): AttentionItem[] {
  const activeBounds =
    bounds ??
    resolveTimeRangeBounds({ preset: "this_month", customStart: "", customEnd: "" }, referenceDate);
  const items: AttentionItem[] = [];

  // 1. Uncategorized transactions in range
  const uncategorized = state.transactions.filter((tx) => {
    if (tx.type !== "expense") return false;
    if (tx.date < activeBounds.startDate || tx.date > activeBounds.endDate) return false;
    const splits = getEffectiveSplits(tx);
    return splits.some((s) => s.category === "Uncategorized" || s.category === "Other");
  });

  if (uncategorized.length > 0) {
    const total = round2(uncategorized.reduce((s, t) => s + t.amount, 0));
    items.push({
      id: "uncategorized",
      severity: "warning",
      category: "uncategorized",
      title: `${uncategorized.length} uncategorized charge${uncategorized.length === 1 ? "" : "s"}`,
      detail: `$${total.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} needs a category`,
      href: "/transactions?category=Uncategorized",
    });
  }

  // 2. Unusual charges (>= 2.5x typical merchant spend)
  const unusual = detectUnusualCharges(state.transactions, activeBounds);
  for (const u of unusual.slice(0, 2)) {
    items.push({
      id: `unusual-${u.tx.id}`,
      severity: "danger",
      category: "unusual",
      title: `Unusual charge at ${u.tx.merchant}`,
      detail: `$${u.tx.amount.toFixed(2)} (${u.ratio.toFixed(1)}x typical $${u.typicalAvg.toFixed(2)})`,
      href: `/transactions?merchant=${encodeURIComponent(normalizeMerchantKey(u.tx.merchant))}`,
    });
  }

  // 3. Bills due in 7 days
  const dueSoon = computeUpcomingBills(state, 7, referenceDate);
  for (const bill of dueSoon) {
    items.push({
      id: `due-${bill.id}`,
      severity: bill.daysUntilDue <= 2 ? "danger" : "warning",
      category: "due_soon",
      title: `${bill.name} due ${bill.daysUntilDue === 0 ? "today" : `in ${bill.daysUntilDue}d`}`,
      detail: `Minimum $${bill.amount.toFixed(2)} on ${bill.dueDate}`,
      href: bill.href,
    });
  }

  // 4. Fees detected in period (late, overdraft, foreign transaction)
  const fees = detectFeeCharges(state.transactions, activeBounds);
  for (const f of fees.slice(0, 2)) {
    items.push({
      id: `fee-${f.tx.id}`,
      severity: "danger",
      category: "fee",
      title: `${f.label}: ${f.tx.merchant}`,
      detail: `$${f.tx.amount.toFixed(2)} on ${f.tx.date} (${f.tx.accountName})`,
      href: `/transactions?merchant=${encodeURIComponent(normalizeMerchantKey(f.tx.merchant))}`,
    });
  }

  // 5. Credit cards near their limit (>= 75% utilization)
  for (const card of state.creditCards) {
    if (card.creditLimit <= 0) continue;
    const util = (card.balance / card.creditLimit) * 100;
    if (util >= 75) {
      items.push({
        id: `limit-${card.id}`,
        severity: util >= 90 ? "danger" : "warning",
        category: "near_limit",
        title: `${card.name} at ${util.toFixed(0)}% of limit`,
        detail: `$${card.balance.toLocaleString()} of $${card.creditLimit.toLocaleString()} limit`,
        href: "/debts",
      });
    }
  }

  const dismissed = new Set(state.dismissedAlertIds ?? []);
  return items.filter((item) => !dismissed.has(item.id));
}

export function computeMonthlyCashFlowSeries(
  state: FinanceState,
  referenceDate: Date = new Date()
): CashFlowDayPoint[] {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayDay = referenceDate.getDate();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;

  const dailyNet = new Map<number, number>();
  const dailyEvents = new Map<number, string[]>();

  const reconciledTxs = reconcileInternalTransfers(
    state.transactions,
    state.bankAccounts,
    state.creditCards
  ).reconciledTransactions;

  const cardIds = new Set(state.creditCards.map((c) => c.id));
  const cardNames = new Set(state.creditCards.map((c) => c.name.trim().toLowerCase()));
  const cardPayEvents = reconciledTxs
    .filter(
      (t) =>
        t.type === "payment" &&
        ((t.cardId != null && cardIds.has(t.cardId)) ||
          cardNames.has(t.accountName.trim().toLowerCase()))
    )
    .map((t) => ({ date: t.date, amount: t.amount }));

  for (const tx of reconciledTxs) {
    if (!tx.date.startsWith(monthPrefix)) continue;
    if (tx.type === "transfer" || isTransferCategory(tx.category)) continue;
    if (isCreditCardPaymentTx(tx, state, cardPayEvents)) continue;
    const day = Number.parseInt(tx.date.slice(8, 10), 10);
    if (Number.isNaN(day) || day < 1 || day > daysInMonth) continue;
    const signed = tx.type === "income" ? tx.amount : -tx.amount;
    dailyNet.set(day, (dailyNet.get(day) ?? 0) + signed);
  }

  // Map upcoming bills inside remaining days of this month
  const upcomingThisMonth = computeUpcomingBills(state, daysInMonth - todayDay, referenceDate);
  const projectedBillsByDay = new Map<number, number>();
  for (const bill of upcomingThisMonth) {
    if (!bill.dueDate.startsWith(monthPrefix)) continue;
    const day = Number.parseInt(bill.dueDate.slice(8, 10), 10);
    if (day > todayDay) {
      projectedBillsByDay.set(day, (projectedBillsByDay.get(day) ?? 0) + bill.amount);
      const evs = dailyEvents.get(day) ?? [];
      evs.push(`${bill.name} (-$${bill.amount.toFixed(0)})`);
      dailyEvents.set(day, evs);
    }
  }

  // Estimate remaining unspent discretionary/essential budgets spread across remaining days
  const summary = computeThisMonthSummary(state, undefined, referenceDate);
  const remainingDays = Math.max(1, daysInMonth - todayDay);
  const dailyBudgetBurn = summary.remainingBudgets / remainingDays;

  const points: CashFlowDayPoint[] = [];
  let runningActual = 0;
  let runningProjected = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${monthPrefix}-${String(d).padStart(2, "0")}`;
    if (d <= todayDay) {
      runningActual = round2(runningActual + (dailyNet.get(d) ?? 0));
      runningProjected = runningActual;
      points.push({
        day: d,
        date: dateStr,
        label: String(d),
        actualNet: runningActual,
        projectedNet: runningProjected,
        events: dailyEvents.get(d) ?? [],
      });
    } else {
      const billOut = projectedBillsByDay.get(d) ?? 0;
      runningProjected = round2(runningProjected - billOut - dailyBudgetBurn);
      points.push({
        day: d,
        date: dateStr,
        label: String(d),
        actualNet: null,
        projectedNet: runningProjected,
        events: dailyEvents.get(d) ?? [],
      });
    }
  }

  return points;
}
