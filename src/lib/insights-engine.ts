import type { Transaction } from "./types.ts";
import { isPaymentCategory } from "./categories.ts";
import {
  computeCategoryComparisons,
  computeSpendingBreakdown,
  computeTopMerchants,
  filterTransactions,
  normalizeMerchantKey,
} from "./spending-engine.ts";
import type { DateRangeBounds } from "./spending-engine.ts";

export type FeeKind = "late" | "overdraft" | "foreign_tx" | "other_fee";

export interface DetectedFee {
  tx: Transaction;
  feeKind: FeeKind;
  label: string;
}

export interface TrendCallout {
  category: string;
  direction: "up" | "down";
  pctChange: number;
  currentMonth: number;
  threeMonthAvg: number;
  text: string;
}

export interface WeeklySummary {
  startDate: string;
  endDate: string;
  totalSpent: number;
  priorWeekSpent: number;
  deltaSpent: number;
  deltaPct: number | null;
  totalIncome: number;
  txCount: number;
  topCategory: string | null;
  topCategoryAmount: number;
  topMerchant: string | null;
  topMerchantAmount: number;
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

export function detectFeeCharges(
  transactions: Transaction[],
  bounds?: DateRangeBounds
): DetectedFee[] {
  const fees: DetectedFee[] = [];

  for (const tx of transactions) {
    if (tx.type !== "expense") continue;
    if (isPaymentCategory(tx.category)) continue;
    if (bounds && (tx.date < bounds.startDate || tx.date > bounds.endDate)) continue;

    const text = `${tx.merchant} ${tx.notes} ${tx.category}`.toLowerCase();
    let feeKind: FeeKind | null = null;
    let label = "Fee";

    if (text.includes("overdraft") || text.includes("nsf") || text.includes("insufficient funds")) {
      feeKind = "overdraft";
      label = "Overdraft / NSF fee";
    } else if (text.includes("late fee") || text.includes("late payment")) {
      feeKind = "late";
      label = "Late fee";
    } else if (
      text.includes("foreign transaction") ||
      text.includes("foreign tx") ||
      text.includes("intl fee") ||
      text.includes("currency conversion")
    ) {
      feeKind = "foreign_tx";
      label = "Foreign transaction fee";
    } else if (
      tx.category === "Fees & Interest" ||
      text.includes("annual fee") ||
      text.includes("monthly maintenance fee") ||
      text.includes("atm fee")
    ) {
      feeKind = "other_fee";
      label = "Account / card fee";
    }

    if (feeKind) {
      fees.push({ tx, feeKind, label });
    }
  }

  return fees.sort((a, b) => b.tx.date.localeCompare(a.tx.date));
}

export function computeTrendCallouts(
  transactions: Transaction[],
  referenceDate: Date = new Date()
): TrendCallout[] {
  const comparisons = computeCategoryComparisons(transactions, referenceDate);
  const callouts: TrendCallout[] = [];

  for (const c of comparisons) {
    if (c.threeMonthAvg < 25 || c.vsThreeMonthAvgPct === null) continue;
    if (Math.abs(c.vsThreeMonthAvgPct) < 15) continue;

    const direction = c.vsThreeMonthAvgPct > 0 ? "up" : "down";
    const absPct = Math.abs(Math.round(c.vsThreeMonthAvgPct));
    const text = `${c.category} ${direction} ${absPct}% vs 3-month average ($${c.currentMonth.toFixed(
      0
    )} vs $${c.threeMonthAvg.toFixed(0)})`;

    callouts.push({
      category: c.category,
      direction,
      pctChange: c.vsThreeMonthAvgPct,
      currentMonth: c.currentMonth,
      threeMonthAvg: c.threeMonthAvg,
      text,
    });
  }

  return callouts.sort((a, b) => Math.abs(b.pctChange) - Math.abs(a.pctChange));
}

export function computeWeeklySummary(
  transactions: Transaction[],
  referenceDate: Date = new Date()
): WeeklySummary {
  const end = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const start = new Date(end);
  start.setDate(start.getDate() - 6);

  const priorEnd = new Date(start);
  priorEnd.setDate(priorEnd.getDate() - 1);
  const priorStart = new Date(priorEnd);
  priorStart.setDate(priorStart.getDate() - 6);

  const curBounds: DateRangeBounds = {
    startDate: isoDate(start),
    endDate: isoDate(end),
    label: "Last 7 days",
  };
  const priorBounds: DateRangeBounds = {
    startDate: isoDate(priorStart),
    endDate: isoDate(priorEnd),
    label: "Prior 7 days",
  };

  const curBreakdown = computeSpendingBreakdown(transactions, curBounds);
  const priorBreakdown = computeSpendingBreakdown(transactions, priorBounds);
  const topMerchants = computeTopMerchants(transactions, curBounds, 1);

  const curIncome = round2(
    filterTransactions(transactions, {
      startDate: curBounds.startDate,
      endDate: curBounds.endDate,
      type: "income",
    }).reduce((s, t) => s + t.amount, 0)
  );

  const txCount = filterTransactions(transactions, {
    startDate: curBounds.startDate,
    endDate: curBounds.endDate,
    type: "expense",
  }).length;

  const deltaSpent = round2(curBreakdown.totalSpent - priorBreakdown.totalSpent);
  const deltaPct =
    priorBreakdown.totalSpent > 0
      ? round2(((curBreakdown.totalSpent - priorBreakdown.totalSpent) / priorBreakdown.totalSpent) * 100)
      : null;

  return {
    startDate: curBounds.startDate,
    endDate: curBounds.endDate,
    totalSpent: curBreakdown.totalSpent,
    priorWeekSpent: priorBreakdown.totalSpent,
    deltaSpent,
    deltaPct,
    totalIncome: curIncome,
    txCount,
    topCategory: curBreakdown.items[0]?.category ?? null,
    topCategoryAmount: curBreakdown.items[0]?.amount ?? 0,
    topMerchant: topMerchants[0]?.displayName ?? null,
    topMerchantAmount: topMerchants[0]?.amount ?? 0,
  };
}

export function formatMerchantLink(merchant: string): string {
  return `/transactions?merchant=${encodeURIComponent(normalizeMerchantKey(merchant))}`;
}
