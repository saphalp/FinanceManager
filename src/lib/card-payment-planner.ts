import type { DebtStrategy } from "./finance-engine.ts";
import { getRecurringIncomeKeys, isDirectDepositTransaction } from "./dashboard-engine.ts";
import { detectRecurringCharges } from "./recurring-engine.ts";
import type { FinanceState } from "./types.ts";

export interface ScheduledExpenseEvent {
  id: string;
  name: string;
  day: number;
  amount: number;
  source: "budget" | "auto" | "recurring";
}

export interface ScheduledIncomeEvent {
  id: string;
  name: string;
  day: number;
  amount: number;
}

export interface OptimalCardPayment {
  cardId: number;
  cardName: string;
  last4: string;
  balance: number;
  apr: number;
  utilizationPct: number;
  minPayment: number;
  recommendedAmount: number;
  extraAmount: number;
  dueDay: number;
  recommendedPayDay: number;
  daysBeforeDue: number;
  projectedCashAfterPay: number;
  lowestCycleCashAfter: number;
  cashRisk: boolean;
  reason: string;
}

export interface CalendarDayCell {
  day: number;
  dateIso: string;
  cardDues: Array<{
    cardId: number;
    cardName: string;
    last4: string;
    minPayment: number;
    balance: number;
  }>;
  recommendedPays: OptimalCardPayment[];
  expenses: ScheduledExpenseEvent[];
  incomes: ScheduledIncomeEvent[];
  projectedCash: number;
}

