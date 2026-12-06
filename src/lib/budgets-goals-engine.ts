import type { BudgetItem, SavingsGoal, SpendCategory, Transaction } from "./types.ts";
import { isPaymentCategory } from "./categories.ts";
import { getEffectiveSplits } from "./spending-engine.ts";

export type BudgetStatus = "neutral" | "warning" | "over";

export interface BudgetProgressItem {
  id: number;
  category: string;
  baseLimit: number;
  rolloverEnabled: boolean;
  rolloverAmount: number;
  effectiveLimit: number;
  spentThisMonth: number;
  remaining: number;
  usedPct: number;
  monthElapsedPct: number;
  status: BudgetStatus;
  aheadOfPace: boolean;
  paceLabel: string;
  isEssential: boolean;
  spendCategory: SpendCategory;
  dueDay: number | null;
}

export interface BudgetSummaryResult {
  monthElapsedPct: number;
  totalBaseBudget: number;
  totalEffectiveBudget: number;
  totalSpent: number;
  totalRemaining: number;
  overallUsedPct: number;
  items: BudgetProgressItem[];
}

export interface GoalProgressItem {
  id: number;
  name: string;
  targetAmount: number;
  currentAmount: number;
  remaining: number;
  progressPct: number;
  monthlyContribution: number;
  targetDate: string | null;
  monthsToGoal: number | null;
  projectedDateLabel: string;
  requiredMonthlyForTargetDate: number | null;
  onTrack: boolean | null;
  notes: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeBudgetProgress(
  budgets: BudgetItem[],
  transactions: Transaction[],
  referenceDate: Date = new Date()
): BudgetSummaryResult {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const dayOfMonth = referenceDate.getDate();
  const monthElapsedPct = round2((dayOfMonth / daysInMonth) * 100);

  const curPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const prevDate = new Date(year, month - 1, 1);
  const prevPrefix = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}`;

  const curSpentByCat = new Map<string, number>();
  const prevSpentByCat = new Map<string, number>();
  const curPaidByCat = new Map<string, number>();
  const prevPaidByCat = new Map<string, number>();
  const seenCardPayKeys: Array<{ date: string; amount: number; hasCardId: boolean }> = [];

  for (const tx of transactions) {
    const ym = tx.date.slice(0, 7);
    if (ym !== curPrefix && ym !== prevPrefix) continue;

    if (tx.type === "payment" || isPaymentCategory(tx.category)) {
      const cat = tx.category;
      if (cat === "Credit Card Payment") {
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
      if (ym === curPrefix) {
        curPaidByCat.set(cat, (curPaidByCat.get(cat) ?? 0) + tx.amount);
      } else {
        prevPaidByCat.set(cat, (prevPaidByCat.get(cat) ?? 0) + tx.amount);
      }
      continue;
    }

    if (tx.type !== "expense") continue;

    for (const split of getEffectiveSplits(tx)) {
      if (ym === curPrefix) {
        curSpentByCat.set(split.category, (curSpentByCat.get(split.category) ?? 0) + split.amount);
      } else {
        prevSpentByCat.set(split.category, (prevSpentByCat.get(split.category) ?? 0) + split.amount);
      }
    }
  }

  const items: BudgetProgressItem[] = budgets.map((b) => {
    const baseLimit = round2(b.monthlyLimit);
    const rolloverEnabled = Boolean(b.rollover);
    const usePaid = isPaymentCategory(b.category);
    const prevSpent = round2(
      (usePaid ? prevPaidByCat.get(b.category) : prevSpentByCat.get(b.category)) ?? 0
    );
    const rolloverAmount = rolloverEnabled ? round2(Math.max(0, baseLimit - prevSpent)) : 0;
    const effectiveLimit = round2(baseLimit + rolloverAmount);
    const spentThisMonth = round2(
      (usePaid ? curPaidByCat.get(b.category) : curSpentByCat.get(b.category)) ?? 0
    );
    const remaining = round2(effectiveLimit - spentThisMonth);
    const usedPct = effectiveLimit > 0 ? round2((spentThisMonth / effectiveLimit) * 100) : 0;

    let status: BudgetStatus = "neutral";
    if (usedPct >= 100) status = "over";
    else if (usedPct >= 80) status = "warning";

    const aheadOfPace = usedPct > monthElapsedPct + 10 && spentThisMonth > 0;
    const paceLabel = `${Math.round(usedPct)}% of ${b.category} used, ${Math.round(
      monthElapsedPct
    )}% through the month`;

    return {
      id: b.id,
      category: b.category,
      baseLimit,
      rolloverEnabled,
      rolloverAmount,
      effectiveLimit,
      spentThisMonth,
      remaining,
      usedPct,
      monthElapsedPct,
      status,
      aheadOfPace,
      paceLabel,
      isEssential: b.isEssential,
      spendCategory: b.spendCategory,
      dueDay: b.dueDay ?? null,
    };
  });

  const totalBaseBudget = round2(items.reduce((s, i) => s + i.baseLimit, 0));
  const totalEffectiveBudget = round2(items.reduce((s, i) => s + i.effectiveLimit, 0));
  const totalSpent = round2(items.reduce((s, i) => s + i.spentThisMonth, 0));
  const totalRemaining = round2(totalEffectiveBudget - totalSpent);
  const overallUsedPct =
    totalEffectiveBudget > 0 ? round2((totalSpent / totalEffectiveBudget) * 100) : 0;

  return {
    monthElapsedPct,
    totalBaseBudget,
    totalEffectiveBudget,
    totalSpent,
    totalRemaining,
    overallUsedPct,
    items,
  };
}

export function computeGoalProgress(
  goals: SavingsGoal[],
  referenceDate: Date = new Date()
): GoalProgressItem[] {
  return goals.map((g) => {
    const remaining = round2(Math.max(0, g.targetAmount - g.currentAmount));
    const progressPct =
      g.targetAmount > 0 ? round2(Math.min(100, (g.currentAmount / g.targetAmount) * 100)) : 100;

    let monthsToGoal: number | null = null;
    let projectedDateLabel = "Set monthly contribution";

    if (remaining <= 0) {
      monthsToGoal = 0;
      projectedDateLabel = "Completed";
    } else if (g.monthlyContribution > 0) {
      monthsToGoal = Math.ceil(remaining / g.monthlyContribution);
      const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() + monthsToGoal, 1);
      projectedDateLabel = d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
    }

    let requiredMonthlyForTargetDate: number | null = null;
    let onTrack: boolean | null = null;

    if (g.targetDate && remaining > 0) {
      const target = new Date(`${g.targetDate}T00:00:00`);
      if (!Number.isNaN(target.getTime())) {
        const monthsDiff =
          (target.getFullYear() - referenceDate.getFullYear()) * 12 +
          (target.getMonth() - referenceDate.getMonth());
        const effectiveMonths = Math.max(1, monthsDiff);
        requiredMonthlyForTargetDate = round2(remaining / effectiveMonths);
        onTrack = g.monthlyContribution >= requiredMonthlyForTargetDate;
      }
    } else if (remaining <= 0) {
      onTrack = true;
    }

    return {
      id: g.id,
      name: g.name,
      targetAmount: round2(g.targetAmount),
      currentAmount: round2(g.currentAmount),
      remaining,
      progressPct,
      monthlyContribution: round2(g.monthlyContribution),
      targetDate: g.targetDate,
      monthsToGoal,
      projectedDateLabel,
      requiredMonthlyForTargetDate,
      onTrack,
      notes: g.notes,
    };
  });
}
