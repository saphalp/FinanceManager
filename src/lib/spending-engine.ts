import type {
  CategoryRule,
  TimeRangeSelection,
  Transaction,
  TransactionSplit,
} from "./types.ts";
import {
  inferCategoryFromMerchant,
  isPaymentCategory,
  normalizeLegacyCategory,
} from "./categories.ts";

export interface DateRangeBounds {
  startDate: string;
  endDate: string;
  label: string;
}

export interface TransactionFilters {
  startDate?: string;
  endDate?: string;
  accountName?: string;
  accountId?: number | null;
  cardId?: number | null;
  category?: string;
  type?: "all" | "expense" | "income" | "payment" | "transfer";
  minAmount?: number | null;
  maxAmount?: number | null;
  merchantQuery?: string;
}

export interface CategorySpendItem {
  category: string;
  amount: number;
  sharePct: number;
  txCount: number;
}

export interface MerchantSpendItem {
  merchantKey: string;
  displayName: string;
  amount: number;
  txCount: number;
  primaryCategory: string;
}

export interface CategoryComparisonItem {
  category: string;
  isPayment?: boolean;
  currentMonth: number;
  lastMonth: number;
  threeMonthAvg: number;
  vsLastMonthDelta: number;
  vsLastMonthPct: number | null;
  vsThreeMonthAvgDelta: number;
  vsThreeMonthAvgPct: number | null;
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

export function resolveTimeRangeBounds(
  selection: TimeRangeSelection,
  referenceDate: Date = new Date()
): DateRangeBounds {
  const ref = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  if (selection.preset === "this_month") {
    const start = new Date(ref.getFullYear(), ref.getMonth(), 1);
    const end = new Date(ref.getFullYear(), ref.getMonth() + 1, 0);
    return {
      startDate: isoDate(start),
      endDate: isoDate(end),
      label: ref.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
    };
  }

  if (selection.preset === "last_30_days") {
    const start = new Date(ref);
    start.setDate(start.getDate() - 29);
    return {
      startDate: isoDate(start),
      endDate: isoDate(ref),
      label: "Last 30 days",
    };
  }

  if (selection.preset === "ytd") {
    const start = new Date(ref.getFullYear(), 0, 1);
    return {
      startDate: isoDate(start),
      endDate: isoDate(ref),
      label: `YTD ${ref.getFullYear()}`,
    };
  }

  const startDate = selection.customStart || isoDate(new Date(ref.getFullYear(), ref.getMonth(), 1));
  const endDate = selection.customEnd || isoDate(ref);
  return {
    startDate: startDate <= endDate ? startDate : endDate,
    endDate: startDate <= endDate ? endDate : startDate,
    label: `${startDate} to ${endDate}`,
  };
}

export function normalizeMerchantKey(merchant: string): string {
  return merchant
    .toLowerCase()
    .replace(/#\d+/g, "")
    .replace(/\b\d{4,}\b/g, "")
    .replace(/[^a-z\s&']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractRulePattern(merchant: string): string {
  const cleaned = normalizeMerchantKey(merchant);
  if (!cleaned) return merchant.trim();
  const words = cleaned.split(" ").filter((w) => w.length > 1);
  // Keep first 1-2 meaningful tokens (e.g. "shell", "rouses market", "amazon")
  return words.slice(0, 2).join(" ") || cleaned;
}

export function applyCategoryRules(
  merchant: string,
  fallbackCategory: string,
  rules: CategoryRule[]
): string {
  const normMerchant = normalizeMerchantKey(merchant);
  const rawLower = merchant.toLowerCase();

  // Sort longest pattern first so more specific rules take priority
  const sorted = [...rules].sort(
    (a, b) => b.merchantPattern.length - a.merchantPattern.length
  );

  for (const rule of sorted) {
    const pattern = rule.merchantPattern.toLowerCase().trim();
    if (!pattern) continue;
    if (normMerchant.includes(pattern) || rawLower.includes(pattern)) {
      return rule.category;
    }
  }

  if (fallbackCategory && fallbackCategory !== "Other" && fallbackCategory !== "Uncategorized") {
    return fallbackCategory;
  }

  return guessKeywordCategory(merchant);
}

export function guessKeywordCategory(merchant: string): string {
  return inferCategoryFromMerchant(merchant);
}

export function getEffectiveSplits(tx: Transaction): TransactionSplit[] {
  if (tx.splits && tx.splits.length > 0) {
    return tx.splits;
  }
  return [{ category: tx.category || "Uncategorized", amount: tx.amount }];
}

export function filterTransactions(
  transactions: Transaction[],
  filters: TransactionFilters
): Transaction[] {
  const q = (filters.merchantQuery ?? "").trim().toLowerCase();

  return transactions.filter((tx) => {
    if (filters.startDate && tx.date < filters.startDate) return false;
    if (filters.endDate && tx.date > filters.endDate) return false;
    if (filters.accountName && filters.accountName !== "all") {
      const nameMatch = tx.accountName === filters.accountName;
      const cardMatch = filters.cardId != null && tx.cardId === filters.cardId;
      const bankMatch = filters.accountId != null && tx.accountId === filters.accountId;
      if (!nameMatch && !cardMatch && !bankMatch) {
        return false;
      }
    }
    if (filters.type && filters.type !== "all" && tx.type !== filters.type) {
      return false;
    }
    if (filters.category && filters.category !== "all") {
      const splits = getEffectiveSplits(tx);
      if (!splits.some((s) => s.category === filters.category)) return false;
    }
    if (
      filters.minAmount !== undefined &&
      filters.minAmount !== null &&
      tx.amount < filters.minAmount
    ) {
      return false;
    }
    if (
      filters.maxAmount !== undefined &&
      filters.maxAmount !== null &&
      tx.amount > filters.maxAmount
    ) {
      return false;
    }
    if (q) {
      const splitsText = getEffectiveSplits(tx)
        .map((s) => s.category.toLowerCase())
        .join(" ");
      const hit =
        tx.merchant.toLowerCase().includes(q) ||
        tx.notes.toLowerCase().includes(q) ||
        tx.accountName.toLowerCase().includes(q) ||
        splitsText.includes(q);
      if (!hit) return false;
    }
    return true;
  });
}

export function computeSpendingBreakdown(
  transactions: Transaction[],
  bounds: DateRangeBounds,
  allowedCategories?: string[]
): { totalSpent: number; items: CategorySpendItem[] } {
  const expenses = filterTransactions(transactions, {
    startDate: bounds.startDate,
    endDate: bounds.endDate,
    type: "expense",
  });

  const allowedMap = allowedCategories
    ? new Map<string, string>(allowedCategories.map((c) => [c.trim().toLowerCase(), c]))
    : null;
  const totals = new Map<string, { amount: number; txCount: number }>();
  let totalSpent = 0;

  for (const tx of expenses) {
    for (const split of getEffectiveSplits(tx)) {
      const catKey = allowedMap
        ? allowedMap.get(split.category.trim().toLowerCase())
        : split.category;
      if (!catKey) continue;
      const prev = totals.get(catKey) ?? { amount: 0, txCount: 0 };
      totals.set(catKey, {
        amount: prev.amount + split.amount,
        txCount: prev.txCount + 1,
      });
      totalSpent += split.amount;
    }
  }

  totalSpent = round2(totalSpent);

  const items: CategorySpendItem[] = Array.from(totals.entries())
    .map(([category, data]) => ({
      category,
      amount: round2(data.amount),
      sharePct: totalSpent > 0 ? round2((data.amount / totalSpent) * 100) : 0,
      txCount: data.txCount,
    }))
    .sort((a, b) => b.amount - a.amount);

  return { totalSpent, items };
}

export function computeTopMerchants(
  transactions: Transaction[],
  bounds: DateRangeBounds,
  limit = 10
): MerchantSpendItem[] {
  const expenses = filterTransactions(transactions, {
    startDate: bounds.startDate,
    endDate: bounds.endDate,
    type: "expense",
  });

  const map = new Map<
    string,
    { displayName: string; amount: number; txCount: number; catCounts: Map<string, number> }
  >();

  for (const tx of expenses) {
    const key = normalizeMerchantKey(tx.merchant) || tx.merchant.toLowerCase();
    const existing = map.get(key) ?? {
      displayName: tx.merchant,
      amount: 0,
      txCount: 0,
      catCounts: new Map<string, number>(),
    };
    existing.amount += tx.amount;
    existing.txCount += 1;
    const cat = tx.splits && tx.splits.length > 0 ? tx.splits[0].category : tx.category;
    existing.catCounts.set(cat, (existing.catCounts.get(cat) ?? 0) + 1);
    map.set(key, existing);
  }

  return Array.from(map.entries())
    .map(([merchantKey, data]) => {
      let primaryCategory = "Other";
      let bestCount = -1;
      for (const [cat, cnt] of data.catCounts.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt;
          primaryCategory = cat;
        }
      }
      return {
        merchantKey,
        displayName: data.displayName,
        amount: round2(data.amount),
        txCount: data.txCount,
        primaryCategory,
      };
    })
    .sort((a, b) => b.amount - a.amount)
    .slice(0, limit);
}

export function computeCategoryComparisons(
  transactions: Transaction[],
  referenceDate: Date = new Date(),
  options?: { includePayments?: boolean; allowedCategories?: string[] }
): CategoryComparisonItem[] {
  const curMonthPrefix = `${referenceDate.getFullYear()}-${String(
    referenceDate.getMonth() + 1
  ).padStart(2, "0")}`;

  const prevMonthPrefixes: string[] = [];
  for (let offset = 1; offset <= 3; offset++) {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - offset, 1);
    prevMonthPrefixes.push(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
    );
  }
  const lastMonthPrefix = prevMonthPrefixes[0];
  const includePayments = Boolean(options?.includePayments);
  const allowedCategories = options?.allowedCategories;
  const allowedMap = allowedCategories
    ? new Map<string, string>(allowedCategories.map((c) => [c.trim().toLowerCase(), c]))
    : null;

  const byCat = new Map<string, { cur: number; m1: number; m2: number; m3: number }>();
  if (allowedCategories) {
    for (const c of allowedCategories) {
      if (!byCat.has(c)) byCat.set(c, { cur: 0, m1: 0, m2: 0, m3: 0 });
    }
  }
  const seenCardPayKeys: Array<{ date: string; amount: number; hasCardId: boolean }> = [];

  for (const tx of transactions) {
    const ym = tx.date.slice(0, 7);
    const isCur = ym === curMonthPrefix;
    const prevIdx = prevMonthPrefixes.indexOf(ym);
    if (!isCur && prevIdx === -1) continue;

    const isPaymentTx = tx.type === "payment" || isPaymentCategory(tx.category);
    if (isPaymentTx) {
      if (!includePayments) continue;
      const rawOrNorm = allowedMap
        ? tx.category
        : normalizeLegacyCategory(tx.category, {
            merchant: tx.merchant,
            isCardAccount: tx.cardId != null,
            txType: "payment",
          });
      const cat = allowedMap ? allowedMap.get(rawOrNorm.trim().toLowerCase()) : rawOrNorm;
      if (!cat) continue;
      if (cat.toLowerCase().includes("credit card")) {
        const hasCardId = tx.cardId != null;
        const txMs = new Date(`${tx.date}T12:00:00`).getTime();
        const isPairDup = seenCardPayKeys.some((prev) => {
          if (prev.hasCardId === hasCardId) return false;
          if (Math.abs(prev.amount - tx.amount) > 0.02) return false;
          const prevMs = new Date(`${prev.date}T12:00:00`).getTime();
          return Math.abs(prevMs - txMs) <= 4 * 24 * 3600 * 1000;
        });
        if (isPairDup) continue;
        seenCardPayKeys.push({ date: tx.date, amount: tx.amount, hasCardId });
      }
      const row = byCat.get(cat) ?? { cur: 0, m1: 0, m2: 0, m3: 0 };
      if (isCur) row.cur += tx.amount;
      else if (ym === lastMonthPrefix) row.m1 += tx.amount;
      else if (prevIdx === 1) row.m2 += tx.amount;
      else if (prevIdx === 2) row.m3 += tx.amount;
      byCat.set(cat, row);
      continue;
    }

    if (tx.type !== "expense") continue;

    for (const split of getEffectiveSplits(tx)) {
      const rawOrNorm = allowedMap
        ? split.category
        : normalizeLegacyCategory(split.category, {
            merchant: tx.merchant,
            isCardAccount: tx.cardId != null,
            txType: "expense",
          });
      const cat = allowedMap ? allowedMap.get(rawOrNorm.trim().toLowerCase()) : rawOrNorm;
      if (!cat) continue;
      const row = byCat.get(cat) ?? { cur: 0, m1: 0, m2: 0, m3: 0 };
      if (isCur) row.cur += split.amount;
      else if (ym === lastMonthPrefix) row.m1 += split.amount;
      else if (prevIdx === 1) row.m2 += split.amount;
      else if (prevIdx === 2) row.m3 += split.amount;
      byCat.set(cat, row);
    }
  }

  return Array.from(byCat.entries())
    .map(([category, d]) => {
      const currentMonth = round2(d.cur);
      const lastMonth = round2(d.m1);
      const threeMonthAvg = round2((d.m1 + d.m2 + d.m3) / 3);
      const vsLastMonthDelta = round2(currentMonth - lastMonth);
      const vsLastMonthPct =
        lastMonth > 0 ? round2(((currentMonth - lastMonth) / lastMonth) * 100) : null;
      const vsThreeMonthAvgDelta = round2(currentMonth - threeMonthAvg);
      const vsThreeMonthAvgPct =
        threeMonthAvg > 0
          ? round2(((currentMonth - threeMonthAvg) / threeMonthAvg) * 100)
          : null;

      return {
        category,
        isPayment: isPaymentCategory(category),
        currentMonth,
        lastMonth,
        threeMonthAvg,
        vsLastMonthDelta,
        vsLastMonthPct,
        vsThreeMonthAvgDelta,
        vsThreeMonthAvgPct,
      };
    })
    .sort((a, b) => Math.max(b.currentMonth, b.threeMonthAvg) - Math.max(a.currentMonth, a.threeMonthAvg));
}
