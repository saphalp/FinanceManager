"use client";

import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  History,
  Pencil,
  Percent,
  Plus,
  SlidersHorizontal,
  Trash2,
  Users,
} from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";
import {
  computeBudgetCategoryCardOptimizer,
  computeFinancialSummary,
  computeRecordedDebtPayments,
  DebtStrategy,
  simulateDebtPayoff,
} from "@/lib/finance-engine";
import { computeOptimalCardPaymentPlan } from "@/lib/card-payment-planner";
import { computeUpcomingBills } from "@/lib/dashboard-engine";
import { fmtCurrency, fmtCurrencyExact } from "@/lib/format";
import { SPEND_CATEGORY_LABELS } from "@/lib/categories";
import { DebtPaydownChart } from "@/components/Charts";
import { CardRewards, CreditCard, PersonalDebt } from "@/lib/types";

const DEFAULT_REWARDS: CardRewards = {
  groceries: 1,
  dining: 1,
  gas: 1,
  travel: 1,
  streaming: 1,
  online: 1,
  other: 1,
};

function DebtsContent() {
  const searchParams = useSearchParams();
  const qpView = searchParams.get("view");
  const initialView: "accounts" | "calendar" | "optimizer" =
    qpView === "optimizer"
      ? "optimizer"
      : qpView === "calendar"
      ? "calendar"
      : "accounts";

  const {
    state,
    loading,
    todayIso,
    refDate: refDateObj,
    patchFinance,
    saveCard,
    deleteCard,
    savePersonalDebt,
    deletePersonalDebt,
    recordDebtPayment,
    saving,
  } = useFinance();

  const [viewMode, setViewMode] = useState<"accounts" | "calendar" | "optimizer">(initialView);
  const [strategy, setStrategy] = useState<DebtStrategy>("avalanche");
  const [paydayWeekday, setPaydayWeekday] = useState<number | null>(3); // 3 = Wednesday
  const [weeklyTakeHomePay, setWeeklyTakeHomePay] = useState<number>(1400);
  const [personalDebtMonthEndBudget, setPersonalDebtMonthEndBudget] = useState<number>(1000);
  const [customCardTotalBudget, setCustomCardTotalBudget] = useState<number | null>(null);
  const [calYM, setCalYM] = useState<{ year: number; month: number } | null>(null);
  const [selectedCalDay, setSelectedCalDay] = useState<number | null>(null);
  const [iouTab, setIouTab] = useState<"owed_by_me" | "owed_to_me">("owed_by_me");

  const [editingCard, setEditingCard] = useState<Partial<CreditCard> | null>(null);
  const [editingAuto, setEditingAuto] = useState(false);
  const [autoDraft, setAutoDraft] = useState<{
    lender: string;
    vehicleName: string;
    currentBalance: number;
    originalAmount: number;
    apr: number;
    monthlyPayment: number;
    dueDay: number;
    estimatedVehicleValue: number;
  } | null>(null);

  const [editingPerson, setEditingPerson] = useState<Partial<PersonalDebt> | null>(null);
  const [payTarget, setPayTarget] = useState<{
    type: "personal" | "auto" | "card";
    id: number;
    name: string;
    balance: number;
    suggestedAmount?: number;
  } | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payNote, setPayNote] = useState("");
  const [calendarAmountDrafts, setCalendarAmountDrafts] = useState<Record<string, string>>({});

  const activeCalYear = calYM?.year ?? refDateObj.getFullYear();
  const activeCalMonth = calYM?.month ?? refDateObj.getMonth();

  const summary = useMemo(() => (state ? computeFinancialSummary(state) : null), [state]);
  const optimizer = useMemo(
    () =>
      state
        ? computeBudgetCategoryCardOptimizer(state.creditCards, state.budgets, state.transactions)
        : null,
    [state]
  );
  const recordedPayments = useMemo(
    () => (state ? computeRecordedDebtPayments(state) : []),
    [state]
  );
  const totalCardMinimums = useMemo(() => {
    if (!state) return 0;
    return Math.round(
      state.creditCards.reduce(
        (s, c) => s + (c.balance > 0 ? Math.min(c.balance, Math.max(0, c.minPayment)) : 0),
        0
      ) * 100
    ) / 100;
  }, [state]);

  const activeCardTotalBudget =
    customCardTotalBudget ??
    Math.max(
      3000,
      Math.round((totalCardMinimums + (state?.taxSettings.monthlyExtraDebtBudget ?? 3000)) * 100) /
        100
    );
  const activeExtra = Math.max(0, Math.round((activeCardTotalBudget - totalCardMinimums) * 100) / 100);

  const scheduleStartDateIso = todayIso > "2026-12-16" ? todayIso : "2026-12-16";

  const activeOwedPersonalDebts = useMemo(() => {
    if (!state) return [];
    return state.personalDebts.filter(
      (d) => (d.direction ?? "owed_by_me") === "owed_by_me" && d.balance > 0
    );
  }, [state]);

  const activePersonalDebtTotal = useMemo(
    () => activeOwedPersonalDebts.reduce((s, d) => s + d.balance, 0),
    [activeOwedPersonalDebts]
  );
  const firstOwedPersonalDebt = activeOwedPersonalDebts[0] ?? null;

  const cardPlan = useMemo(() => {
    if (!state) return null;
    const cardStrategy = strategy === "personal_first" ? "avalanche" : strategy;
    return computeOptimalCardPaymentPlan(
      state,
      activeCardTotalBudget,
      cardStrategy,
      activeCalYear,
      activeCalMonth,
      refDateObj,
      {
        paydayWeekday,
        weeklyPaycheckAmount: paydayWeekday !== null ? weeklyTakeHomePay : null,
        scheduleStartDateIso,
        preventNegativeCash: true,
        personalDebtMonthlyBudget: personalDebtMonthEndBudget,
        personalDebtStartYm: "2027-01",
      }
    );
  }, [
    state,
    activeCardTotalBudget,
    strategy,
    activeCalYear,
    activeCalMonth,
    refDateObj,
    paydayWeekday,
    weeklyTakeHomePay,
    scheduleStartDateIso,
    personalDebtMonthEndBudget,
  ]);

  const effectiveSimExtra = useMemo(() => {
    const guardedCardExtra = cardPlan
      ? Math.max(
          0,
          Math.round(
            (cardPlan.totalCardBudget + cardPlan.loggedCardTotalThisMonth - totalCardMinimums) *
              100
          ) / 100
        )
      : activeExtra;
    const personalExtra = activePersonalDebtTotal > 0 ? personalDebtMonthEndBudget : 0;
    return Math.round((guardedCardExtra + personalExtra) * 100) / 100;
  }, [
    cardPlan,
    totalCardMinimums,
    activeExtra,
    activePersonalDebtTotal,
    personalDebtMonthEndBudget,
  ]);

  const avalancheSim = useMemo(() => {
    if (!state) return null;
    return simulateDebtPayoff(
      state.creditCards,
      state.autoLoan,
      state.personalDebts,
      "avalanche",
      effectiveSimExtra,
      true
    );
  }, [state, effectiveSimExtra]);

  const snowballSim = useMemo(() => {
    if (!state) return null;
    return simulateDebtPayoff(
      state.creditCards,
      state.autoLoan,
      state.personalDebts,
      "snowball",
      effectiveSimExtra,
      true
    );
  }, [state, effectiveSimExtra]);

  const activeSim = useMemo(() => {
    if (!state) return null;
    if (strategy === "avalanche") return avalancheSim;
    if (strategy === "snowball") return snowballSim;
    return simulateDebtPayoff(
      state.creditCards,
      state.autoLoan,
      state.personalDebts,
      strategy,
      effectiveSimExtra,
      true
    );
  }, [state, strategy, effectiveSimExtra, avalancheSim, snowballSim]);

  const upcomingBills = useMemo(
    () => (state ? computeUpcomingBills(state, 31, refDateObj) : []),
    [state, refDateObj]
  );

  if (
    loading ||
    !state ||
    !summary ||
    !optimizer ||
    !avalancheSim ||
    !snowballSim ||
    !activeSim ||
    !cardPlan
  ) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
        <div className="h-64 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
      </div>
    );
  }

  const interestAdvantage = Math.max(
    0,
    snowballSim.totalInterestPaid - avalancheSim.totalInterestPaid
  );

  const allocByKey = new Map(activeSim.thisMonthAllocations.map((a) => [a.key, a]));
  const cardPlanById = new Map(cardPlan.cardPayments.map((p) => [p.cardId, p]));

  const firstWeekday = new Date(activeCalYear, activeCalMonth, 1).getDay(); // 0=Sun..6=Sat
  const activeDayNumber =
    selectedCalDay && selectedCalDay <= cardPlan.daysInMonth
      ? selectedCalDay
      : Math.min(refDateObj.getDate(), cardPlan.daysInMonth);
  const selectedDayData =
    cardPlan.calendarDays.find((d) => d.day === activeDayNumber) ?? cardPlan.calendarDays[0];

  const shiftCalendarMonth = (delta: number) => {
    const d = new Date(activeCalYear, activeCalMonth + delta, 1);
    setCalYM({ year: d.getFullYear(), month: d.getMonth() });
    setSelectedCalDay(1);
  };

  const sliderMaxBudget = Math.max(
    5000,
    Math.ceil(Math.max(summary.totalCardsDebt, totalCardMinimums + 3000) / 100) * 100
  );

  const filteredIous = state.personalDebts.filter(
    (p) => (p.direction ?? "owed_by_me") === iouTab
  );

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCard) return;
    await saveCard(editingCard);
    setEditingCard(null);
  };

  const handleSaveAuto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!autoDraft) return;
    await patchFinance({ autoLoan: autoDraft });
    setEditingAuto(false);
  };

  const handleSavePerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPerson) return;
    await savePersonalDebt(editingPerson);
    setEditingPerson(null);
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const amt = Number.parseFloat(payAmount);
    if (Number.isNaN(amt) || amt <= 0) return;
    await recordDebtPayment({
      targetType: payTarget.type,
      targetId: payTarget.id,
      amount: amt,
      note: payNote || "Debt payment",
    });
    setPayTarget(null);
    setPayAmount("");
    setPayNote("");
  };

  return (
    <div className="space-y-6">
      {/* Header + Key Number */}
      <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[#6d6a64]">
              Total Debt &amp; Cards
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-3">
              <h1 className="text-3xl font-bold tracking-tight text-[#171614] tabular-nums">
                {fmtCurrency(summary.totalDebt)}
              </h1>
              <span className="text-xs text-[#6d6a64] tabular-nums">
                Monthly interest cost:{" "}
                <strong className="font-mono text-red-600">
                  {fmtCurrencyExact(summary.monthlyTotalInterestEst)}/mo
                </strong>{" "}
                ({fmtCurrency(summary.monthlyCardInterestEst)} cards +{" "}
                {fmtCurrency(summary.monthlyAutoInterestEst)} auto)
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-[#6d6a64] tabular-nums">
              <span>
                Card utilization:{" "}
                <strong
                  className={
                    summary.overallUtilizationPct > 30 ? "text-red-600" : "text-emerald-600"
                  }
                >
                  {summary.overallUtilizationPct.toFixed(1)}%
                </strong>{" "}
                ({fmtCurrency(summary.totalCardsDebt)} / {fmtCurrency(summary.totalCardsLimit)}, target &lt; 30%)
              </span>
              <span>•</span>
              <span className="font-mono">
                Optimal cashback: {fmtCurrency(optimizer.estimatedAnnualCashback)}/yr
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#e4e1da] bg-[#faf9f6] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("accounts")}
                className={`rounded-md px-2.5 py-1.5 font-medium ${
                  viewMode === "accounts" ? "bg-[#14533c] text-white" : "text-[#5b5853]"
                }`}
              >
                Accounts &amp; Debts
              </button>
              <button
                type="button"
                onClick={() => setViewMode("calendar")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 font-medium ${
                  viewMode === "calendar" ? "bg-[#14533c] text-white" : "text-[#5b5853]"
                }`}
              >
                <Calendar className="h-3 w-3" />
                Calendar &amp; Simulator
              </button>
              <button
                type="button"
                onClick={() => setViewMode("optimizer")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 font-medium ${
                  viewMode === "optimizer" ? "bg-[#14533c] text-white" : "text-[#5b5853]"
                }`}
              >
                <Percent className="h-3 w-3" />
                Cashback Optimizer
              </button>
            </div>
          </div>
        </div>
      </div>

      {viewMode === "calendar" ? (
        <div className="space-y-6">
          {/* Customizer + Debt Payoff Simulator */}
          <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-[#171614]">
                  <SlidersHorizontal className="h-4 w-4 text-[#14533c]" />
                  Credit Card Budget &amp; Payoff Simulator
                </h2>
                <p className="mt-0.5 text-xs text-[#6d6a64]">
                  Pulls current card balances, minimums due, and monthly expenses to schedule weekly payday card payments and payoff speed.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-[#6d6a64]">
                  <span>Payday:</span>
                  <select
                    value={paydayWeekday === null ? "auto" : String(paydayWeekday)}
                    onChange={(e) =>
                      setPaydayWeekday(e.target.value === "auto" ? null : Number(e.target.value))
                    }
                    className="rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-2.5 py-1.5 text-xs font-medium text-[#171614]"
                  >
                    <option value="3">Every Wednesday (Payday)</option>
                    <option value="4">Every Thursday</option>
                    <option value="5">Every Friday</option>
                    <option value="1">Every Monday</option>
                    <option value="auto">Auto (Due-Date Optimal)</option>
                  </select>
                </label>
                {paydayWeekday !== null && (
                  <label className="flex items-center gap-1 rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-2.5 py-1 text-xs text-[#6d6a64]">
                    <span>Take-home:</span>
                    <span className="font-mono text-[#8f8c85]">$</span>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={weeklyTakeHomePay}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setWeeklyTakeHomePay(Number.isFinite(v) ? Math.max(0, v) : 0);
                      }}
                      className="w-16 bg-transparent font-mono text-xs font-semibold text-[#171614] tabular-nums focus:outline-none"
                    />
                    <span>/wk</span>
                  </label>
                )}
                <label className="flex items-center gap-1 rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-2.5 py-1 text-xs text-[#6d6a64]">
                  <span>Personal Debt (Jan+ End):</span>
                  <span className="font-mono text-[#8f8c85]">$</span>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={personalDebtMonthEndBudget}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setPersonalDebtMonthEndBudget(Number.isFinite(v) ? Math.max(0, v) : 0);
                    }}
                    className="w-16 bg-transparent font-mono text-xs font-semibold text-[#171614] tabular-nums focus:outline-none"
                  />
                </label>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    patchFinance({
                      taxSettings: { monthlyExtraDebtBudget: Math.round(activeExtra) },
                    })
                  }
                  className="rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-3 py-1.5 text-xs font-medium text-[#171614] hover:bg-[#efede7] disabled:opacity-50"
                >
                  Save as Default Budget
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-4">
                <div className="rounded-xl border border-[#e4e1da] bg-[#faf9f6] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#171614]">
                      Total Credit Card Pay / Mo
                    </span>
                    <div className="flex items-center gap-1 rounded-lg border border-[#e4e1da] bg-white px-2 py-1">
                      <span className="font-mono text-xs text-[#8f8c85]">$</span>
                      <input
                        type="number"
                        min={0}
                        step={10}
                        value={Math.round(activeCardTotalBudget)}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setCustomCardTotalBudget(Number.isFinite(v) ? Math.max(0, v) : 0);
                        }}
                        className="w-20 bg-transparent text-right font-mono text-sm font-bold text-[#171614] tabular-nums focus:outline-none"
                      />
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={sliderMaxBudget}
                    step={25}
                    value={Math.min(sliderMaxBudget, activeCardTotalBudget)}
                    onChange={(e) => setCustomCardTotalBudget(Number(e.target.value))}
                    className="mt-3 w-full accent-[#14533c]"
                  />
                  <div className="mt-1.5 flex justify-between text-[11px] text-[#6d6a64] tabular-nums">
                    <span>Min required: {fmtCurrency(totalCardMinimums)}</span>
                    <span className="font-mono font-medium text-[#14533c]">
                      +{fmtCurrency(activeExtra)} extra
                    </span>
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] text-[#6d6a64] tabular-nums">
                    <span>
                      {cardPlan.paydaySchedule.length > 0
                        ? `Avg ${fmtCurrency(activeCardTotalBudget / cardPlan.paydaySchedule.length)} / payday (${cardPlan.paydaySchedule.length} wks)`
                        : "Single-date mode"}
                    </span>
                    <span>Expenses due: {fmtCurrency(cardPlan.upcomingExpensesTotal)}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-lg border border-[#e4e1da] bg-white p-2 text-[10px] tabular-nums">
                    <div>
                      <p className="text-[#8f8c85]">Start Checking</p>
                      <p className="font-mono font-semibold text-[#171614]">
                        {fmtCurrency(cardPlan.startingCash)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[#8f8c85]">Paychecks</p>
                      <p className="font-mono font-semibold text-emerald-700">
                        +{fmtCurrency(cardPlan.projectedIncomeTotal)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[#8f8c85]">End Checking</p>
                      <p
                        className={`font-mono font-semibold ${
                          cardPlan.endingCash < 0 ? "text-red-600" : "text-[#14533c]"
                        }`}
                      >
                        {fmtCurrency(cardPlan.endingCash)}
                      </p>
                    </div>
                  </div>
                  {cardPlan.budgetShortfall > 0 && (
                    <p className="mt-2 rounded bg-red-50 px-2 py-1 text-[11px] text-red-700">
                      {fmtCurrency(cardPlan.budgetShortfall)} below required card minimums.
                    </p>
                  )}
                  {(cardPlan.cardBudgetAdjustedBy > 0 || cardPlan.personalDebtAdjustedBy > 0) && (
                    <p className="mt-2 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                      Cash guard (balance ≥ $0): reduced{" "}
                      {cardPlan.cardBudgetAdjustedBy > 0
                        ? `card pays by ${fmtCurrency(cardPlan.cardBudgetAdjustedBy)}`
                        : ""}
                      {cardPlan.cardBudgetAdjustedBy > 0 && cardPlan.personalDebtAdjustedBy > 0
                        ? " & "
                        : ""}
                      {cardPlan.personalDebtAdjustedBy > 0
                        ? `personal debt by ${fmtCurrency(cardPlan.personalDebtAdjustedBy)}`
                        : ""}
                      . Scheduled cards: {fmtCurrency(cardPlan.totalCardBudget)}.
                    </p>
                  )}
                  {cardPlan.personalDebtScheduled > 0 && cardPlan.personalDebtDay !== null && (
                    <p className="mt-2 rounded border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] text-violet-800">
                      Personal debt budget: {fmtCurrency(cardPlan.personalDebtScheduled)} on final
                      paycheck (Day {cardPlan.personalDebtDay}).
                    </p>
                  )}
                  {cardPlan.unallocatedExtra > 0 && (
                    <p className="mt-2 rounded bg-emerald-50 px-2 py-1 text-[11px] text-emerald-700">
                      Clears all card balances with {fmtCurrency(cardPlan.unallocatedExtra)} left over.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setStrategy("avalanche")}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      strategy === "avalanche"
                        ? "border-[#14533c] bg-[#f2f6f4]"
                        : "border-[#e4e1da] hover:bg-[#faf9f6]"
                    }`}
                  >
                    <p className="text-[11px] font-semibold uppercase text-[#6d6a64]">Avalanche</p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums">
                      {avalancheSim.debtFreeDateLabel}
                    </p>
                    <p className="text-[11px] text-[#6d6a64] tabular-nums">
                      {avalancheSim.monthsToDebtFree} mo • {fmtCurrency(avalancheSim.totalInterestPaid)} int
                    </p>
                    <p className="mt-1 font-mono text-[11px] font-medium text-emerald-600">
                      Saves {fmtCurrency(avalancheSim.interestSaved)}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStrategy("snowball")}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      strategy === "snowball"
                        ? "border-[#14533c] bg-[#f2f6f4]"
                        : "border-[#e4e1da] hover:bg-[#faf9f6]"
                    }`}
                  >
                    <p className="text-[11px] font-semibold uppercase text-[#6d6a64]">Snowball</p>
                    <p className="mt-1 font-mono text-base font-bold tabular-nums">
                      {snowballSim.debtFreeDateLabel}
                    </p>
                    <p className="text-[11px] text-[#6d6a64] tabular-nums">
                      {snowballSim.monthsToDebtFree} mo • {fmtCurrency(snowballSim.totalInterestPaid)} int
                    </p>
                    <p className="mt-1 font-mono text-[11px] font-medium text-emerald-600">
                      Saves {fmtCurrency(snowballSim.interestSaved)}
                    </p>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6d6a64]">
                  <span>
                    {interestAdvantage > 10
                      ? `Avalanche saves ${fmtCurrency(interestAdvantage)} more.`
                      : "Avalanche & Snowball cost nearly the same."}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setStrategy("utilization")}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        strategy === "utilization"
                          ? "bg-[#14533c] text-white"
                          : "border border-[#e4e1da] text-[#5b5853]"
                      }`}
                    >
                      &lt;30% Util
                    </button>
                    <button
                      type="button"
                      onClick={() => setStrategy("personal_first")}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        strategy === "personal_first"
                          ? "bg-[#14533c] text-white"
                          : "border border-[#e4e1da] text-[#5b5853]"
                      }`}
                    >
                      People First
                    </button>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-8">
                <DebtPaydownChart data={activeSim.trajectory} />
              </div>
            </div>
          </div>

          {/* Optimal Payment Schedule Recommendations */}
          <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#171614]">
                  Optimal Card Payment Plan — {cardPlan.monthLabel}
                </h2>
                <p className="mt-0.5 text-xs text-[#6d6a64]">
                  Targets highest-impact cards under{" "}
                  <strong className="capitalize">
                    {cardPlan.strategyUsed === "utilization"
                      ? "<30% Utilization"
                      : cardPlan.strategyUsed}
                  </strong>{" "}
                  while avoiding cash dips around {cardPlan.scheduledExpenses.length} scheduled monthly bill(s) and projecting paycheck inflows.
                </p>
              </div>
              <div className="rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-3 py-1.5 text-right font-mono text-xs tabular-nums">
                <span className="text-[#6d6a64]">Lowest projected cash: </span>
                <strong
                  className={
                    cardPlan.minProjectedCash < 0 ? "text-red-600" : "text-[#14533c]"
                  }
                >
                  {fmtCurrency(cardPlan.minProjectedCash)}
                </strong>
              </div>
            </div>

            {cardPlan.budgetsTotalCount > 0 && cardPlan.budgetsWithDueDateCount === 0 && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  No budget categories have manual due dates set yet (only auto-detected recurring bills and auto loan are scheduled).
                </span>
                <Link
                  href="/budgets"
                  className="inline-flex items-center gap-1 font-semibold text-[#14533c] hover:underline"
                >
                  Set due dates in Budgets <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            )}

            {cardPlan.cardPayments.length === 0 ? (
              <p className="mt-4 text-xs text-[#6d6a64]">
                No active credit card balances to schedule this month.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e4e1da] text-[#6d6a64]">
                    <tr>
                      <th className="pb-2 font-medium">Card</th>
                      <th className="pb-2 text-right font-medium">Due Date</th>
                      <th className="pb-2 text-right font-medium">Optimal Pay Date</th>
                      <th className="pb-2 text-right font-medium">Pay Amount</th>
                      <th className="pb-2 pl-4 font-medium">Timing &amp; Cash Rationale</th>
                      <th className="pb-2 text-right font-medium" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eeebe4]">
                    {cardPlan.cardPayments.map((p) => (
                      <tr key={p.cardId} className="hover:bg-[#faf9f6]">
                        <td className="py-2.5 pr-2">
                          <div className="font-medium text-[#171614]">
                            {p.cardName}{" "}
                            <span className="font-mono text-[11px] text-[#8f8c85]">
                              ••{p.last4}
                            </span>
                          </div>
                          <div className="font-mono text-[11px] text-[#6d6a64] tabular-nums">
                            {fmtCurrency(p.balance)} start →{" "}
                            <span className="font-semibold text-[#14533c]">
                              {fmtCurrency(
                                p.remainingAfter ?? Math.max(0, p.balance - p.recommendedAmount)
                              )}{" "}
                              after
                            </span>{" "}
                            · {p.apr.toFixed(1)}% APR · {p.utilizationPct.toFixed(0)}% util
                          </div>
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-[#6d6a64]">
                          Day {p.dueDay}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedCalDay(p.recommendedPayDay)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#eef5f1] px-2 py-0.5 font-mono text-xs font-semibold text-[#14533c] hover:bg-[#dfece5]"
                          >
                            Day {p.recommendedPayDay}
                          </button>
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums">
                          <div className="font-bold text-[#14533c]">
                            {fmtCurrencyExact(p.recommendedAmount)}
                          </div>
                          <div className="text-[10px] text-[#8f8c85]">
                            Min {fmtCurrency(p.minPayment)}
                            {p.extraAmount > 0 ? ` + ${fmtCurrency(p.extraAmount)}` : ""}
                          </div>
                        </td>
                        <td className="py-2.5 pl-4 text-[#5b5853]">{p.reason}</td>
                        <td className="py-2.5 pl-2 text-right">
                          {p.recommendedAmount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayTarget({
                                  type: "card",
                                  id: p.cardId,
                                  name: p.cardName,
                                  balance: p.balance,
                                });
                                setPayAmount(String(p.recommendedAmount));
                              }}
                              className="rounded border border-[#e4e1da] px-2.5 py-1 text-[11px] font-medium hover:bg-white"
                            >
                              Log Pay
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Weekly Payday Schedule (Every Thursday by default) */}
          {cardPlan.paydaySchedule.length > 0 && (
            <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#171614]">
                    Weekly Payday Card Payment Schedule — {cardPlan.monthLabel}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6d6a64]">
                    Which card to pay and how much every payday after covering each week&apos;s minimums and scheduled expenses.
                  </p>
                </div>
                <span className="rounded-full bg-[#eef5f1] px-3 py-1 font-mono text-xs font-semibold text-[#14533c]">
                  {cardPlan.paydaySchedule.length} Paydays · {fmtCurrency(cardPlan.totalCardBudget)} cards
                  {cardPlan.loggedCardTotalThisMonth > 0
                    ? ` (${fmtCurrency(cardPlan.loggedCardTotalThisMonth)} paid)`
                    : ""}
                  {cardPlan.personalDebtScheduled > 0
                    ? ` + ${fmtCurrency(cardPlan.personalDebtScheduled)} personal`
                    : ""}
                  /mo
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                {cardPlan.paydaySchedule.map((wk) => (
                  <div
                    key={wk.dateIso}
                    onClick={() => setSelectedCalDay(wk.day)}
                    className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                      activeDayNumber === wk.day
                        ? "border-[#14533c] bg-[#f4f8f6] ring-1 ring-[#14533c]"
                        : "border-[#e4e1da] bg-[#faf9f6]/60 hover:bg-[#faf9f6]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 border-b border-[#eeebe4] pb-2.5">
                      <div>
                        <p className="text-sm font-bold text-[#171614]">{wk.label}</p>
                        {wk.paycheckInflow > 0 ? (
                          <p className="font-mono text-[11px] font-medium text-emerald-700 tabular-nums">
                            +{fmtCurrency(wk.paycheckInflow)} Paycheck
                          </p>
                        ) : (
                          <p className="text-[11px] text-[#8f8c85]">
                            {wk.dateIso === scheduleStartDateIso
                              ? "Payday today (in current bal)"
                              : "Payday slot"}
                          </p>
                        )}
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <p className="text-[10px] uppercase text-[#8f8c85]">Pay Total</p>
                        <p className="text-sm font-bold text-[#14533c]">
                          {fmtCurrencyExact(wk.totalCardPayment + wk.personalDebtPayment)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 space-y-2">
                      {wk.payments.length === 0 &&
                      wk.personalDebtPayment === 0 &&
                      wk.loggedPayments.length === 0 ? (
                        <p className="text-xs text-[#8f8c85]">
                          No debt payment scheduled this week.
                        </p>
                      ) : (
                        <>
                          {wk.loggedPayments.map((lp) => (
                            <div
                              key={`wk-logged-${lp.logId}`}
                              className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1 truncate text-xs font-semibold text-emerald-900">
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                                  Paid · {lp.targetName}
                                </span>
                                <span className="shrink-0 font-mono text-xs font-bold text-emerald-700 tabular-nums">
                                  {fmtCurrencyExact(lp.amount)}
                                </span>
                              </div>
                              <p className="mt-0.5 truncate text-[10px] text-emerald-700">
                                {lp.note || `Logged ${lp.dateIso}`}
                              </p>
                            </div>
                          ))}
                          {wk.payments.map((pmt) => (
                            <div
                              key={`${wk.day}-${pmt.cardId}`}
                              className="rounded-lg border border-[#14533c]/20 bg-white p-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-xs font-semibold text-[#171614]">
                                  {pmt.cardName}{" "}
                                  <span className="font-mono text-[10px] text-[#8f8c85]">
                                    ••{pmt.last4}
                                  </span>
                                </span>
                                <span className="shrink-0 font-mono text-xs font-bold text-[#14533c] tabular-nums">
                                  {fmtCurrencyExact(pmt.amount)}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-[#6d6a64] tabular-nums">
                                <span>
                                  {pmt.minPortion > 0 && pmt.extraPortion > 0
                                    ? `Min ${fmtCurrency(pmt.minPortion)} + ${fmtCurrency(pmt.extraPortion)}`
                                    : pmt.minPortion > 0
                                    ? `Min due (Day ${pmt.dueDay})`
                                    : `Extra (${cardPlan.strategyUsed})`}
                                </span>
                                <span>Bal after: {fmtCurrency(pmt.remainingAfter)}</span>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPayTarget({
                                    type: "card",
                                    id: pmt.cardId,
                                    name: pmt.cardName,
                                    balance: pmt.amount + pmt.remainingAfter,
                                    suggestedAmount: pmt.amount,
                                  });
                                  setPayAmount(String(pmt.amount));
                                  setPayNote(`Scheduled ${wk.label} payment`);
                                }}
                                className="mt-1.5 w-full rounded border border-[#e4e1da] bg-[#faf9f6] py-1 text-[10px] font-medium text-[#171614] hover:bg-[#eef5f1]"
                              >
                                Log Pay ({fmtCurrencyExact(pmt.amount)})
                              </button>
                            </div>
                          ))}
                          {wk.personalDebtPayment > 0 && (
                            <div className="rounded-lg border border-violet-200 bg-violet-50/70 p-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-xs font-semibold text-violet-900">
                                  Personal Debt Budget
                                </span>
                                <span className="shrink-0 font-mono text-xs font-bold text-violet-700 tabular-nums">
                                  {fmtCurrencyExact(wk.personalDebtPayment)}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-violet-700 tabular-nums">
                                <span>Final paycheck month-end</span>
                                {wk.personalDebtRemainingBefore > 0 && (
                                  <span>
                                    Bal after: {fmtCurrency(wk.personalDebtRemainingAfter)}
                                  </span>
                                )}
                              </div>
                              {firstOwedPersonalDebt && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const suggested = Math.min(
                                      wk.personalDebtPayment,
                                      wk.personalDebtRemainingBefore > 0
                                        ? wk.personalDebtRemainingBefore
                                        : firstOwedPersonalDebt.balance
                                    );
                                    setPayTarget({
                                      type: "personal",
                                      id: firstOwedPersonalDebt.id,
                                      name: firstOwedPersonalDebt.personName,
                                      balance:
                                        wk.personalDebtRemainingBefore > 0
                                          ? wk.personalDebtRemainingBefore
                                          : firstOwedPersonalDebt.balance,
                                      suggestedAmount: suggested,
                                    });
                                    setPayAmount(String(suggested));
                                    setPayNote(`Month-end personal debt payment (${wk.label})`);
                                  }}
                                  className="mt-1.5 w-full rounded border border-violet-200 bg-white py-1 text-[10px] font-medium text-violet-900 hover:bg-violet-100/60"
                                >
                                  Log Pay ({fmtCurrencyExact(Math.min(wk.personalDebtPayment, wk.personalDebtRemainingBefore > 0 ? wk.personalDebtRemainingBefore : firstOwedPersonalDebt.balance))}) → {firstOwedPersonalDebt.personName}
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <div className="mt-3 border-t border-[#eeebe4] pt-2 text-[11px] text-[#6d6a64]">
                      <div className="flex items-center justify-between tabular-nums">
                        <span>Expenses due next:</span>
                        <span className="font-mono font-medium text-[#171614]">
                          {wk.expensesTotalBeforeNextPayday > 0
                            ? `-${fmtCurrency(wk.expensesTotalBeforeNextPayday)}`
                            : "$0"}
                        </span>
                      </div>
                      {wk.expensesBeforeNextPayday.length > 0 && (
                        <p className="mt-0.5 truncate text-[10px] text-[#8f8c85]">
                          {wk.expensesBeforeNextPayday
                            .map((ex) => `${ex.name} (D${ex.day})`)
                            .join(", ")}
                        </p>
                      )}
                      <div className="mt-1 flex items-center justify-between tabular-nums">
                        <span>Min cash until next wk:</span>
                        <span
                          className={`font-mono font-semibold ${
                            wk.cashRisk ? "text-red-600" : "text-[#14533c]"
                          }`}
                        >
                          {fmtCurrency(wk.lowestCashUntilNextPayday)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Monthly Calendar + Day Detail */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-8">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => shiftCalendarMonth(-1)}
                    className="rounded-lg border border-[#e4e1da] p-1.5 text-[#5b5853] hover:bg-[#faf9f6]"
                    aria-label="Previous month"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <h2 className="min-w-[150px] text-center font-serif text-lg text-[#171614]">
                    {cardPlan.monthLabel}
                  </h2>
                  <button
                    type="button"
                    onClick={() => shiftCalendarMonth(1)}
                    className="rounded-lg border border-[#e4e1da] p-1.5 text-[#5b5853] hover:bg-[#faf9f6]"
                    aria-label="Next month"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#6d6a64]">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#14533c]" />
                    Optimal Pay
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm border border-[#b8473c]/50 bg-[#fdf2f0]" />
                    Card Due
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#ebe7df]" />
                    Monthly Expense
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-100" />
                    Income
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-[#8f8c85]">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((dow) => (
                  <div key={dow} className="pb-1">
                    {dow}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: firstWeekday }, (_, i) => (
                  <div key={`pad-${i}`} className="min-h-[90px] rounded-lg bg-[#faf9f6]/50" />
                ))}
                {cardPlan.calendarDays.map((cell) => {
                  const isToday =
                    activeCalYear === refDateObj.getFullYear() &&
                    activeCalMonth === refDateObj.getMonth() &&
                    cell.day === refDateObj.getDate();
                  const isPaydayDow =
                    paydayWeekday !== null &&
                    new Date(activeCalYear, activeCalMonth, cell.day).getDay() === paydayWeekday;
                  const isSelected = cell.day === activeDayNumber;
                  return (
                    <button
                      key={cell.day}
                      type="button"
                      onClick={() => setSelectedCalDay(cell.day)}
                      className={`flex min-h-[96px] flex-col rounded-lg border p-1.5 text-left transition ${
                        isSelected
                          ? "border-[#14533c] bg-[#f4f8f6] ring-1 ring-[#14533c]"
                          : cell.isPastDay
                          ? "border-[#eeebe4] bg-[#faf9f6] opacity-65 hover:opacity-90"
                          : isPaydayDow
                          ? "border-emerald-200 bg-emerald-50/30 hover:bg-emerald-50/60"
                          : "border-[#e4e1da] bg-white hover:bg-[#faf9f6]"
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <div className="flex items-center gap-1">
                          <span
                            className={`inline-flex h-5 w-5 items-center justify-center rounded-full font-mono text-[11px] tabular-nums ${
                              isToday
                                ? "bg-[#14533c] font-bold text-white"
                                : "font-medium text-[#171614]"
                            }`}
                          >
                            {cell.day}
                          </span>
                          {isPaydayDow && !cell.isPastDay && (
                            <span className="rounded bg-emerald-100 px-1 py-0.5 text-[8px] font-semibold uppercase text-emerald-800">
                              Payday
                            </span>
                          )}
                        </div>
                        {cell.isPastDay ? (
                          <span className="text-[9px] text-[#a3a098]">Past</span>
                        ) : (
                          <span
                            className={`font-mono text-[10px] font-medium tabular-nums ${
                              cell.projectedCash < 0
                                ? "font-bold text-red-600"
                                : cell.projectedCash < 250
                                ? "text-amber-700"
                                : "text-[#4a4843]"
                            }`}
                            title={`Available projected bank balance on ${cell.dateIso}: ${fmtCurrencyExact(cell.projectedCash)}`}
                          >
                            {fmtCurrency(cell.projectedCash)}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 w-full space-y-1">
                        {cell.loggedPayments.map((lp) => (
                          <div
                            key={`cell-logged-${lp.logId}`}
                            className="truncate rounded border border-emerald-300 bg-emerald-100 px-1 py-0.5 font-mono text-[10px] font-semibold text-emerald-900 tabular-nums"
                            title={`Paid ${lp.targetName}: ${fmtCurrencyExact(lp.amount)}`}
                          >
                            ✓ Paid {fmtCurrency(lp.amount)} · {lp.targetName}
                          </div>
                        ))}
                        {cell.recommendedPays.map((p) => (
                          <div
                            key={`pay-${p.cardId}`}
                            className="truncate rounded bg-[#14533c] px-1 py-0.5 font-mono text-[10px] font-semibold text-white tabular-nums"
                            title={`Pay ${p.cardName}: ${fmtCurrencyExact(p.recommendedAmount)}`}
                          >
                            Pay {fmtCurrency(p.recommendedAmount)} · {p.cardName}
                          </div>
                        ))}
                        {cell.personalDebtPayment > 0 && (
                          <div
                            className="truncate rounded bg-violet-700 px-1 py-0.5 font-mono text-[10px] font-semibold text-white tabular-nums"
                            title={
                              cell.personalDebtRemainingBefore > 0
                                ? `Personal Debt Budget: ${fmtCurrencyExact(cell.personalDebtPayment)} (Total personal debt ${fmtCurrencyExact(cell.personalDebtRemainingBefore)} → ${fmtCurrencyExact(cell.personalDebtRemainingAfter)})`
                                : `Personal Debt Budget (Final Paycheck): ${fmtCurrencyExact(cell.personalDebtPayment)}`
                            }
                          >
                            Personal {fmtCurrency(cell.personalDebtPayment)}
                          </div>
                        )}
                        {cell.cardDues.map((d) => (
                          <div
                            key={`due-${d.cardId}`}
                            className="truncate rounded border border-[#b8473c]/40 bg-[#fdf2f0] px-1 py-0.5 text-[10px] font-medium text-[#9e3328]"
                            title={`${d.cardName} Due (Min ${fmtCurrency(d.minPayment)})`}
                          >
                            Due: {d.cardName}
                          </div>
                        ))}
                        {cell.statementCloses.map((st) => (
                          <div
                            key={`stmt-${st.cardId}`}
                            className="truncate rounded border border-amber-300/60 bg-amber-50 px-1 py-0.5 font-mono text-[10px] font-medium text-amber-800 tabular-nums"
                            title={`${st.cardName} statement closes: +${fmtCurrencyExact(st.interestAdded)} interest → ${fmtCurrencyExact(st.balanceAfterInterest)}`}
                          >
                            Stmt +{fmtCurrencyExact(st.interestAdded)} · {st.cardName}
                          </div>
                        ))}
                        {cell.expenses.map((ex) => (
                          <div
                            key={ex.id}
                            className="truncate rounded bg-[#efede7] px-1 py-0.5 text-[10px] text-[#4a4843]"
                            title={`${ex.name}: ${fmtCurrency(ex.amount)}`}
                          >
                            {ex.name} {fmtCurrency(ex.amount)}
                          </div>
                        ))}
                        {cell.incomes.map((inc) => (
                          <div
                            key={inc.id}
                            className="truncate rounded bg-emerald-50 px-1 py-0.5 font-mono text-[10px] font-medium text-emerald-700 tabular-nums"
                            title={`${inc.name}: +${fmtCurrency(inc.amount)}`}
                          >
                            +{fmtCurrency(inc.amount)}
                          </div>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Day Inspector */}
            <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-4">
              <div className="flex items-center justify-between border-b border-[#eeebe4] pb-3">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#8f8c85]">
                    Selected Date
                  </p>
                  <h3 className="font-serif text-lg text-[#171614]">
                    {selectedDayData?.dateIso}
                  </h3>
                </div>
                {selectedDayData && (
                  <div className="text-right font-mono tabular-nums">
                    <p className="text-[10px] uppercase text-[#8f8c85]">
                      {selectedDayData.isPastDay ? "Past Date" : "Proj. Bank Balance"}
                    </p>
                    <p
                      className={`text-sm font-bold ${
                        selectedDayData.projectedCash < 0
                          ? "text-red-600"
                          : "text-[#14533c]"
                      }`}
                    >
                      {fmtCurrencyExact(selectedDayData.projectedCash)}
                    </p>
                    {!selectedDayData.isPastDay && (
                      <p className="text-[10px] text-[#8f8c85]">
                        Open: {fmtCurrencyExact(selectedDayData.openingCash)}
                      </p>
                    )}
                    {(cardPlan.startingPersonalDebtBalance > 0 ||
                      selectedDayData.personalDebtPayment > 0) && (
                      <p className="text-[10px] text-violet-700">
                        Personal debt left: {fmtCurrencyExact(selectedDayData.personalDebtRemainingAfter)}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {selectedDayData && (
                <div className="mt-4 space-y-3 text-xs">
                  {selectedDayData.recommendedPays.length === 0 &&
                  selectedDayData.loggedPayments.length === 0 &&
                  selectedDayData.personalDebtPayment === 0 &&
                  selectedDayData.cardDues.length === 0 &&
                  selectedDayData.statementCloses.length === 0 &&
                  selectedDayData.expenses.length === 0 &&
                  selectedDayData.incomes.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[#e4e1da] p-4 text-center text-[#6d6a64]">
                      No bills, deposits, or debt payments scheduled on Day {selectedDayData.day}.
                    </p>
                  ) : (
                    <>
                      {selectedDayData.loggedPayments.map((lp) => (
                        <div
                          key={`sel-logged-${lp.logId}`}
                          className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 p-3"
                        >
                          <div>
                            <p className="inline-flex items-center gap-1.5 font-semibold text-emerald-900">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                              Paid {lp.targetName}
                            </p>
                            <p className="text-[11px] text-emerald-700">
                              {lp.note || `Logged on ${lp.dateIso}`}
                            </p>
                          </div>
                          <span className="font-mono font-bold text-emerald-700 tabular-nums">
                            {fmtCurrencyExact(lp.amount)}
                          </span>
                        </div>
                      ))}
                      {selectedDayData.personalDebtPayment > 0 && (() => {
                        const draftKey = `${selectedDayData.dateIso}-personal`;
                        const rawDraft = calendarAmountDrafts[draftKey];
                        const defaultPersonalAmt =
                          firstOwedPersonalDebt && selectedDayData.personalDebtRemainingBefore > 0
                            ? Math.min(
                                selectedDayData.personalDebtPayment,
                                selectedDayData.personalDebtRemainingBefore
                              )
                            : selectedDayData.personalDebtPayment;
                        const effectivePersonalAmt =
                          rawDraft !== undefined && rawDraft !== ""
                            ? Math.max(0, Number.parseFloat(rawDraft) || 0)
                            : defaultPersonalAmt;
                        const remAfterPersonal = Math.max(
                          0,
                          Math.round(
                            (selectedDayData.personalDebtRemainingBefore - effectivePersonalAmt) *
                              100
                          ) / 100
                        );
                        return (
                          <div className="rounded-lg border border-violet-200 bg-violet-50 p-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-violet-900">
                                Personal Debt Budget
                              </span>
                              <div className="flex items-center gap-1 rounded border border-violet-300 bg-white px-1.5 py-0.5">
                                <span className="font-mono text-[11px] text-violet-600">$</span>
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  aria-label="Personal debt payment amount"
                                  value={rawDraft ?? String(defaultPersonalAmt)}
                                  onChange={(e) =>
                                    setCalendarAmountDrafts((prev) => ({
                                      ...prev,
                                      [draftKey]: e.target.value,
                                    }))
                                  }
                                  className="w-20 bg-transparent text-right font-mono text-xs font-bold text-violet-800 tabular-nums focus:outline-none"
                                />
                              </div>
                            </div>
                            <p className="mt-1 text-[11px] text-violet-700">
                              Suggested {fmtCurrencyExact(defaultPersonalAmt)} on final paycheck of
                              the month (starts Jan 2027).
                            </p>
                            {selectedDayData.personalDebtRemainingBefore > 0 && (
                              <p className="mt-0.5 font-mono text-[10px] text-violet-800 tabular-nums">
                                Bal before: {fmtCurrencyExact(selectedDayData.personalDebtRemainingBefore)} → after:{" "}
                                {fmtCurrencyExact(remAfterPersonal)}
                              </p>
                            )}
                            <div className="mt-2 flex items-center gap-2">
                              {firstOwedPersonalDebt && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPayTarget({
                                      type: "personal",
                                      id: firstOwedPersonalDebt.id,
                                      name: firstOwedPersonalDebt.personName,
                                      balance:
                                        selectedDayData.personalDebtRemainingBefore > 0
                                          ? selectedDayData.personalDebtRemainingBefore
                                          : firstOwedPersonalDebt.balance,
                                      suggestedAmount: defaultPersonalAmt,
                                    });
                                    setPayAmount(String(effectivePersonalAmt));
                                    setPayNote(`Month-end personal debt payment (${selectedDayData.dateIso})`);
                                  }}
                                  className="rounded border border-violet-200 bg-white px-2.5 py-1 text-[11px] font-medium text-violet-900 hover:bg-violet-100/60"
                                >
                                  Log Payment ({firstOwedPersonalDebt.personName})
                                </button>
                              )}
                              {rawDraft !== undefined &&
                                Number.parseFloat(rawDraft) !== defaultPersonalAmt && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCalendarAmountDrafts((prev) => {
                                        const next = { ...prev };
                                        delete next[draftKey];
                                        return next;
                                      })
                                    }
                                    className="text-[10px] font-medium text-violet-700 underline"
                                  >
                                    Reset
                                  </button>
                                )}
                            </div>
                          </div>
                        );
                      })()}
                      {selectedDayData.recommendedPays.map((p) => {
                        const draftKey = `${selectedDayData.dateIso}-card-${p.cardId}`;
                        const rawDraft = calendarAmountDrafts[draftKey];
                        const effectiveAmt =
                          rawDraft !== undefined && rawDraft !== ""
                            ? Math.max(0, Number.parseFloat(rawDraft) || 0)
                            : p.recommendedAmount;
                        const computedAfter = Math.max(
                          0,
                          Math.round((p.balance - effectiveAmt) * 100) / 100
                        );
                        return (
                          <div
                            key={`sel-pay-${p.cardId}`}
                            className="rounded-lg border border-[#14533c]/30 bg-[#eef5f1] p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[#14533c]">
                                Pay {p.cardName}
                              </span>
                              <div className="flex items-center gap-1 rounded border border-[#14533c]/30 bg-white px-1.5 py-0.5">
                                <span className="font-mono text-[11px] text-[#355346]">$</span>
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  aria-label={`Payment amount for ${p.cardName}`}
                                  value={rawDraft ?? String(p.recommendedAmount)}
                                  onChange={(e) =>
                                    setCalendarAmountDrafts((prev) => ({
                                      ...prev,
                                      [draftKey]: e.target.value,
                                    }))
                                  }
                                  className="w-20 bg-transparent text-right font-mono text-xs font-bold text-[#14533c] tabular-nums focus:outline-none"
                                />
                              </div>
                            </div>
                            <p className="mt-1 text-[11px] text-[#355346]">{p.reason}</p>
                            <p className="mt-0.5 font-mono text-[10px] text-[#355346] tabular-nums">
                              Bal before: {fmtCurrencyExact(p.balance)} → after:{" "}
                              {fmtCurrencyExact(computedAfter)}
                            </p>
                            <div className="mt-2 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setPayTarget({
                                    type: "card",
                                    id: p.cardId,
                                    name: p.cardName,
                                    balance: p.balance,
                                    suggestedAmount: p.recommendedAmount,
                                  });
                                  setPayAmount(String(effectiveAmt));
                                  setPayNote(`Scheduled ${selectedDayData.dateIso} payment`);
                                }}
                                className="rounded border border-[#14533c]/30 bg-white px-2.5 py-1 text-[11px] font-medium text-[#14533c] hover:bg-[#f4f8f6]"
                              >
                                Log Payment
                              </button>
                              {rawDraft !== undefined &&
                                Number.parseFloat(rawDraft) !== p.recommendedAmount && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCalendarAmountDrafts((prev) => {
                                        const next = { ...prev };
                                        delete next[draftKey];
                                        return next;
                                      })
                                    }
                                    className="text-[10px] font-medium text-[#355346] underline"
                                  >
                                    Reset to {fmtCurrencyExact(p.recommendedAmount)}
                                  </button>
                                )}
                            </div>
                          </div>
                        );
                      })}

                      {selectedDayData.statementCloses.map((st) => (
                        <div
                          key={`sel-stmt-${st.cardId}`}
                          className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 p-3"
                        >
                          <div>
                            <p className="font-semibold text-amber-900">
                              {st.cardName} Statement Closes
                            </p>
                            <p className="text-[11px] text-amber-800 tabular-nums">
                              {st.apr.toFixed(2)}% APR on {fmtCurrencyExact(st.balanceBeforeInterest)} →{" "}
                              {fmtCurrencyExact(st.balanceAfterInterest)}
                            </p>
                          </div>
                          <span className="font-mono text-xs font-semibold text-amber-800 tabular-nums">
                            +{fmtCurrencyExact(st.interestAdded)} int
                          </span>
                        </div>
                      ))}

                      {selectedDayData.cardDues.map((d) => (
                        <div
                          key={`sel-due-${d.cardId}`}
                          className="flex items-center justify-between rounded-lg border border-[#b8473c]/30 bg-[#fdf2f0] p-3"
                        >
                          <div>
                            <p className="font-semibold text-[#9e3328]">{d.cardName} Due Date</p>
                            <p className="text-[11px] text-[#7a3730]">
                              Min due: {fmtCurrencyExact(d.minPayment)}
                            </p>
                          </div>
                          <span className="font-mono text-xs font-semibold text-[#9e3328] tabular-nums">
                            {fmtCurrency(d.balance)} bal
                          </span>
                        </div>
                      ))}

                      {selectedDayData.expenses.map((ex) => (
                        <div
                          key={`sel-exp-${ex.id}`}
                          className="flex items-center justify-between rounded-lg border border-[#e4e1da] bg-[#faf9f6] p-3"
                        >
                          <div>
                            <p className="font-medium text-[#171614]">{ex.name}</p>
                            <p className="text-[11px] capitalize text-[#6d6a64]">
                              {ex.source === "budget"
                                ? "Manual Budget Due Date"
                                : ex.source === "auto"
                                ? "Auto Loan Due Date"
                                : "Recurring Expense"}
                            </p>
                          </div>
                          <span className="font-mono font-semibold text-[#171614] tabular-nums">
                            -{fmtCurrencyExact(ex.amount)}
                          </span>
                        </div>
                      ))}

                      {selectedDayData.incomes.map((inc) => (
                        <div
                          key={`sel-inc-${inc.id}`}
                          className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 p-3"
                        >
                          <div>
                            <p className="font-medium text-emerald-900">{inc.name}</p>
                            <p className="text-[11px] text-emerald-700">Projected Inflow</p>
                          </div>
                          <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                            +{fmtCurrencyExact(inc.amount)}
                          </span>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}

              <div className="mt-5 border-t border-[#eeebe4] pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#171614]">Other Monthly Expense Dates</span>
                  <Link href="/budgets" className="text-[11px] font-medium text-[#14533c] hover:underline">
                    Edit in Budgets →
                  </Link>
                </div>
                {cardPlan.scheduledExpenses.length === 0 ? (
                  <p className="mt-2 text-xs text-[#6d6a64]">
                    None detected yet. Assign due dates in Budgets to factor Rent or Utilities here.
                  </p>
                ) : (
                  <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                    {cardPlan.scheduledExpenses.map((ex) => (
                      <div
                        key={ex.id}
                        className="flex items-center justify-between rounded px-2 py-1 hover:bg-[#faf9f6]"
                      >
                        <span className="truncate text-[#5b5853]">
                          <strong className="font-mono text-[#171614]">Day {ex.day}</strong> · {ex.name}
                        </span>
                        <span className="shrink-0 font-mono text-[#171614] tabular-nums">
                          {fmtCurrency(ex.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {viewMode === "optimizer" ? (
        <div className="rounded-xl border border-[#e4e1da] bg-white p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-[#171614]">
                <Percent className="h-4 w-4 text-[#14533c]" />
                Card Cashback Optimizer — Which Card to Use for What
              </h2>
              <p className="mt-0.5 text-xs text-[#6d6a64]">
                Comparing cards across your budget categories using actual monthly spend with budget fallbacks.
                {optimizer.allCardsFlatRewards &&
                  " All cards currently share flat rates — edit any card to set category multipliers."}
              </p>
            </div>
            <div className="rounded-lg bg-emerald-50 px-3.5 py-2 text-right">
              <p className="text-[11px] font-medium text-emerald-700">Projected Rewards</p>
              <p className="font-mono text-sm font-bold text-emerald-900 tabular-nums">
                {fmtCurrencyExact(optimizer.estimatedMonthlyCashback)}/mo (
                {fmtCurrency(optimizer.estimatedAnnualCashback)}/yr)
              </p>
              <p className="font-mono text-[11px] text-emerald-700 tabular-nums">
                {optimizer.extraRewardsVsFlat >= 0 ? "+" : "-"}
                {fmtCurrency(Math.abs(optimizer.extraRewardsVsFlat))}/yr vs flat 1.5% card
              </p>
            </div>
          </div>

          {optimizer.items.length === 0 ? (
            <p className="mt-5 rounded-xl border border-dashed border-[#e4e1da] p-6 text-center text-xs text-[#6d6a64]">
              No categories defined on the Budgets page yet. Add categories in Budgets to compare cards here.
            </p>
          ) : (
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {optimizer.items.map((rec) => (
                <div
                  key={rec.budgetCategory}
                  className="rounded-xl border border-[#e4e1da] bg-[#faf9f6] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6d6a64]">
                      {rec.budgetCategory}
                    </span>
                    {rec.isRewardable ? (
                      <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-xs font-bold text-emerald-800 tabular-nums">
                        {rec.rewardRatePct}% back
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-[#eeebe4] px-2 py-0.5 text-[10px] font-medium text-[#5b5853]">
                        Bank / Non-card
                      </span>
                    )}
                  </div>

                  {rec.isRewardable ? (
                    <>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-bold text-[#171614]">
                          {rec.bestCard ? rec.bestCard.name : "No card"}
                        </p>
                        {rec.bestCard && (
                          <button
                            type="button"
                            onClick={() => setEditingCard(rec.bestCard)}
                            className="shrink-0 rounded p-1 text-[#8f8c85] hover:bg-white hover:text-[#171614]"
                            title="Edit card multipliers"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        )}
                      </div>

                      <div className="mt-2 flex items-center justify-between font-mono text-xs text-[#6d6a64] tabular-nums">
                        <span>Spend: {fmtCurrency(rec.monthlySpend)}/mo</span>
                        <span className="font-semibold text-emerald-700">
                          +{fmtCurrencyExact(rec.monthlyCashback)}/mo
                        </span>
                      </div>

                      {rec.runnerUpCard && (
                        <p className="mt-2 border-t border-[#e4e1da] pt-2 text-[11px] text-[#8f8c85]">
                          Backup: {rec.runnerUpCard.name} ({rec.runnerUpRatePct}%)
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="mt-2 text-sm font-semibold text-[#4a4843]">
                        Pay directly from checking
                      </p>
                      <div className="mt-2 flex items-center justify-between font-mono text-xs text-[#6d6a64] tabular-nums">
                        <span>Monthly: {fmtCurrency(rec.monthlySpend)}/mo</span>
                        <span className="text-[#8f8c85]">No card rewards</span>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : viewMode === "accounts" ? (
        <>
          {/* Unified Credit Cards, Auto Loan & Monthly Payment Allocation Table */}
          <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#171614]">
                  Credit Cards &amp; Loans
                </h2>
                <p className="text-xs text-[#6d6a64]">
                  Balances, APRs, utilization, and recommended monthly payments under your selected strategy.
                </p>
              </div>
              <button
                onClick={() => {
                  setAutoDraft({
                    lender: state.autoLoan.lender,
                    vehicleName: state.autoLoan.vehicleName,
                    currentBalance: state.autoLoan.currentBalance,
                    originalAmount: state.autoLoan.originalAmount,
                    apr: state.autoLoan.apr,
                    monthlyPayment: state.autoLoan.monthlyPayment,
                    dueDay: state.autoLoan.dueDay,
                    estimatedVehicleValue: state.autoLoan.estimatedVehicleValue,
                  });
                  setEditingAuto((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#e4e1da] px-2.5 py-1 text-xs font-medium text-[#5b5853] hover:bg-[#faf9f6]"
              >
                <Pencil className="h-3 w-3" /> Edit Auto Loan
              </button>
            </div>

            {editingAuto && autoDraft && (
              <form
                onSubmit={handleSaveAuto}
                className="mb-4 grid grid-cols-2 gap-2.5 rounded-lg border border-[#e4e1da] bg-[#faf9f6] p-3 sm:grid-cols-4"
              >
                <label className="text-xs">
                  Lender
                  <input
                    type="text"
                    value={autoDraft.lender}
                    onChange={(e) => setAutoDraft({ ...autoDraft, lender: e.target.value })}
                    className="mt-1 w-full rounded border border-[#e4e1da] bg-white px-2 py-1 text-xs"
                  />
                </label>
                <label className="text-xs">
                  Balance ($)
                  <input
                    type="number"
                    value={autoDraft.currentBalance}
                    onChange={(e) =>
                      setAutoDraft({ ...autoDraft, currentBalance: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded border border-[#e4e1da] bg-white px-2 py-1 font-mono text-xs"
                  />
                </label>
                <label className="text-xs">
                  APR (%)
                  <input
                    type="number"
                    step="0.01"
                    value={autoDraft.apr}
                    onChange={(e) => setAutoDraft({ ...autoDraft, apr: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-[#e4e1da] bg-white px-2 py-1 font-mono text-xs"
                  />
                </label>
                <label className="text-xs">
                  Payment ($) &amp; Due Day
                  <div className="mt-1 flex gap-1.5">
                    <input
                      type="number"
                      value={autoDraft.monthlyPayment}
                      onChange={(e) =>
                        setAutoDraft({ ...autoDraft, monthlyPayment: Number(e.target.value) })
                      }
                      className="w-full rounded border border-[#e4e1da] bg-white px-2 py-1 font-mono text-xs"
                    />
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={autoDraft.dueDay}
                      onChange={(e) =>
                        setAutoDraft({ ...autoDraft, dueDay: Number(e.target.value) })
                      }
                      className="w-16 rounded border border-[#e4e1da] bg-white px-2 py-1 font-mono text-xs"
                    />
                  </div>
                </label>
                <div className="col-span-full flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingAuto(false)}
                    className="rounded border border-[#e4e1da] bg-white px-2.5 py-1 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded bg-[#14533c] px-3 py-1 text-xs font-medium text-white"
                  >
                    Save Auto Loan
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e4e1da] text-[#6d6a64]">
                  <tr>
                    <th className="pb-2 font-medium">Account</th>
                    <th className="pb-2 text-right font-medium">Balance</th>
                    <th className="pb-2 text-right font-medium">APR</th>
                    <th className="pb-2 text-right font-medium">Mo. Interest</th>
                    <th className="pb-2 text-right font-medium">Min Pay</th>
                    <th className="pb-2 text-right font-medium">Pay This Mo</th>
                    <th className="pb-2 text-right font-medium">Due</th>
                    <th className="pb-2 text-right font-medium">Util</th>
                    <th className="pb-2 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eeebe4]">
                  {state.creditCards.map((c) => {
                    const util = c.creditLimit > 0 ? (c.balance / c.creditLimit) * 100 : 0;
                    const moInt = (c.balance * (c.apr / 100)) / 12;
                    const alloc = allocByKey.get(`card-${c.id}`);
                    return (
                      <tr key={c.id} className="hover:bg-[#faf9f6]">
                        <td className="py-2.5 pr-2">
                          <div className="font-medium text-[#171614]">
                            {c.name}{" "}
                            <span className="font-mono text-[11px] text-[#8f8c85]">••{c.last4}</span>
                          </div>
                          {alloc?.reason && (
                            <p className="text-[11px] text-[#8f8c85]">{alloc.reason}</p>
                          )}
                        </td>
                        <td className="py-2.5 text-right font-mono font-semibold tabular-nums">
                          {fmtCurrencyExact(c.balance)}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums">
                          {c.apr.toFixed(2)}%
                        </td>
                        <td className="py-2.5 text-right font-mono text-red-600 tabular-nums">
                          {fmtCurrencyExact(moInt)}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums">
                          {fmtCurrency(c.minPayment)}
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold text-[#14533c] tabular-nums">
                          {alloc ? fmtCurrency(alloc.recommendedPayment) : fmtCurrency(c.minPayment)}
                          {cardPlanById.get(c.id)?.recommendedPayDay ? (
                            <span className="ml-1 font-normal text-[10px] text-[#6d6a64]">
                              (Day {cardPlanById.get(c.id)!.recommendedPayDay})
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums">Day {c.dueDay}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                              util > 30 ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {util.toFixed(0)}%
                          </span>
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => {
                                setPayTarget({
                                  type: "card",
                                  id: c.id,
                                  name: c.name,
                                  balance: c.balance,
                                });
                                setPayAmount(String(alloc?.recommendedPayment ?? c.minPayment));
                              }}
                              className="rounded border border-[#e4e1da] px-2 py-1 text-[11px] font-medium hover:bg-white"
                            >
                              Pay
                            </button>
                            <button
                              onClick={() => setEditingCard(c)}
                              className="rounded border border-[#e4e1da] p-1 text-[#6d6a64] hover:bg-white"
                              title="Edit card & rewards"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              onClick={() => deleteCard(c.id)}
                              className="rounded border border-[#e4e1da] p-1 text-[#8f8c85] hover:text-red-600"
                              title="Delete card"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  <tr>
                    <td className="py-2.5 pr-2 font-medium text-[#171614]">
                      <span className="inline-flex items-center gap-1.5">
                        <Car className="h-3.5 w-3.5 text-[#8f8c85]" />
                        {state.autoLoan.vehicleName} ({state.autoLoan.lender})
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono font-semibold tabular-nums">
                      {fmtCurrencyExact(state.autoLoan.currentBalance)}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">
                      {state.autoLoan.apr.toFixed(2)}%
                    </td>
                    <td className="py-2.5 text-right font-mono text-red-600 tabular-nums">
                      {fmtCurrencyExact(summary.monthlyAutoInterestEst)}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">
                      {fmtCurrency(state.autoLoan.monthlyPayment)}
                    </td>
                    <td className="py-2.5 text-right font-mono font-bold text-[#14533c] tabular-nums">
                      {fmtCurrency(
                        allocByKey.get(`auto-${state.autoLoan.id}`)?.recommendedPayment ??
                          state.autoLoan.monthlyPayment
                      )}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">
                      Day {state.autoLoan.dueDay}
                    </td>
                    <td className="py-2.5 text-right text-[#8f8c85]">—</td>
                    <td className="py-2.5 pl-2 text-right">
                      <button
                        onClick={() => {
                          setPayTarget({
                            type: "auto",
                            id: state.autoLoan.id,
                            name: state.autoLoan.vehicleName,
                            balance: state.autoLoan.currentBalance,
                          });
                          setPayAmount(String(state.autoLoan.monthlyPayment));
                        }}
                        className="rounded border border-[#e4e1da] px-2 py-1 text-[11px] font-medium hover:bg-[#faf9f6]"
                      >
                        Pay
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Upcoming Bills Summary & Personal IOUs */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#171614]">
                  <Calendar className="h-4 w-4 text-[#6d6a64]" />
                  Upcoming Debt Reminders
                </h2>
                <button
                  type="button"
                  onClick={() => setViewMode("calendar")}
                  className="text-xs font-medium text-[#14533c] hover:underline"
                >
                  Open Calendar &amp; Simulator →
                </button>
              </div>

              <div className="mt-3 space-y-2">
                {upcomingBills.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#e4e1da] p-4 text-center text-xs text-[#6d6a64]">
                    No upcoming minimum bills in the next 30 days.
                  </p>
                ) : (
                  upcomingBills.slice(0, 6).map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between rounded-lg border border-[#eeebe4] bg-[#faf9f6] px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-medium text-[#171614]">{b.name}</span>
                        <span
                          className={`ml-2 text-[11px] ${
                            b.daysUntilDue <= 7 ? "font-semibold text-red-600" : "text-[#6d6a64]"
                          }`}
                        >
                          {b.daysUntilDue === 0 ? "Due today" : `in ${b.daysUntilDue}d`} ({b.dueDate})
                        </span>
                      </div>
                      <span className="font-mono font-semibold tabular-nums">
                        {fmtCurrencyExact(b.amount)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Personal Debts / IOUs (Whom I Owe & Who Owes Me) */}
            <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-[#171614]">
                    <Users className="h-4 w-4 text-[#6d6a64]" />
                    Personal Debts (IOUs)
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6d6a64] tabular-nums">
                    I owe: {fmtCurrency(summary.personalDebtTotal)} • Owed to me:{" "}
                    {fmtCurrency(summary.personalReceivableTotal)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg border border-[#e4e1da] p-0.5 text-xs">
                    <button
                      onClick={() => setIouTab("owed_by_me")}
                      className={`rounded-md px-2.5 py-1 font-medium ${
                        iouTab === "owed_by_me" ? "bg-[#14533c] text-white" : "text-[#6d6a64]"
                      }`}
                    >
                      Whom I Owe
                    </button>
                    <button
                      onClick={() => setIouTab("owed_to_me")}
                      className={`rounded-md px-2.5 py-1 font-medium ${
                        iouTab === "owed_to_me" ? "bg-[#14533c] text-white" : "text-[#6d6a64]"
                      }`}
                    >
                      Who Owes Me
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setEditingPerson({
                        personName: "",
                        balance: 0,
                        originalAmount: 0,
                        dueNote: "Flexible / 0% APR",
                        priority: state.personalDebts.length + 1,
                        direction: iouTab,
                        notes: "",
                      })
                    }
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#14533c] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#114431]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add IOU
                  </button>
                </div>
              </div>

              {filteredIous.length === 0 ? (
                <div className="mt-4 rounded-lg border border-dashed border-[#e4e1da] p-6 text-center text-xs text-[#6d6a64]">
                  No IOUs in this list. Click <strong>Add IOU</strong> above to track{" "}
                  {iouTab === "owed_by_me" ? "money you owe someone" : "money someone owes you"}.
                </div>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {filteredIous.map((p) => {
                    const paid = Math.max(0, p.originalAmount - p.balance);
                    const pct = p.originalAmount > 0 ? (paid / p.originalAmount) * 100 : 100;
                    return (
                      <div
                        key={p.id}
                        className="rounded-lg border border-[#e4e1da] bg-[#faf9f6] p-3.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <span className="text-sm font-semibold text-[#171614]">
                              {p.personName}
                            </span>
                            <span className="ml-2 text-xs text-[#6d6a64]">{p.dueNote}</span>
                            {p.notes && <p className="mt-0.5 text-xs text-[#6d6a64]">{p.notes}</p>}
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <p className="text-base font-bold text-[#171614]">
                              {fmtCurrencyExact(p.balance)}
                            </p>
                            <p className="text-[11px] text-[#8f8c85]">
                              of {fmtCurrency(p.originalAmount)}
                            </p>
                          </div>
                        </div>

                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#e7e4dc]">
                          <div
                            className="h-full rounded-full bg-emerald-600"
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>

                        <div className="mt-2.5 flex items-center justify-between text-xs">
                          <span className="text-[#6d6a64] tabular-nums">{pct.toFixed(0)}% settled</span>
                          <div className="flex items-center gap-1.5">
                            {p.balance > 0 && (
                              <button
                                onClick={() => {
                                  setPayTarget({
                                    type: "personal",
                                    id: p.id,
                                    name: p.personName,
                                    balance: p.balance,
                                  });
                                  setPayAmount(String(Math.min(500, p.balance)));
                                }}
                                className="rounded bg-[#14533c] px-2.5 py-1 text-[11px] font-medium text-white"
                              >
                                {iouTab === "owed_by_me" ? "Record Payment" : "Record Received"}
                              </button>
                            )}
                            <button
                              onClick={() => setEditingPerson(p)}
                              className="rounded border border-[#e4e1da] p-1 text-[#6d6a64] hover:bg-white"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              onClick={() => deletePersonalDebt(p.id)}
                              className="rounded border border-[#e4e1da] p-1 text-[#8f8c85] hover:text-red-600"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Payment Log History */}
          <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#171614]">
                <History className="h-4 w-4 text-[#6d6a64]" />
                Recorded Debt Payments
              </h2>
              <Link
                href="/transactions?type=payment"
                className="text-xs font-medium text-[#14533c] hover:underline"
              >
                View all in Ledger →
              </Link>
            </div>
            {recordedPayments.length === 0 ? (
              <p className="mt-3 text-xs text-[#8f8c85]">No recorded debt payments yet.</p>
            ) : (
              <div className="mt-3 divide-y divide-[#eeebe4]">
                {recordedPayments.map((log) => (
                  <div key={log.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-[#171614]">{log.title}</span>
                        <span className="rounded border border-[#14533c]/25 bg-[#eef5f1] px-1.5 py-0.5 text-[10px] font-medium text-[#14533c]">
                          {log.categoryLabel}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[#8f8c85]">
                        {log.date} • {log.subtitle}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono font-semibold text-emerald-600 tabular-nums">
                      -{fmtCurrencyExact(log.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}

      {/* Edit / Add Credit Card Modal */}
      {editingCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSaveCard}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#e4e1da] bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-semibold text-[#171614]">
              {editingCard.id ? `Edit Credit Card — ${editingCard.name}` : "Add Credit Card"}
            </h3>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-[#5b5853]">
                Card Name
                <input
                  type="text"
                  required
                  value={editingCard.name ?? ""}
                  onChange={(e) => setEditingCard({ ...editingCard, name: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-[#e4e1da] px-3 py-2 text-sm text-[#171614]"
                />
              </label>
              <label className="text-xs font-medium text-[#5b5853]">
                Issuer &amp; Last 4
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    placeholder="Issuer"
                    value={editingCard.issuer ?? ""}
                    onChange={(e) => setEditingCard({ ...editingCard, issuer: e.target.value })}
                    className="w-full rounded-xl border border-[#e4e1da] px-3 py-2 text-sm text-[#171614]"
                  />
                  <input
                    type="text"
                    maxLength={4}
                    placeholder="1234"
                    value={editingCard.last4 ?? ""}
                    onChange={(e) => setEditingCard({ ...editingCard, last4: e.target.value })}
                    className="w-20 rounded-xl border border-[#e4e1da] px-3 py-2 font-mono text-sm text-[#171614] tabular-nums"
                  />
                </div>
              </label>

              <label className="text-xs font-medium text-[#5b5853]">
                Current Balance ($)
                <input
                  type="number"
                  step="0.01"
                  required
                  value={editingCard.balance ?? 0}
                  onChange={(e) =>
                    setEditingCard({ ...editingCard, balance: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-xl border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
                />
              </label>
              <label className="text-xs font-medium text-[#5b5853]">
                Credit Limit ($)
                <input
                  type="number"
                  step="1"
                  required
                  value={editingCard.creditLimit ?? 5000}
                  onChange={(e) =>
                    setEditingCard({ ...editingCard, creditLimit: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-xl border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
                />
              </label>

              <label className="text-xs font-medium text-[#5b5853]">
                APR (%)
                <input
                  type="number"
                  step="0.01"
                  required
                  value={editingCard.apr ?? 20}
                  onChange={(e) => setEditingCard({ ...editingCard, apr: Number(e.target.value) })}
                  className="mt-1 w-full rounded-xl border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
                />
              </label>
              <label className="text-xs font-medium text-[#5b5853]">
                Min Payment ($) &amp; Due Day
                <div className="mt-1 flex gap-2">
                  <input
                    type="number"
                    step="1"
                    value={editingCard.minPayment ?? 50}
                    onChange={(e) =>
                      setEditingCard({ ...editingCard, minPayment: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={editingCard.dueDay ?? 15}
                    onChange={(e) =>
                      setEditingCard({ ...editingCard, dueDay: Number(e.target.value) })
                    }
                    className="w-20 rounded-xl border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </label>
            </div>

            <div className="mt-4 border-t border-[#eeebe4] pt-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#6d6a64]">
                Cashback Multipliers (%)
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {(
                  [
                    "groceries",
                    "dining",
                    "gas",
                    "travel",
                    "streaming",
                    "online",
                    "other",
                  ] as Array<keyof CardRewards>
                ).map((cat) => (
                  <label key={cat} className="text-xs text-[#5b5853]">
                    {SPEND_CATEGORY_LABELS[cat]}
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={10}
                      value={editingCard.rewards?.[cat] ?? 1}
                      onChange={(e) =>
                        setEditingCard({
                          ...editingCard,
                          rewards: {
                            ...(editingCard.rewards ?? DEFAULT_REWARDS),
                            [cat]: Number(e.target.value),
                          },
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-[#e4e1da] px-2.5 py-1.5 font-mono text-sm tabular-nums"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingCard(null)}
                className="rounded-xl border border-[#e4e1da] px-4 py-2 text-sm font-medium text-[#5b5853]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[#14533c] px-4 py-2 text-sm font-medium text-white hover:bg-[#114431]"
              >
                {saving ? "Saving..." : "Save Card"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit / Add IOU Modal */}
      {editingPerson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSavePerson}
            className="w-full max-w-md rounded-xl border border-[#e4e1da] bg-white p-5 shadow-lg"
          >
            <h3 className="text-base font-semibold text-[#171614]">
              {editingPerson.id ? `Edit IOU — ${editingPerson.personName}` : "Add Personal Debt / IOU"}
            </h3>
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-[#5b5853]">
                  Person Name
                  <input
                    type="text"
                    required
                    value={editingPerson.personName ?? ""}
                    onChange={(e) =>
                      setEditingPerson({ ...editingPerson, personName: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-[#5b5853]">
                  Direction
                  <select
                    value={editingPerson.direction ?? "owed_by_me"}
                    onChange={(e) =>
                      setEditingPerson({
                        ...editingPerson,
                        direction: e.target.value as "owed_by_me" | "owed_to_me",
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 text-sm"
                  >
                    <option value="owed_by_me">I owe them</option>
                    <option value="owed_to_me">They owe me</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-[#5b5853]">
                  Remaining Balance ($)
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={editingPerson.balance ?? 0}
                    onChange={(e) =>
                      setEditingPerson({ ...editingPerson, balance: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs font-medium text-[#5b5853]">
                  Original Amount ($)
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={editingPerson.originalAmount ?? 0}
                    onChange={(e) =>
                      setEditingPerson({
                        ...editingPerson,
                        originalAmount: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </label>
              </div>
              <label className="block text-xs font-medium text-[#5b5853]">
                Due Note / Terms
                <input
                  type="text"
                  value={editingPerson.dueNote ?? ""}
                  onChange={(e) => setEditingPerson({ ...editingPerson, dueNote: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-medium text-[#5b5853]">
                Notes
                <input
                  type="text"
                  value={editingPerson.notes ?? ""}
                  onChange={(e) => setEditingPerson({ ...editingPerson, notes: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 text-sm"
                />
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPerson(null)}
                className="rounded-lg border border-[#e4e1da] px-3 py-1.5 text-xs font-medium text-[#5b5853]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#14533c] px-4 py-1.5 text-xs font-medium text-white"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Payment Modal */}
      {payTarget && (() => {
        const parsedPay = Number.parseFloat(payAmount);
        const validPay = Number.isFinite(parsedPay) && parsedPay > 0 ? parsedPay : 0;
        const previewRemainingAfter = Math.max(
          0,
          Math.round((payTarget.balance - validPay) * 100) / 100
        );
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <form
              onSubmit={handlePaySubmit}
              className="w-full max-w-md rounded-xl border border-[#e4e1da] bg-white p-5 shadow-lg"
            >
              <h3 className="text-base font-semibold text-[#171614]">
                Record Payment — {payTarget.name}
              </h3>
              <p className="mt-1 text-xs text-[#6d6a64] tabular-nums">
                Balance before: {fmtCurrencyExact(payTarget.balance)} → after:{" "}
                <strong className="font-mono text-[#14533c]">
                  {fmtCurrencyExact(previewRemainingAfter)}
                </strong>
              </p>
              <div className="mt-4 space-y-3">
                {payTarget.type === "personal" && activeOwedPersonalDebts.length > 1 && (
                  <label className="block text-xs font-medium text-[#5b5853]">
                    Apply To Person
                    <select
                      value={payTarget.id}
                      onChange={(e) => {
                        const chosen = activeOwedPersonalDebts.find(
                          (d) => d.id === Number(e.target.value)
                        );
                        if (chosen) {
                          setPayTarget({
                            ...payTarget,
                            id: chosen.id,
                            name: chosen.personName,
                            balance: chosen.balance,
                          });
                        }
                      }}
                      className="mt-1 w-full rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-3 py-2 text-sm text-[#171614]"
                    >
                      {activeOwedPersonalDebts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.personName} ({fmtCurrencyExact(d.balance)} left)
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="block text-xs font-medium text-[#5b5853]">
                  Amount ($)
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    autoFocus
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {payTarget.suggestedAmount != null && payTarget.suggestedAmount > 0 && (
                    <button
                      type="button"
                      onClick={() => setPayAmount(String(payTarget.suggestedAmount))}
                      className="rounded border border-[#e4e1da] bg-[#faf9f6] px-2 py-0.5 font-mono text-[10px] font-medium text-[#14533c] hover:bg-[#eef5f1]"
                    >
                      Suggested ({fmtCurrencyExact(payTarget.suggestedAmount)})
                    </button>
                  )}
                  {payTarget.balance > 0 && (
                    <button
                      type="button"
                      onClick={() => setPayAmount(String(payTarget.balance))}
                      className="rounded border border-[#e4e1da] bg-[#faf9f6] px-2 py-0.5 font-mono text-[10px] font-medium text-[#5b5853] hover:bg-[#efede7]"
                    >
                      Full Balance ({fmtCurrencyExact(payTarget.balance)})
                    </button>
                  )}
                </div>
                <label className="block text-xs font-medium text-[#5b5853]">
                  Note
                  <input
                    type="text"
                    placeholder="e.g. Zelle / Venmo / Online"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 text-sm"
                  />
                </label>
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPayTarget(null)}
                  className="rounded-lg border border-[#e4e1da] px-3 py-1.5 text-xs font-medium text-[#5b5853]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#14533c] px-4 py-1.5 text-xs font-medium text-white"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Save Payment
                </button>
              </div>
            </form>
          </div>
        );
      })()}
    </div>
  );
}

export default function DebtsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-28 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
          <div className="h-64 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
        </div>
      }
    >
      <DebtsContent />
    </Suspense>
  );
}
