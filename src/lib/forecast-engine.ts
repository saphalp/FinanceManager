import type { FinanceState } from "./types.ts";
import { isPaymentCategory } from "./categories.ts";
import { computeFinancialSummary } from "./finance-engine.ts";
import { computeUpcomingBills, getRecurringIncomeKeys, isDirectDepositTransaction } from "./dashboard-engine.ts";
import { detectRecurringCharges } from "./recurring-engine.ts";
import { normalizeMerchantKey } from "./spending-engine.ts";

export interface TimelineBillItem {
  id: string;
  name: string;
  date: string;
  daysUntilDue: number;
  amount: number;
  kind: "Card" | "Auto" | "Recurring";
  href: string;
  cumulativeOutflow: number;
}

export interface EndOfMonthForecast {
  currentLiquidCash: number;
  expectedRemainingIncome: number;
  upcomingBillsBeforeMonthEnd: number;
  dailyAvgVariableSpend: number;
  projectedVariableSpend: number;
  projectedEndOfMonthBalance: number;
  projectedNetChange: number;
  remainingDaysInMonth: number;
}

export interface NetWorthPoint {
  month: string;
  totalAssets: number;
  totalDebt: number;
  netWorth: number;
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

export function computeThirtyDayBillsTimeline(
  state: FinanceState,
  referenceDate: Date = new Date()
): TimelineBillItem[] {
  const ref = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const refIso = isoDate(ref);
  const endDate = new Date(ref);
  endDate.setDate(endDate.getDate() + 30);
  const endIso = isoDate(endDate);

  const rawItems: Array<Omit<TimelineBillItem, "cumulativeOutflow">> = [];

  // 1. Scheduled debt minimums (cards & auto)
  const debtBills = computeUpcomingBills(state, 30, ref);
  for (const b of debtBills) {
    rawItems.push({
      id: b.id,
      name: b.name,
      date: b.dueDate,
      daysUntilDue: b.daysUntilDue,
      amount: b.amount,
      kind: b.kind === "card" ? "Card" : "Auto",
      href: b.href,
    });
  }

  // 2. Detected recurring expenses
  const recurring = detectRecurringCharges(state.transactions, ref);
  for (const r of recurring.items) {
    if (isPaymentCategory(r.category) || r.category === "Income") continue;
    let candidate = r.nextExpectedDate;
    const stepDays = r.cadence === "weekly" ? 7 : r.cadence === "annual" ? 365 : 30;
    // Advance stale dates forward by cadence until >= refIso (up to 6 steps)
    let guard = 0;
    while (candidate < refIso && guard < 6) {
      const d = new Date(`${candidate}T00:00:00`);
      d.setDate(d.getDate() + stepDays);
      candidate = isoDate(d);
      guard++;
    }
    if (candidate >= refIso && candidate <= endIso) {
      const daysUntilDue = Math.round(
        (new Date(`${candidate}T00:00:00`).getTime() - ref.getTime()) / (24 * 3600 * 1000)
      );
      rawItems.push({
        id: `rec-${r.merchantKey}`,
        name: r.displayName,
        date: candidate,
        daysUntilDue,
        amount: r.latestAmount,
        kind: "Recurring",
        href: `/transactions?merchant=${encodeURIComponent(r.merchantKey)}`,
      });
    }
  }

  rawItems.sort((a, b) => a.daysUntilDue - b.daysUntilDue || a.name.localeCompare(b.name));

  let running = 0;
  return rawItems.map((it) => {
    running = round2(running + it.amount);
    return { ...it, cumulativeOutflow: running };
  });
}

export function computeEndOfMonthForecast(
  state: FinanceState,
  referenceDate: Date = new Date()
): EndOfMonthForecast {
  const ref = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const year = ref.getFullYear();
  const month = ref.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const remainingDaysInMonth = Math.max(0, daysInMonth - ref.getDate());
  const monthEndIso = isoDate(new Date(year, month, daysInMonth));

  const summary = computeFinancialSummary(state);
  const currentLiquidCash = summary.liquidCash;

  // Only project remaining paychecks if recurring direct deposits are verified in transaction history
  const recurringIncomeKeys = getRecurringIncomeKeys(state.transactions);
  const refIsoDate = isoDate(ref);
  let expectedRemainingIncome = 0;

  const ddByMerchant = new Map<string, Array<{ date: string; amount: number }>>();
  for (const tx of state.transactions) {
    if (tx.date > refIsoDate) continue;
    if (!isDirectDepositTransaction(tx, recurringIncomeKeys)) continue;
    const key = normalizeMerchantKey(tx.merchant) || tx.merchant.toLowerCase();
    const list = ddByMerchant.get(key) ?? [];
    list.push({ date: tx.date, amount: tx.amount });
    ddByMerchant.set(key, list);
  }

  for (const list of ddByMerchant.values()) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    if (sorted.length < 2) continue;
    const intervals: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const diff = Math.round(
        (new Date(`${sorted[i].date}T00:00:00`).getTime() -
          new Date(`${sorted[i - 1].date}T00:00:00`).getTime()) /
          (24 * 3600 * 1000)
      );
      if (diff > 0) intervals.push(diff);
    }
    if (intervals.length === 0) continue;
    const lastInterval = intervals[intervals.length - 1];
    if (lastInterval < 5 || lastInterval > 35) continue;