export interface CardPaymentPlan {
  year: number;
  month: number; // 0-indexed JS month
  monthLabel: string;
  daysInMonth: number;
  totalMinimums: number;
  totalCardDebt: number;
  totalCardBudget: number;
  unallocatedExtra: number;
  budgetShortfall: number;
  scheduledExpenses: ScheduledExpenseEvent[];
  scheduledIncomes: ScheduledIncomeEvent[];
  cardPayments: OptimalCardPayment[];
  calendarDays: CalendarDayCell[];
  minProjectedCash: number;
  budgetsWithDueDateCount: number;
  budgetsTotalCount: number;
  strategyUsed: DebtStrategy;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clampDay(day: number, daysInMonth: number): number {
  if (!Number.isFinite(day)) return 15;
  return Math.max(1, Math.min(daysInMonth, Math.round(day)));
}

function formatDayShort(monthShort: string, day: number): string {
  return `${monthShort} ${day}`;
}

export function computeOptimalCardPaymentPlan(
  state: FinanceState,
  totalCardMonthlyBudget: number,
  strategy: DebtStrategy = "avalanche",
  viewYear?: number,
  viewMonth?: number,
  referenceDate: Date = new Date()
): CardPaymentPlan {
  const year = viewYear ?? referenceDate.getFullYear();
  const month = viewMonth ?? referenceDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthStart = new Date(year, month, 1);
  const monthLabel = monthStart.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const monthShort = monthStart.toLocaleDateString("en-US", { month: "short" });
  const ymPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;

  const activeCards = state.creditCards.filter((c) => c.balance > 0);
  const totalCardDebt = round2(activeCards.reduce((s, c) => s + c.balance, 0));
  const totalMinimums = round2(
    activeCards.reduce((s, c) => s + Math.min(c.balance, Math.max(0, c.minPayment)), 0)
  );
  const safeBudget = Math.max(0, round2(totalCardMonthlyBudget));
  const budgetShortfall = round2(Math.max(0, totalMinimums - safeBudget));

  // 1. Allocate how much to pay each card
  const minById = new Map<number, number>();
  const allocById = new Map<number, number>();
  let remainingBudget = safeBudget;

  // Pay minimums in priority order first (in case budget < totalMinimums)
  const sortedForPriority = [...activeCards].sort((a, b) => {
    if (strategy === "snowball") {
      return a.balance - b.balance || b.apr - a.apr;
    }
    if (strategy === "utilization") {
      const uA = a.creditLimit > 0 ? a.balance / a.creditLimit : 0;
      const uB = b.creditLimit > 0 ? b.balance / b.creditLimit : 0;
      const overA = uA > 0.3 ? uA - 0.3 : -1;
      const overB = uB > 0.3 ? uB - 0.3 : -1;
      return overB - overA || b.apr - a.apr;
    }
    return b.apr - a.apr || b.balance - a.balance;
  });

  for (const c of sortedForPriority) {
    const reqMin = round2(Math.min(c.balance, Math.max(0, c.minPayment)));
    minById.set(c.id, reqMin);
    const paid = round2(Math.min(reqMin, remainingBudget));
    allocById.set(c.id, paid);
    remainingBudget = round2(remainingBudget - paid);
  }

  // Cascade extra payments above minimums according to selected strategy
  let unallocatedExtra = 0;
  if (remainingBudget > 0) {
    for (const c of sortedForPriority) {
      if (remainingBudget <= 0) break;
      const already = allocById.get(c.id) ?? 0;
      const room = round2(Math.max(0, c.balance - already));
      if (room <= 0) continue;
      const add = round2(Math.min(room, remainingBudget));
      allocById.set(c.id, round2(already + add));
      remainingBudget = round2(remainingBudget - add);
    }
    unallocatedExtra = round2(remainingBudget);
  }

  // 2. Collect scheduled monthly expenses (Auto Loan, Manual Budget Due Dates, Recurring Expenses)
  const scheduledExpenses: ScheduledExpenseEvent[] = [];
  const manualBudgetCatsWithDates = new Set<string>();
  let budgetsWithDueDateCount = 0;

  if (state.autoLoan.currentBalance > 0 && state.autoLoan.monthlyPayment > 0) {
    scheduledExpenses.push({
      id: `auto-${state.autoLoan.id}`,
      name: state.autoLoan.vehicleName || state.autoLoan.lender || "Auto Loan",
      day: clampDay(state.autoLoan.dueDay, daysInMonth),
      amount: round2(Math.min(state.autoLoan.currentBalance, state.autoLoan.monthlyPayment)),
      source: "auto",
    });
  }

  for (const b of state.budgets) {
    if (b.dueDay != null && b.dueDay >= 1 && b.dueDay <= 31 && b.monthlyLimit > 0) {
      budgetsWithDueDateCount++;
      manualBudgetCatsWithDates.add(b.category.toLowerCase());
      scheduledExpenses.push({
        id: `budget-${b.id}`,
        name: b.category,
        day: clampDay(b.dueDay, daysInMonth),
        amount: round2(b.monthlyLimit),
        source: "budget",
      });
    }
  }

  const recurring = detectRecurringCharges(state.transactions, referenceDate);
  for (const r of recurring.items) {
    if (r.category === "Debt Payment" || r.category === "Auto Loan") continue;
    if (manualBudgetCatsWithDates.has(r.category.toLowerCase())) continue;
    const rawDay = Number.parseInt((r.nextExpectedDate || r.lastDate).slice(8, 10), 10);
    if (!Number.isFinite(rawDay)) continue;
    scheduledExpenses.push({
      id: `rec-${r.merchantKey}`,
      name: r.displayName,
      day: clampDay(rawDay, daysInMonth),
      amount: round2(r.monthlyEquivalent),
      source: "recurring",
    });
  }

  scheduledExpenses.sort((a, b) => a.day - b.day || b.amount - a.amount);

  // 3. Collect projected income inflows across the month
  const scheduledIncomes: ScheduledIncomeEvent[] = [];
  const recurringIncomeKeys = getRecurringIncomeKeys(state.transactions);
  const directDeposits = state.transactions.filter(
    (t) => t.type === "income" && isDirectDepositTransaction(t, recurringIncomeKeys)
  );
  if (directDeposits.length > 0) {
    // Group direct deposit events by day of month in most recent month with deposits
    const latestMonth = directDeposits.reduce(
      (max, t) => (t.date.slice(0, 7) > max ? t.date.slice(0, 7) : max),
      ""
    );
    const sampleMonthDeposits = directDeposits.filter(
      (t) => t.date.slice(0, 7) === latestMonth
    );
    for (const dep of sampleMonthDeposits) {
      const d = Number.parseInt(dep.date.slice(8, 10), 10);
      if (Number.isFinite(d)) {
        scheduledIncomes.push({
          id: `inc-${dep.id}`,
          name: dep.merchant || "Paycheck Deposit",
          day: clampDay(d, daysInMonth),
          amount: round2(dep.amount),
        });
      }
    }
  } else if (state.paycheck.netMonthly > 0) {
    const freq = state.taxSettings.payFrequency;
    if (freq === "monthly") {
      scheduledIncomes.push({
        id: "inc-monthly",
        name: "Paycheck (Est.)",
        day: 1,
        amount: round2(state.paycheck.netMonthly),
      });
    } else if (freq === "weekly") {
      const each = round2(state.paycheck.netMonthly / 4);
      for (const d of [1, 8, 15, 22]) {
        scheduledIncomes.push({
          id: `inc-wk-${d}`,
          name: "Weekly Pay (Est.)",
          day: clampDay(d, daysInMonth),
          amount: each,
        });
      }
    } else {
      const each = round2(state.paycheck.netMonthly / 2);
      scheduledIncomes.push(
        { id: "inc-p1", name: "Paycheck (Est.)", day: 1, amount: each },
        { id: "inc-p2", name: "Paycheck (Est.)", day: 15, amount: each }
      );
    }
  }
  scheduledIncomes.sort((a, b) => a.day - b.day);

  // 4. Build base daily cashflow before credit card payments
  const startingLiquidCash = round2(
    state.bankAccounts
      .filter((a) => a.isLiquid)
      .reduce((sum, a) => sum + Math.max(0, a.balance), 0)
  );
  const incomeByDay = new Array<number>(daysInMonth + 1).fill(0);
  const expenseByDay = new Array<number>(daysInMonth + 1).fill(0);
  const expensesListByDay = new Map<number, ScheduledExpenseEvent[]>();
  const incomesListByDay = new Map<number, ScheduledIncomeEvent[]>();

  for (const inc of scheduledIncomes) {
    incomeByDay[inc.day] += inc.amount;
    const list = incomesListByDay.get(inc.day) ?? [];
    list.push(inc);
    incomesListByDay.set(inc.day, list);
  }
  for (const exp of scheduledExpenses) {
    expenseByDay[exp.day] += exp.amount;
    const list = expensesListByDay.get(exp.day) ?? [];
    list.push(exp);
    expensesListByDay.set(exp.day, list);
  }

  const cardPayByDay = new Array<number>(daysInMonth + 1).fill(0);
  const computeCashCurve = (extraPayDay = 0, extraPayAmt = 0): number[] => {
    const curve = new Array<number>(daysInMonth + 1).fill(0);
    let bal = startingLiquidCash;
    for (let d = 1; d <= daysInMonth; d++) {
      bal = bal + incomeByDay[d] - expenseByDay[d] - cardPayByDay[d];
      if (d === extraPayDay) {
        bal -= extraPayAmt;
      }
      curve[d] = round2(bal);
    }
    return curve;
  };

  // 5. Pick optimal pay date for each card (earliest due date first so deadlines lock cash cleanly)
  const cardsToSchedule = [...activeCards].sort(
    (a, b) => clampDay(a.dueDay, daysInMonth) - clampDay(b.dueDay, daysInMonth) || b.apr - a.apr
  );

  const SAFETY_BUFFER = 250;
  const cardPayments: OptimalCardPayment[] = [];

  for (const card of cardsToSchedule) {
    const dueDay = clampDay(card.dueDay, daysInMonth);
    const recommendedAmount = round2(allocById.get(card.id) ?? 0);
    const minReq = round2(minById.get(card.id) ?? 0);
    const extraAmount = round2(Math.max(0, recommendedAmount - minReq));
    const utilizationPct =
      card.creditLimit > 0 ? round2((card.balance / card.creditLimit) * 100) : 0;

    let bestDay = Math.max(1, dueDay - 2);
    let bestScore = -Infinity;
    let bestCashAfter = 0;
    let bestMinAfter = 0;

    if (recommendedAmount > 0) {
      for (let d = 1; d <= dueDay; d++) {
        const curve = computeCashCurve(d, recommendedAmount);
        const cashAfterPay = curve[d];
        let minCycleAfter = cashAfterPay;
        for (let k = d; k <= daysInMonth; k++) {
          if (curve[k] < minCycleAfter) minCycleAfter = curve[k];
        }

        const leadDays = dueDay - d;
        let score = 0;

        // Avoid overdrafting at payment time or later when Rent / Auto / Utilities clear
        if (minCycleAfter < 0) {
          score -= 1_000_000 + Math.abs(minCycleAfter) * 10;
        } else if (minCycleAfter < SAFETY_BUFFER) {
          score -= 50_000 + (SAFETY_BUFFER - minCycleAfter) * 5;
        } else {
          score += Math.min(2000, minCycleAfter * 0.25);
        }

        // Strongly prefer >= 2 days before due date for ACH clearing
        if (dueDay >= 3 && leadDays < 2) {
          score -= 3_000;
        }

        // Prefer 2–5 days before due date (doesn't pull cash needlessly early, still settles ahead of deadline)
        if (leadDays >= 2 && leadDays <= 5) {
          score += 1_500;
        } else if (leadDays > 5) {
          score += Math.max(0, 800 - (leadDays - 5) * 80);
        }

        // Avoid paying on days that collide directly with major non-card expenses
        if (expenseByDay[d] > 0) {
          score -= 1_800 + Math.min(1000, expenseByDay[d]);
        }

        // Slight bonus for paying right after an income deposit day (e.g. d === inc.day or inc.day + 1)
        if (incomeByDay[d] > 0 || (d > 1 && incomeByDay[d - 1] > 0)) {
          score += 450;
        }

        if (score > bestScore) {
          bestScore = score;
          bestDay = d;
          bestCashAfter = cashAfterPay;
          bestMinAfter = minCycleAfter;
        }
      }

      cardPayByDay[bestDay] = round2(cardPayByDay[bestDay] + recommendedAmount);
    } else {
      const baseCurve = computeCashCurve();
      bestDay = Math.max(1, dueDay - 2);
      bestCashAfter = baseCurve[bestDay];
      bestMinAfter = baseCurve[bestDay];
    }

    const daysBeforeDue = dueDay - bestDay;
    const cashRisk = bestMinAfter < 0;

    // Build clear factual explanation
    const nearbyConflicts = scheduledExpenses.filter(
      (e) => e.day !== bestDay && Math.abs(e.day - dueDay) <= 5
    );
    const sameDayInflow = scheduledIncomes.find(
      (inc) => inc.day === bestDay || inc.day === bestDay - 1
    );

    const parts: string[] = [];
    if (recommendedAmount <= 0) {
      parts.push("No payment allocated under current budget.");
    } else {
      parts.push(
        daysBeforeDue > 0
          ? `Schedule ${formatDayShort(monthShort, bestDay)} (${daysBeforeDue}d before Day ${dueDay} due)`
          : `Schedule ${formatDayShort(monthShort, bestDay)} (on Due Day ${dueDay})`
      );
      if (nearbyConflicts.length > 0) {
        const names = nearbyConflicts
          .slice(0, 2)
          .map((e) => `${e.name} (Day ${e.day})`)
          .join(", ");
        parts.push(`avoids ${names}`);
      } else if (sameDayInflow) {
        parts.push(`uses ${sameDayInflow.name} inflow (Day ${sameDayInflow.day})`);
      }
      if (cashRisk) {
        parts.push(
          `projected cash dips to -$${Math.abs(Math.round(bestMinAfter)).toLocaleString("en-US")} after other bills`
        );
      } else {
        parts.push(`leaves $${Math.round(bestMinAfter).toLocaleString("en-US")} min cash cushion`);
      }
    }

    cardPayments.push({
      cardId: card.id,
      cardName: card.name,
      last4: card.last4,
      balance: card.balance,
      apr: card.apr,
      utilizationPct,
      minPayment: minReq,
      recommendedAmount,
      extraAmount,
      dueDay,
      recommendedPayDay: bestDay,
      daysBeforeDue,
      projectedCashAfterPay: round2(bestCashAfter),
      lowestCycleCashAfter: round2(bestMinAfter),
      cashRisk,
      reason: parts.join(" · "),
    });
  }

  // Order action table by priority / recommended amount descending
  cardPayments.sort((a, b) => b.recommendedAmount - a.recommendedAmount || a.dueDay - b.dueDay);

  // Final daily cash curve after all scheduled card payments
  const finalCurve = computeCashCurve();
  let minProjectedCash = finalCurve[1] ?? startingLiquidCash;
  for (let d = 1; d <= daysInMonth; d++) {
    if (finalCurve[d] < minProjectedCash) minProjectedCash = finalCurve[d];
  }

  const cardDuesByDay = new Map<
    number,
    Array<{ cardId: number; cardName: string; last4: string; minPayment: number; balance: number }>
  >();
  for (const c of activeCards) {
    const dd = clampDay(c.dueDay, daysInMonth);
    const list = cardDuesByDay.get(dd) ?? [];
    list.push({
      cardId: c.id,
      cardName: c.name,
      last4: c.last4,
      minPayment: round2(Math.min(c.balance, Math.max(0, c.minPayment))),
      balance: c.balance,
    });
    cardDuesByDay.set(dd, list);
  }

  const paysByDay = new Map<number, OptimalCardPayment[]>();
  for (const p of cardPayments) {
    if (p.recommendedAmount <= 0) continue;
    const list = paysByDay.get(p.recommendedPayDay) ?? [];
    list.push(p);
    paysByDay.set(p.recommendedPayDay, list);
  }

  const calendarDays: CalendarDayCell[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    calendarDays.push({
      day: d,
      dateIso: `${ymPrefix}-${String(d).padStart(2, "0")}`,
      cardDues: cardDuesByDay.get(d) ?? [],
      recommendedPays: paysByDay.get(d) ?? [],
      expenses: expensesListByDay.get(d) ?? [],
      incomes: incomesListByDay.get(d) ?? [],
      projectedCash: finalCurve[d] ?? startingLiquidCash,
    });
  }

  return {
    year,
    month,
    monthLabel,
    daysInMonth,
    totalMinimums,
    totalCardDebt,
    totalCardBudget: safeBudget,
    unallocatedExtra,
    budgetShortfall,
    scheduledExpenses,
    scheduledIncomes,
    cardPayments,
    calendarDays,
    minProjectedCash: round2(minProjectedCash),
    budgetsWithDueDateCount,
    budgetsTotalCount: state.budgets.length,
    strategyUsed: strategy,
  };
}
