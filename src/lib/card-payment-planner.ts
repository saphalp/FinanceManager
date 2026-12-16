import type { DebtStrategy } from "./finance-engine.ts";
import { getRecurringIncomeKeys, isDirectDepositTransaction } from "./dashboard-engine.ts";
import { detectRecurringCharges } from "./recurring-engine.ts";
import { isPaymentCategory, isTransferCategory } from "./categories.ts";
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
  isPastDay: boolean;
  openingCash: number;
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
  personalDebtPayment: number;
  projectedCash: number;
}

export interface PaydayCardPaymentItem {
  cardId: number;
  cardName: string;
  last4: string;
  amount: number;
  minPortion: number;
  extraPortion: number;
  remainingAfter: number;
  dueDay: number;
  coversDueSoon: boolean;
}

export interface PaydayWeekPlan {
  day: number;
  dateIso: string;
  label: string;
  paycheckInflow: number;
  expensesBeforeNextPayday: ScheduledExpenseEvent[];
  expensesTotalBeforeNextPayday: number;
  personalDebtPayment: number;
  totalCardPayment: number;
  cashBeforePay: number;
  cashAfterPay: number;
  lowestCashUntilNextPayday: number;
  cashRisk: boolean;
  payments: PaydayCardPaymentItem[];
}

export interface CardPaymentPlan {
  year: number;
  month: number; // 0-indexed JS month
  monthLabel: string;
  daysInMonth: number;
  startingCash: number;
  endingCash: number;
  projectedIncomeTotal: number;
  upcomingExpensesTotal: number;
  totalMinimums: number;
  totalCardDebt: number;
  requestedCardBudget: number;
  totalCardBudget: number;
  cardBudgetAdjustedBy: number;
  personalDebtPlanned: number;
  personalDebtScheduled: number;
  personalDebtAdjustedBy: number;
  personalDebtDay: number | null;
  unallocatedExtra: number;
  budgetShortfall: number;
  totalScheduledExpenses: number;
  scheduledExpenses: ScheduledExpenseEvent[];
  scheduledIncomes: ScheduledIncomeEvent[];
  cardPayments: OptimalCardPayment[];
  paydayWeekday: number | null;
  paydaySchedule: PaydayWeekPlan[];
  calendarDays: CalendarDayCell[];
  minProjectedCash: number;
  budgetsWithDueDateCount: number;
  budgetsTotalCount: number;
  strategyUsed: DebtStrategy;
}

export interface CardPaymentPlanOptions {
  paydayWeekday?: number | null;
  weeklyPaycheckAmount?: number | null;
  scheduleStartDateIso?: string | null;
  openingCashOverride?: number;
  preventNegativeCash?: boolean;
  personalDebtMonthlyBudget?: number;
  personalDebtStartYm?: string;
  _skipNextMonthLookahead?: boolean;
}

export function isRentExpenseName(nameOrCategory: string): boolean {
  return /\b(rent|housing|apartment|mortgage|lease)\b/i.test(nameOrCategory);
}

/**
 * Schedules rent strictly on a weekday (Mon-Fri) before the 5th of the month (Days 1..4).
 */