    const latest = sorted[sorted.length - 1];
    const nextDate = new Date(`${latest.date}T00:00:00`);
    nextDate.setDate(nextDate.getDate() + lastInterval);
    let nextIso = isoDate(nextDate);
    let guard = 0;
    while (nextIso <= monthEndIso && guard < 4) {
      if (nextIso > refIsoDate) {
        expectedRemainingIncome += latest.amount;
      }
      nextDate.setDate(nextDate.getDate() + lastInterval);
      nextIso = isoDate(nextDate);
      guard++;
    }
  }
  expectedRemainingIncome = round2(expectedRemainingIncome);

  // Upcoming bills before month-end (after today, <= monthEndIso)
  const timeline = computeThirtyDayBillsTimeline(state, ref);
  const upcomingBillsBeforeMonthEnd = round2(
    timeline
      .filter((b) => b.daysUntilDue > 0 && b.date <= monthEndIso)
      .reduce((s, b) => s + b.amount, 0)
  );

  // Average daily variable spend (last 30 days excluding recurring merchants)
  const recurring = detectRecurringCharges(state.transactions, ref);
  const recurringKeys = new Set(recurring.items.map((r) => r.merchantKey));

  const lookbackStart = new Date(ref);
  lookbackStart.setDate(lookbackStart.getDate() - 29);
  const lookbackIso = isoDate(lookbackStart);
  const refIso = isoDate(ref);

  const variableSpend30d = state.transactions
    .filter((t) => {
      if (t.type !== "expense") return false;
      if (t.date < lookbackIso || t.date > refIso) return false;
      const key = normalizeMerchantKey(t.merchant);
      return !recurringKeys.has(key);
    })
    .reduce((s, t) => s + t.amount, 0);

  const dailyAvgVariableSpend = round2(variableSpend30d / 30);
  const projectedVariableSpend = round2(dailyAvgVariableSpend * remainingDaysInMonth);

  const projectedEndOfMonthBalance = round2(
    currentLiquidCash +
      expectedRemainingIncome -
      upcomingBillsBeforeMonthEnd -
      projectedVariableSpend
  );
  const projectedNetChange = round2(projectedEndOfMonthBalance - currentLiquidCash);

  return {
    currentLiquidCash,
    expectedRemainingIncome,
    upcomingBillsBeforeMonthEnd,
    dailyAvgVariableSpend,
    projectedVariableSpend,
    projectedEndOfMonthBalance,
    projectedNetChange,
    remainingDaysInMonth,
  };
}

export function computeNetWorthSeries(
  state: FinanceState,
  referenceDate: Date = new Date()
): NetWorthPoint[] {
  const currentMonthLabel = referenceDate.toLocaleDateString("en-US", {
    month: "short",
    year: "2-digit",
  });
  const formattedLabel = currentMonthLabel.replace(" ", " '");
  const summary = computeFinancialSummary(state);

  const points: NetWorthPoint[] = state.snapshots.map((s) => ({
    month: s.month,
    totalAssets: s.totalAssets,
    totalDebt: s.totalDebt,
    netWorth: s.netWorth,
  }));

  const livePoint: NetWorthPoint = {
    month: formattedLabel,
    totalAssets: summary.totalAssets,
    totalDebt: summary.totalDebt,
    netWorth: summary.netWorth,
  };

  const existingIdx = points.findIndex((p) => p.month === formattedLabel);
  if (existingIdx >= 0) {
    points[existingIdx] = livePoint;
  } else {
    points.push(livePoint);
  }

  return points.slice(-6);
}