export function resolveRentBusinessDayBeforeFifth(
  year: number,
  month: number,
  preferredDay?: number | null
): number {
  const weekdays = [1, 2, 3, 4].filter((d) => {
    const dow = new Date(year, month, d).getDay();
    return dow !== 0 && dow !== 6;
  });
  if (weekdays.length === 0) return 1;
  if (preferredDay != null && preferredDay >= 5) {
    return weekdays[weekdays.length - 1];
  }
  const target =
    preferredDay != null && preferredDay >= 1 && preferredDay <= 4 ? preferredDay : 1;
  if (weekdays.includes(target)) return target;
  const nextWeekday = weekdays.find((d) => d > target);
  return nextWeekday ?? weekdays[weekdays.length - 1];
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

function fmtShortCurrency(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}

export function computeOptimalCardPaymentPlan(
  state: FinanceState,
  totalCardMonthlyBudget: number,
  strategy: DebtStrategy = "avalanche",
  viewYear?: number,
  viewMonth?: number,
  referenceDate: Date = new Date(),
  options?: CardPaymentPlanOptions
): CardPaymentPlan {
  const paydayWeekday =
    options?.paydayWeekday !== undefined ? options.paydayWeekday : null;
  const weeklyPaycheckAmount =
    options?.weeklyPaycheckAmount != null && options.weeklyPaycheckAmount > 0
      ? round2(options.weeklyPaycheckAmount)
      : null;
  const scheduleStartDateIso = options?.scheduleStartDateIso?.trim() || null;
  const preventNegativeCash = options?.preventNegativeCash ?? paydayWeekday !== null;
  const personalDebtMonthlyBudget =
    options?.personalDebtMonthlyBudget != null && options.personalDebtMonthlyBudget > 0
      ? round2(options.personalDebtMonthlyBudget)
      : 0;
  const personalDebtStartYm = options?.personalDebtStartYm?.trim() || "2027-01";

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

  let activeStartDay = 1;
  let chainedOpeningCash: number | undefined = options?.openingCashOverride;
  if (scheduleStartDateIso && /^\d{4}-\d{2}-\d{2}$/.test(scheduleStartDateIso)) {
    const startYm = scheduleStartDateIso.slice(0, 7);
    const startDayNum = Number.parseInt(scheduleStartDateIso.slice(8, 10), 10);
    if (ymPrefix === startYm) {
      activeStartDay = clampDay(startDayNum, daysInMonth);
    } else if (ymPrefix < startYm) {
      activeStartDay = daysInMonth + 1;
    } else {
      activeStartDay = 1;
      if (chainedOpeningCash === undefined) {
        const startYear = Number.parseInt(startYm.slice(0, 4), 10);
        const startMonth = Number.parseInt(startYm.slice(5, 7), 10) - 1;
        const monthsDiff = (year - startYear) * 12 + (month - startMonth);
        if (monthsDiff >= 1 && monthsDiff <= 12) {
          const prevDate = new Date(year, month - 1, 1);
          const prevPlan = computeOptimalCardPaymentPlan(
            state,
            totalCardMonthlyBudget,
            strategy,
            prevDate.getFullYear(),
            prevDate.getMonth(),
            referenceDate,
            options
          );
          chainedOpeningCash = prevPlan.endingCash;
        }
      }
    }
  }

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

  let hasScheduledRent = false;
  for (const b of state.budgets) {
    if (b.dueDay != null && b.dueDay >= 1 && b.dueDay <= 31 && b.monthlyLimit > 0) {
      budgetsWithDueDateCount++;
      manualBudgetCatsWithDates.add(b.category.toLowerCase());
      const isRent = isRentExpenseName(b.category);
      if (isRent) hasScheduledRent = true;
      const resolvedDay = isRent
        ? resolveRentBusinessDayBeforeFifth(year, month, b.dueDay)
        : clampDay(b.dueDay, daysInMonth);
      scheduledExpenses.push({
        id: `budget-${b.id}`,
        name: b.category,
        day: resolvedDay,
        amount: round2(b.monthlyLimit),
        source: "budget",
      });
    }
  }

  const recurring = detectRecurringCharges(state.transactions, referenceDate);
  for (const r of recurring.items) {
    if (
      isPaymentCategory(r.category) ||
      isTransferCategory(r.category) ||
      r.category === "Income"
    ) {
      continue;
    }
    if (manualBudgetCatsWithDates.has(r.category.toLowerCase())) continue;
    const rawDay = Number.parseInt((r.nextExpectedDate || r.lastDate).slice(8, 10), 10);
    if (!Number.isFinite(rawDay)) continue;
    const isRent = isRentExpenseName(r.displayName) || isRentExpenseName(r.category);
    if (isRent) hasScheduledRent = true;
    const resolvedDay = isRent
      ? resolveRentBusinessDayBeforeFifth(year, month, rawDay)
      : clampDay(rawDay, daysInMonth);
    scheduledExpenses.push({
      id: `rec-${r.merchantKey}`,
      name: r.displayName,
      day: resolvedDay,
      amount: round2(r.monthlyEquivalent),
      source: "recurring",
    });
  }

  // If user has a Rent & Housing budget without a dueDay set yet (and no recurring rent detected), schedule on weekday before the 5th
  if (!hasScheduledRent) {
    const rentBudget = state.budgets.find(
      (b) => isRentExpenseName(b.category) && b.monthlyLimit > 0 && b.dueDay == null
    );
    if (rentBudget) {
      scheduledExpenses.push({
        id: `budget-rent-${rentBudget.id}`,
        name: rentBudget.category,
        day: resolveRentBusinessDayBeforeFifth(year, month, 1),
        amount: round2(rentBudget.monthlyLimit),
        source: "budget",
      });
    }
  }

  scheduledExpenses.sort((a, b) => a.day - b.day || b.amount - a.amount);
  const totalScheduledExpenses = round2(
    scheduledExpenses.reduce((s, e) => s + e.amount, 0)
  );
  const upcomingExpensesTotal = round2(
    scheduledExpenses
      .filter((e) => e.day >= activeStartDay)
      .reduce((s, e) => s + e.amount, 0)
  );

  // 3. Collect projected income inflows across the month
  const weekdayDays: number[] = [];
  if (paydayWeekday != null && paydayWeekday >= 0 && paydayWeekday <= 6) {
    for (let d = 1; d <= daysInMonth; d++) {
      if (new Date(year, month, d).getDay() === paydayWeekday) {
        weekdayDays.push(d);
      }
    }
  }
  const activeWeekdayDays = weekdayDays.filter((d) => d >= activeStartDay);

  const scheduledIncomes: ScheduledIncomeEvent[] = [];
  const recurringIncomeKeys = getRecurringIncomeKeys(state.transactions);
  const directDeposits = state.transactions.filter(
    (t) => t.type === "income" && isDirectDepositTransaction(t, recurringIncomeKeys)
  );

  if (paydayWeekday != null && weekdayDays.length > 0) {
    const weekdayName = new Date(year, month, weekdayDays[0]).toLocaleDateString("en-US", {
      weekday: "short",
    });
    if (weeklyPaycheckAmount != null) {
      for (const d of activeWeekdayDays) {
        scheduledIncomes.push({
          id: `inc-payday-${d}`,
          name: `${weekdayName} Payday`,
          day: d,
          amount: weeklyPaycheckAmount,
        });
      }
    } else {
      const sortedDeps = [...directDeposits].sort((a, b) => a.date.localeCompare(b.date));
      let avgDepAmt = 0;
      let detectedFreq: "weekly" | "biweekly" | "monthly" = state.taxSettings.payFrequency;

      if (sortedDeps.length > 0) {
        const latestMonth = sortedDeps[sortedDeps.length - 1].date.slice(0, 7);
        const recentDeps = sortedDeps.filter((d) => d.date.slice(0, 7) === latestMonth);
        avgDepAmt = round2(
          recentDeps.reduce((s, d) => s + d.amount, 0) / Math.max(1, recentDeps.length)
        );
        if (sortedDeps.length >= 2) {
          const gaps: number[] = [];
          for (let i = 1; i < sortedDeps.length; i++) {
            const msA = Date.parse(`${sortedDeps[i - 1].date}T12:00:00Z`);
            const msB = Date.parse(`${sortedDeps[i].date}T12:00:00Z`);
            const gap = Math.round((msB - msA) / 86_400_000);
            if (gap >= 4 && gap <= 35) gaps.push(gap);
          }
          if (gaps.length > 0) {
            const avgGap = gaps.reduce((s, g) => s + g, 0) / gaps.length;
            detectedFreq = avgGap <= 9 ? "weekly" : avgGap <= 20 ? "biweekly" : "monthly";
          }
        }
      }

      if (detectedFreq === "weekly") {
        const amt =
          avgDepAmt > 0
            ? avgDepAmt
            : state.paycheck.netWeekly > 0
            ? round2(state.paycheck.netWeekly)
            : round2(state.paycheck.netMonthly / Math.max(1, weekdayDays.length));
        for (const d of activeWeekdayDays) {
          if (amt <= 0) continue;
          scheduledIncomes.push({
            id: `inc-payday-${d}`,
            name: `${weekdayName} Payday`,
            day: d,
            amount: amt,
          });
        }
      } else if (detectedFreq === "biweekly") {
        const amt =
          avgDepAmt > 0
            ? avgDepAmt
            : state.paycheck.netBiweekly > 0
            ? round2(state.paycheck.netBiweekly)
            : round2(state.paycheck.netMonthly / 2);
        // Anchor biweekly cycle onto the latest direct deposit weekday (or first payday of month)
        let parityAnchorMs = new Date(year, month, weekdayDays[0], 12, 0, 0).getTime();
        if (sortedDeps.length > 0) {
          const latestDepDate = new Date(`${sortedDeps[sortedDeps.length - 1].date}T12:00:00`);
          const diffToWeekday = (paydayWeekday - latestDepDate.getDay() + 7) % 7;
          const shifted = new Date(latestDepDate);
          shifted.setDate(shifted.getDate() + (diffToWeekday <= 3 ? diffToWeekday : diffToWeekday - 7));
          parityAnchorMs = shifted.getTime();
        }
        for (const d of activeWeekdayDays) {
          if (amt <= 0) continue;
          const curMs = new Date(year, month, d, 12, 0, 0).getTime();
          const weeksDiff = Math.round((curMs - parityAnchorMs) / (7 * 86_400_000));
          if (Math.abs(weeksDiff) % 2 === 0) {
            scheduledIncomes.push({
              id: `inc-payday-${d}`,
              name: `${weekdayName} Payday`,
              day: d,
              amount: amt,
            });
          }
        }
      } else {
        const amt = avgDepAmt > 0 ? avgDepAmt : round2(state.paycheck.netMonthly);
        if (amt > 0 && activeWeekdayDays.length > 0) {
          scheduledIncomes.push({
            id: `inc-payday-${activeWeekdayDays[0]}`,
            name: `${weekdayName} Payday`,
            day: activeWeekdayDays[0],
            amount: amt,
          });
        }
      }
    }
  } else if (directDeposits.length > 0) {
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
  const liveLiquidCash = round2(
    state.bankAccounts
      .filter((a) => a.isLiquid)
      .reduce((sum, a) => sum + Math.max(0, a.balance), 0)
  );
  const startingLiquidCash =
    chainedOpeningCash !== undefined ? round2(chainedOpeningCash) : liveLiquidCash;
  const incomeByDay = new Array<number>(daysInMonth + 1).fill(0);
  const expenseByDay = new Array<number>(daysInMonth + 1).fill(0);
  const expensesListByDay = new Map<number, ScheduledExpenseEvent[]>();
  const incomesListByDay = new Map<number, ScheduledIncomeEvent[]>();

  for (const inc of scheduledIncomes) {
    if (inc.day >= activeStartDay) {
      incomeByDay[inc.day] += inc.amount;
    }
    const list = incomesListByDay.get(inc.day) ?? [];
    list.push(inc);
    incomesListByDay.set(inc.day, list);
  }
  for (const exp of scheduledExpenses) {
    if (exp.day >= activeStartDay) {
      expenseByDay[exp.day] += exp.amount;
    }
    const list = expensesListByDay.get(exp.day) ?? [];
    list.push(exp);
    expensesListByDay.set(exp.day, list);
  }
  const projectedIncomeTotal = round2(
    scheduledIncomes
      .filter((inc) => inc.day >= activeStartDay)
      .reduce((s, inc) => s + inc.amount, 0)
  );

  const cardPayByDay = new Array<number>(daysInMonth + 1).fill(0);
  const personalDebtByDay = new Array<number>(daysInMonth + 1).fill(0);
  const computeCashCurve = (extraPayDay = 0, extraPayAmt = 0): number[] => {
    const curve = new Array<number>(daysInMonth + 1).fill(startingLiquidCash);
    let bal = startingLiquidCash;
    for (let d = 1; d <= daysInMonth; d++) {
      if (d < activeStartDay) {
        curve[d] = round2(bal);
        continue;
      }
      bal =
        bal +
        incomeByDay[d] -
        expenseByDay[d] -
        personalDebtByDay[d] -
        cardPayByDay[d];
      if (d === extraPayDay) {
        bal -= extraPayAmt;
      }
      curve[d] = round2(bal);
    }
    return curve;
  };

  let monthEndReserve = 0;
  if (
    preventNegativeCash &&
    paydayWeekday != null &&
    !options?._skipNextMonthLookahead &&
    activeStartDay <= daysInMonth
  ) {
    const nextDate = new Date(year, month + 1, 1);
    const nextPlan = computeOptimalCardPaymentPlan(
      state,
      0,
      strategy,
      nextDate.getFullYear(),
      nextDate.getMonth(),
      referenceDate,
      {
        ...options,
        openingCashOverride: 0,
        personalDebtMonthlyBudget: 0,
        preventNegativeCash: false,
        _skipNextMonthLookahead: true,
      }
    );
    if (nextPlan.minProjectedCash < 0) {
      monthEndReserve = round2(-nextPlan.minProjectedCash);
    }
  }

  const getMaxPayableOnDay = (d: number, cushion = 0): number => {
    if (d < activeStartDay || d > daysInMonth) return 0;
    const curve = computeCashCurve();
    let minAfter = d === daysInMonth ? curve[d] - monthEndReserve : curve[d];
    for (let k = d; k <= daysInMonth; k++) {
      const effectiveBal = k === daysInMonth ? curve[k] - monthEndReserve : curve[k];
      if (effectiveBal < minAfter) minAfter = effectiveBal;
    }
    return Math.max(0, round2(minAfter - cushion));
  };

  // 4.5. Schedule Personal Debt Payment Budget on the final paycheck day of the month (starting personalDebtStartYm)
  let personalDebtPlanned = 0;
  let personalDebtScheduled = 0;
  let personalDebtDay: number | null = null;
  if (personalDebtMonthlyBudget > 0 && ymPrefix >= personalDebtStartYm) {
    const finalPayDay =
      scheduledIncomes.length > 0
        ? scheduledIncomes[scheduledIncomes.length - 1].day
        : activeWeekdayDays.length > 0
        ? activeWeekdayDays[activeWeekdayDays.length - 1]
        : null;
    if (finalPayDay != null && finalPayDay >= activeStartDay) {
      personalDebtPlanned = personalDebtMonthlyBudget;
      personalDebtDay = finalPayDay;
      const availableForPersonal = preventNegativeCash
        ? getMaxPayableOnDay(finalPayDay, 0)
        : personalDebtMonthlyBudget;
      personalDebtScheduled = round2(
        Math.min(personalDebtMonthlyBudget, availableForPersonal)
      );
      if (personalDebtScheduled > 0) {
        personalDebtByDay[finalPayDay] = personalDebtScheduled;
      }
    }
  }
  const personalDebtAdjustedBy = round2(
    Math.max(0, personalDebtPlanned - personalDebtScheduled)
  );

  // 5. Schedule card payments (Weekly Payday mode when paydayWeekday != null, else single optimal date per card)
  const cardsToSchedule = [...activeCards].sort(
    (a, b) => clampDay(a.dueDay, daysInMonth) - clampDay(b.dueDay, daysInMonth) || b.apr - a.apr
  );

  const SAFETY_BUFFER = 250;
  const cardPayments: OptimalCardPayment[] = [];
  const paysByDay = new Map<number, OptimalCardPayment[]>();
  const paydaySchedule: PaydayWeekPlan[] = [];

  if (paydayWeekday != null && activeWeekdayDays.length > 0) {
    // 5A. Assign each card's required minimum to a safe payday weekday on or before its due date
    const minSlotByDay = new Map<number, Map<number, number>>();
    for (const d of activeWeekdayDays) minSlotByDay.set(d, new Map());
    const minAssignedDayByCard = new Map<number, number>();
    let totalAssignedMins = 0;

    for (const card of cardsToSchedule) {
      const dueDay = clampDay(card.dueDay, daysInMonth);
      const minReq = round2(Math.min(allocById.get(card.id) ?? 0, minById.get(card.id) ?? 0));
      if (minReq <= 0) {
        const eligible = activeWeekdayDays.filter((d) => d <= dueDay);
        minAssignedDayByCard.set(
          card.id,
          eligible.length > 0 ? eligible[eligible.length - 1] : activeWeekdayDays[0]
        );
        continue;
      }

      const eligible = activeWeekdayDays.filter((d) => d <= dueDay);
      const candidateDays = eligible.length > 0 ? eligible : [activeWeekdayDays[0]];

      if (preventNegativeCash) {
        const affordableSingle = candidateDays.filter(
          (d) => getMaxPayableOnDay(d, 0) >= minReq - 0.005
        );
        if (affordableSingle.length > 0) {
          let bestThu = affordableSingle[0];
          let bestScore = -Infinity;
          for (const d of affordableSingle) {
            const curve = computeCashCurve(d, minReq);
            let minCycleAfter = curve[d];
            for (let k = d; k <= daysInMonth; k++) {
              if (curve[k] < minCycleAfter) minCycleAfter = curve[k];
            }
            const leadDays = dueDay - d;
            let score = 0;
            if (minCycleAfter < SAFETY_BUFFER) {
              score -= 50_000 + (SAFETY_BUFFER - minCycleAfter) * 5;
            } else {
              score += Math.min(2000, minCycleAfter * 0.25);
            }
            if (leadDays >= 2 && leadDays <= 8) score += 1_500;
            else if (leadDays > 8) score += Math.max(0, 900 - (leadDays - 8) * 60);
            else if (leadDays < 0) score -= 2_000;
            if (expenseByDay[d] > 0) score -= 1_200;
            if (incomeByDay[d] > 0) score += 450;

            if (score > bestScore) {
              bestScore = score;
              bestThu = d;
            }
          }
          const dayMap = minSlotByDay.get(bestThu)!;
          dayMap.set(card.id, round2((dayMap.get(card.id) ?? 0) + minReq));
          cardPayByDay[bestThu] = round2(cardPayByDay[bestThu] + minReq);
          minAssignedDayByCard.set(card.id, bestThu);
          totalAssignedMins = round2(totalAssignedMins + minReq);
        } else {
          // Split/defer minimum across safe Thursdays (due-date Thursdays first, then later Thursdays) without going negative
          let remMin = minReq;
          const orderedDays = [
            ...candidateDays,
            ...activeWeekdayDays.filter((d) => !candidateDays.includes(d)),
          ];
          for (const d of orderedDays) {
            if (remMin <= 0.005) break;
            const avail = getMaxPayableOnDay(d, 0);
            const payNow = round2(Math.min(remMin, avail));
            if (payNow > 0) {
              const dayMap = minSlotByDay.get(d)!;
              dayMap.set(card.id, round2((dayMap.get(card.id) ?? 0) + payNow));
              cardPayByDay[d] = round2(cardPayByDay[d] + payNow);
              if (!minAssignedDayByCard.has(card.id)) {
                minAssignedDayByCard.set(card.id, d);
              }
              totalAssignedMins = round2(totalAssignedMins + payNow);
              remMin = round2(remMin - payNow);
            }
          }
          if (!minAssignedDayByCard.has(card.id)) {
            minAssignedDayByCard.set(card.id, candidateDays[0]);
          }
        }
      } else {
        let bestThu = candidateDays[0];
        let bestScore = -Infinity;
        for (const d of candidateDays) {
          const curve = computeCashCurve(d, minReq);
          let minCycleAfter = curve[d];
          for (let k = d; k <= daysInMonth; k++) {
            if (curve[k] < minCycleAfter) minCycleAfter = curve[k];
          }
          const leadDays = dueDay - d;
          let score = 0;
          if (minCycleAfter < 0) {
            score -= 1_000_000 + Math.abs(minCycleAfter) * 10;
          } else if (minCycleAfter < SAFETY_BUFFER) {
            score -= 50_000 + (SAFETY_BUFFER - minCycleAfter) * 5;
          } else {
            score += Math.min(2000, minCycleAfter * 0.25);
          }
          if (leadDays >= 2 && leadDays <= 8) score += 1_500;
          else if (leadDays > 8) score += Math.max(0, 900 - (leadDays - 8) * 60);
          else if (leadDays < 0) score -= 2_000;
          if (expenseByDay[d] > 0) score -= 1_200;
          if (incomeByDay[d] > 0) score += 450;

          if (score > bestScore) {
            bestScore = score;
            bestThu = d;
          }
        }

        const dayMap = minSlotByDay.get(bestThu)!;
        dayMap.set(card.id, round2((dayMap.get(card.id) ?? 0) + minReq));
        cardPayByDay[bestThu] = round2(cardPayByDay[bestThu] + minReq);
        minAssignedDayByCard.set(card.id, bestThu);
        totalAssignedMins = round2(totalAssignedMins + minReq);
      }
    }

    // 5B. Distribute extra debt paydown budget across EVERY active payday weekday in the month
    const totalAllocated = round2(
      Array.from(allocById.values()).reduce((s, v) => s + v, 0)
    );
    let remainingExtraToDistribute = round2(Math.max(0, totalAllocated - totalAssignedMins));
    const extraAmtByDay = new Map<number, number>();
    for (const d of activeWeekdayDays) extraAmtByDay.set(d, 0);

    const getDayTotal = (d: number): number => {
      const mins = Array.from(minSlotByDay.get(d)?.values() ?? []).reduce((s, v) => s + v, 0);
      return round2(mins + (extraAmtByDay.get(d) ?? 0));
    };

    const targetWeeklyTotal = round2(totalAllocated / activeWeekdayDays.length);

    // Pass 1: Aim for an even weekly target on each payday preserving the $250 cushion
    for (const d of activeWeekdayDays) {
      if (remainingExtraToDistribute <= 0) break;
      const desired = Math.max(0, round2(targetWeeklyTotal - getDayTotal(d)));
      if (desired <= 0) continue;
      const headroom = getMaxPayableOnDay(d, SAFETY_BUFFER);
      const add = round2(Math.min(remainingExtraToDistribute, desired, headroom));
      if (add > 0) {
        extraAmtByDay.set(d, round2((extraAmtByDay.get(d) ?? 0) + add));
        cardPayByDay[d] = round2(cardPayByDay[d] + add);
        remainingExtraToDistribute = round2(remainingExtraToDistribute - add);
      }
    }

    // Pass 2: Allocate any remaining extra to paydays with remaining $250-cushion headroom (least loaded first)
    let guard = 0;
    while (remainingExtraToDistribute > 0.01 && guard < 40) {
      guard++;
      const withHeadroom = activeWeekdayDays
        .map((d) => ({ d, total: getDayTotal(d), headroom: getMaxPayableOnDay(d, SAFETY_BUFFER) }))
        .filter((x) => x.headroom > 0.01)
        .sort((a, b) => a.total - b.total || a.d - b.d);
      if (withHeadroom.length === 0) break;

      const pick = withHeadroom[0];
      const step = round2(
        Math.min(
          remainingExtraToDistribute,
          pick.headroom,
          Math.max(10, round2(remainingExtraToDistribute / withHeadroom.length))
        )
      );
      if (step <= 0) break;
      extraAmtByDay.set(pick.d, round2((extraAmtByDay.get(pick.d) ?? 0) + step));
      cardPayByDay[pick.d] = round2(cardPayByDay[pick.d] + step);
      remainingExtraToDistribute = round2(remainingExtraToDistribute - step);
    }

    // Pass 3: Use remaining non-negative cash above $0 floor (never go negative when preventNegativeCash is true)
    if (remainingExtraToDistribute > 0.01 && preventNegativeCash) {
      let zeroFloorGuard = 0;
      while (remainingExtraToDistribute > 0.01 && zeroFloorGuard < 40) {
        zeroFloorGuard++;
        const withCash = activeWeekdayDays
          .map((d) => ({ d, total: getDayTotal(d), headroom: getMaxPayableOnDay(d, 0) }))
          .filter((x) => x.headroom > 0.01)
          .sort((a, b) => a.total - b.total || a.d - b.d);
        if (withCash.length === 0) break;

        const pick = withCash[0];
        const step = round2(
          Math.min(
            remainingExtraToDistribute,
            pick.headroom,
            Math.max(10, round2(remainingExtraToDistribute / withCash.length))
          )
        );
        if (step <= 0) break;
        extraAmtByDay.set(pick.d, round2((extraAmtByDay.get(pick.d) ?? 0) + step));
        cardPayByDay[pick.d] = round2(cardPayByDay[pick.d] + step);
        remainingExtraToDistribute = round2(remainingExtraToDistribute - step);
      }
    } else if (remainingExtraToDistribute > 0.01 && !preventNegativeCash) {
      const sortedByLoad = [...activeWeekdayDays].sort((a, b) => getDayTotal(a) - getDayTotal(b) || a - b);
      let idx = 0;
      while (remainingExtraToDistribute > 0.01 && idx < sortedByLoad.length * 4) {
        const d = sortedByLoad[idx % sortedByLoad.length];
        const remainingSlots = Math.max(1, sortedByLoad.length - (idx % sortedByLoad.length));
        const add =
          idx >= sortedByLoad.length - 1 && remainingExtraToDistribute <= 0.05
            ? remainingExtraToDistribute
            : round2(Math.min(remainingExtraToDistribute, remainingExtraToDistribute / remainingSlots));
        if (add > 0) {
          extraAmtByDay.set(d, round2((extraAmtByDay.get(d) ?? 0) + add));
          cardPayByDay[d] = round2(cardPayByDay[d] + add);
          remainingExtraToDistribute = round2(remainingExtraToDistribute - add);
        }
        idx++;
      }
    }

    // 5C. Assign each Thursday's extra budget across cards in strategy priority order (cascading when a card hits $0)
    const remBalByCard = new Map<number, number>(
      activeCards.map((c) => [c.id, round2(c.balance)])
    );
    const totalScheduledByCard = new Map<number, number>();
    const minScheduledByCard = new Map<number, number>();
    const extraScheduledByCard = new Map<number, number>();
    const scheduleNotesByCard = new Map<number, string[]>();
    const firstPayDayByCard = new Map<number, number>();

    const finalCurvePreview = computeCashCurve();

    for (let i = 0; i < activeWeekdayDays.length; i++) {
      const d = activeWeekdayDays[i];
      const nextPayday = i + 1 < activeWeekdayDays.length ? activeWeekdayDays[i + 1] : daysInMonth + 1;
      const minMap = minSlotByDay.get(d)!;
      let extraPool = round2(extraAmtByDay.get(d) ?? 0);

      const perCardOnDay = new Map<number, { minPortion: number; extraPortion: number }>();

      for (const c of sortedForPriority) {
        const m = round2(minMap.get(c.id) ?? 0);
        if (m > 0) {
          const curRem = remBalByCard.get(c.id) ?? 0;
          const appliedMin = round2(Math.min(m, curRem));
          if (appliedMin > 0) {
            remBalByCard.set(c.id, round2(curRem - appliedMin));
            perCardOnDay.set(c.id, { minPortion: appliedMin, extraPortion: 0 });
          }
        }
      }

      if (extraPool > 0) {
        for (const c of sortedForPriority) {
          if (extraPool <= 0.005) break;
          const curRem = remBalByCard.get(c.id) ?? 0;
          if (curRem <= 0) continue;
          const add = round2(Math.min(curRem, extraPool));
          if (add > 0) {
            remBalByCard.set(c.id, round2(curRem - add));
            extraPool = round2(extraPool - add);
            const existing = perCardOnDay.get(c.id) ?? { minPortion: 0, extraPortion: 0 };
            perCardOnDay.set(c.id, {
              minPortion: existing.minPortion,
              extraPortion: round2(existing.extraPortion + add),
            });
          }
        }
      }

      const dayPayments: PaydayCardPaymentItem[] = [];
      const calPayItems: OptimalCardPayment[] = [];
      let dayTotalPaid = 0;

      for (const c of sortedForPriority) {
        const entry = perCardOnDay.get(c.id);
        if (!entry) continue;
        const amt = round2(entry.minPortion + entry.extraPortion);
        if (amt <= 0) continue;
        dayTotalPaid = round2(dayTotalPaid + amt);

        const dueDay = clampDay(c.dueDay, daysInMonth);
        const remAfter = round2(remBalByCard.get(c.id) ?? 0);
        dayPayments.push({
          cardId: c.id,
          cardName: c.name,
          last4: c.last4,
          amount: amt,
          minPortion: entry.minPortion,
          extraPortion: entry.extraPortion,
          remainingAfter: remAfter,
          dueDay,
          coversDueSoon: dueDay >= d && dueDay < nextPayday,
        });

        totalScheduledByCard.set(c.id, round2((totalScheduledByCard.get(c.id) ?? 0) + amt));
        minScheduledByCard.set(
          c.id,
          round2((minScheduledByCard.get(c.id) ?? 0) + entry.minPortion)
        );
        extraScheduledByCard.set(
          c.id,
          round2((extraScheduledByCard.get(c.id) ?? 0) + entry.extraPortion)
        );
        if (!firstPayDayByCard.has(c.id)) {
          firstPayDayByCard.set(c.id, d);
        }
        const notes = scheduleNotesByCard.get(c.id) ?? [];
        notes.push(`${formatDayShort(monthShort, d)} (${fmtShortCurrency(amt)})`);
        scheduleNotesByCard.set(c.id, notes);

        const cashAfterDay = finalCurvePreview[d] ?? startingLiquidCash;
        let minUntilNext = cashAfterDay;
        for (let k = d; k < nextPayday && k <= daysInMonth; k++) {
          if (finalCurvePreview[k] < minUntilNext) minUntilNext = finalCurvePreview[k];
        }
        calPayItems.push({
          cardId: c.id,
          cardName: c.name,
          last4: c.last4,
          balance: c.balance,
          apr: c.apr,
          utilizationPct:
            c.creditLimit > 0 ? round2((c.balance / c.creditLimit) * 100) : 0,
          minPayment: entry.minPortion,
          recommendedAmount: amt,
          extraAmount: entry.extraPortion,
          dueDay,
          recommendedPayDay: d,
          daysBeforeDue: dueDay - d,
          projectedCashAfterPay: round2(cashAfterDay),
          lowestCycleCashAfter: round2(minUntilNext),
          cashRisk: minUntilNext < 0,
          reason:
            entry.minPortion > 0 && entry.extraPortion > 0
              ? `Payday installment: $${entry.minPortion.toFixed(0)} min + $${entry.extraPortion.toFixed(0)} extra · bal after $${remAfter.toLocaleString("en-US")}`
              : entry.minPortion > 0
              ? `Covers minimum due (Day ${dueDay}) · bal after $${remAfter.toLocaleString("en-US")}`
              : `Extra paydown (${strategy}) · bal after $${remAfter.toLocaleString("en-US")}`,
        });
      }

      if (calPayItems.length > 0) {
        paysByDay.set(d, calPayItems);
      }

      const expensesWindow = scheduledExpenses.filter(
        (ex) => ex.day >= d && ex.day < nextPayday
      );
      const expensesTotalWindow = round2(
        expensesWindow.reduce((s, ex) => s + ex.amount, 0)
      );
      const cashAfterPay = round2(finalCurvePreview[d] ?? startingLiquidCash);
      const personalOnDay = round2(personalDebtByDay[d] ?? 0);
      const cashBeforePay = round2(cashAfterPay + dayTotalPaid + personalOnDay);
      let lowestCashUntilNextPayday = cashAfterPay;
      for (let k = d; k < nextPayday && k <= daysInMonth; k++) {
        if (finalCurvePreview[k] < lowestCashUntilNextPayday) {
          lowestCashUntilNextPayday = finalCurvePreview[k];
        }
      }

      const dowLabel = new Date(year, month, d).toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
      });

      paydaySchedule.push({
        day: d,
        dateIso: `${ymPrefix}-${String(d).padStart(2, "0")}`,
        label: dowLabel,
        paycheckInflow: round2(incomeByDay[d] ?? 0),
        expensesBeforeNextPayday: expensesWindow,
        expensesTotalBeforeNextPayday: expensesTotalWindow,
        personalDebtPayment: personalOnDay,
        totalCardPayment: dayTotalPaid,
        cashBeforePay,
        cashAfterPay,
        lowestCashUntilNextPayday: round2(lowestCashUntilNextPayday),
        cashRisk: lowestCashUntilNextPayday < 0,
        payments: dayPayments,
      });
    }

    // Build per-card monthly summary rows
    for (const card of cardsToSchedule) {
      const dueDay = clampDay(card.dueDay, daysInMonth);
      const minReq = round2(minById.get(card.id) ?? 0);
      const recommendedAmount = round2(totalScheduledByCard.get(card.id) ?? 0);
      const extraAmount = round2(extraScheduledByCard.get(card.id) ?? 0);
      const primaryPayDay =
        firstPayDayByCard.get(card.id) ??
        minAssignedDayByCard.get(card.id) ??
        activeWeekdayDays[0];
      const utilizationPct =
        card.creditLimit > 0 ? round2((card.balance / card.creditLimit) * 100) : 0;

      const cashAfterPrimary = finalCurvePreview[primaryPayDay] ?? startingLiquidCash;
      let minCycleAfter = cashAfterPrimary;
      for (let k = primaryPayDay; k <= daysInMonth; k++) {
        if (finalCurvePreview[k] < minCycleAfter) minCycleAfter = finalCurvePreview[k];
      }
      const cashRisk = minCycleAfter < 0;
      const notes = scheduleNotesByCard.get(card.id) ?? [];

      const reason =
        recommendedAmount <= 0
          ? "No payment allocated under current budget."
          : `${notes.join(", ")} · ${
              dueDay < activeWeekdayDays[0]
                ? `Due Day ${dueDay} is before 1st active payday (${formatDayShort(monthShort, activeWeekdayDays[0])})`
                : `leaves $${Math.round(minCycleAfter).toLocaleString("en-US")} min cash cushion`
            }`;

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
        recommendedPayDay: primaryPayDay,
        daysBeforeDue: dueDay - primaryPayDay,
        projectedCashAfterPay: round2(cashAfterPrimary),
        lowestCycleCashAfter: round2(minCycleAfter),
        cashRisk,
        reason,
      });
    }
  } else {
    // Legacy / non-weekday optimal single-date per card mode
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
        if (preventNegativeCash) {
          cardPayByDay[bestDay] = round2(cardPayByDay[bestDay] - recommendedAmount);
          const maxAvail = getMaxPayableOnDay(bestDay, 0);
          const capped = round2(Math.min(recommendedAmount, maxAvail));
          cardPayByDay[bestDay] = round2(cardPayByDay[bestDay] + capped);
          if (capped < recommendedAmount) {
            const diff = round2(recommendedAmount - capped);
            bestCashAfter = round2(bestCashAfter + diff);
            bestMinAfter = round2(bestMinAfter + diff);
          }
        }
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

    for (const p of cardPayments) {
      if (p.recommendedAmount <= 0) continue;
      const list = paysByDay.get(p.recommendedPayDay) ?? [];
      list.push(p);
      paysByDay.set(p.recommendedPayDay, list);
    }
  }

  // Order action table by priority / recommended amount descending
  cardPayments.sort((a, b) => b.recommendedAmount - a.recommendedAmount || a.dueDay - b.dueDay);

  // Final daily cash curve after all scheduled card payments
  const finalCurve = computeCashCurve();
  const minScanStart = Math.min(daysInMonth, activeStartDay);
  let minProjectedCash = finalCurve[minScanStart] ?? startingLiquidCash;
  for (let d = minScanStart; d <= daysInMonth; d++) {
    if (finalCurve[d] < minProjectedCash) minProjectedCash = finalCurve[d];
  }
  const endingCash = round2(finalCurve[daysInMonth] ?? startingLiquidCash);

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

  const totalCardBudgetScheduled = round2(
    cardPayments.reduce((s, p) => s + p.recommendedAmount, 0)
  );
  const totalAllocatedTarget = round2(
    Array.from(allocById.values()).reduce((s, v) => s + v, 0)
  );
  const cardBudgetAdjustedBy = round2(
    Math.max(0, totalAllocatedTarget - totalCardBudgetScheduled)
  );

  const calendarDays: CalendarDayCell[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const openingCash =
      d === 1 ? startingLiquidCash : round2(finalCurve[d - 1] ?? startingLiquidCash);
    calendarDays.push({
      day: d,
      dateIso: `${ymPrefix}-${String(d).padStart(2, "0")}`,
      isPastDay: d < activeStartDay,
      openingCash,
      cardDues: cardDuesByDay.get(d) ?? [],
      recommendedPays: paysByDay.get(d) ?? [],
      expenses: expensesListByDay.get(d) ?? [],
      incomes: incomesListByDay.get(d) ?? [],
      personalDebtPayment: round2(personalDebtByDay[d] ?? 0),
      projectedCash: finalCurve[d] ?? startingLiquidCash,
    });
  }

  return {
    year,
    month,
    monthLabel,
    daysInMonth,
    startingCash: startingLiquidCash,
    endingCash,
    projectedIncomeTotal,
    upcomingExpensesTotal,
    totalMinimums,
    totalCardDebt,
    requestedCardBudget: safeBudget,
    totalCardBudget: totalCardBudgetScheduled,
    cardBudgetAdjustedBy,
    personalDebtPlanned,
    personalDebtScheduled,
    personalDebtAdjustedBy,
    personalDebtDay,
    unallocatedExtra,
    budgetShortfall,
    totalScheduledExpenses,
    scheduledExpenses,
    scheduledIncomes,
    cardPayments,
    paydayWeekday,
    paydaySchedule,
    calendarDays,
    minProjectedCash: round2(minProjectedCash),
    budgetsWithDueDateCount,
    budgetsTotalCount: state.budgets.length,
    strategyUsed: strategy,
  };
}
