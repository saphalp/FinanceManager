"use client";

import React, { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Calendar,
  Car,
  CheckCircle2,
  History,
  Pencil,
  Percent,
  Plus,
  Trash2,
  Users,
} from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";
import {
  computeCardOptimizer,
  computeFinancialSummary,
  DebtStrategy,
  simulateDebtPayoff,
} from "@/lib/finance-engine";
import { computeUpcomingBills } from "@/lib/dashboard-engine";
import { fmtCurrency, fmtCurrencyExact } from "@/lib/format";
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
  const initialView = searchParams.get("view") === "optimizer" ? "optimizer" : "payoff";

  const {
    state,
    loading,
    patchFinance,
    saveCard,
    deleteCard,
    savePersonalDebt,
    deletePersonalDebt,
    recordDebtPayment,
    saving,
  } = useFinance();

  const [viewMode, setViewMode] = useState<"payoff" | "optimizer">(initialView);
  const [strategy, setStrategy] = useState<DebtStrategy>("avalanche");
  const [extraBudget, setExtraBudget] = useState<number | null>(null);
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
  } | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payNote, setPayNote] = useState("");

  const summary = useMemo(() => (state ? computeFinancialSummary(state) : null), [state]);
  const optimizer = useMemo(
    () => (state ? computeCardOptimizer(state.creditCards, state.budgets, state.transactions) : null),
    [state]
  );
  const activeExtra = extraBudget ?? state?.taxSettings.monthlyExtraDebtBudget ?? 1400;

  const avalancheSim = useMemo(() => {
    if (!state) return null;
    return simulateDebtPayoff(
      state.creditCards,
      state.autoLoan,
      state.personalDebts,
      "avalanche",
      activeExtra,
      true
    );
  }, [state, activeExtra]);

  const snowballSim = useMemo(() => {
    if (!state) return null;
    return simulateDebtPayoff(
      state.creditCards,
      state.autoLoan,
      state.personalDebts,
      "snowball",
      activeExtra,
      true
    );
  }, [state, activeExtra]);

  const activeSim = useMemo(() => {
    if (!state) return null;
    if (strategy === "avalanche") return avalancheSim;
    if (strategy === "snowball") return snowballSim;
    return simulateDebtPayoff(
      state.creditCards,
      state.autoLoan,
      state.personalDebts,
      strategy,
      activeExtra,
      true
    );
  }, [state, strategy, activeExtra, avalancheSim, snowballSim]);

  const upcomingBills = useMemo(
    () => (state ? computeUpcomingBills(state, 31) : []),
    [state]
  );

  if (loading || !state || !summary || !optimizer || !avalancheSim || !snowballSim || !activeSim) {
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

  const dueByDay = new Map<number, Array<{ name: string; amount: number; kind: string }>>();
  for (const c of state.creditCards) {
    if (c.balance <= 0) continue;
    const list = dueByDay.get(c.dueDay) ?? [];
    list.push({ name: c.name, amount: Math.min(c.balance, c.minPayment), kind: "Card" });
    dueByDay.set(c.dueDay, list);
  }
  if (state.autoLoan.currentBalance > 0) {
    const list = dueByDay.get(state.autoLoan.dueDay) ?? [];
    list.push({
      name: state.autoLoan.vehicleName,
      amount: Math.min(state.autoLoan.currentBalance, state.autoLoan.monthlyPayment),
      kind: "Auto",
    });
    dueByDay.set(state.autoLoan.dueDay, list);
  }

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
                onClick={() => setViewMode("payoff")}
                className={`rounded-md px-2.5 py-1.5 font-medium ${
                  viewMode === "payoff" ? "bg-[#14533c] text-white" : "text-[#5b5853]"
                }`}
              >
                Payoff &amp; Accounts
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

            <button
              onClick={() =>
                setEditingCard({
                  name: "",
                  issuer: "",
                  last4: "",
                  balance: 0,
                  creditLimit: 5000,
                  apr: 21.99,
                  minPayment: 50,
                  dueDay: 15,
                  statementDay: 20,
                  color: "#14533c",
                  rewards: { ...DEFAULT_REWARDS },
                  notes: "",
                })
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#e4e1da] bg-white px-3 py-1.5 text-xs font-medium text-[#171614] hover:bg-[#faf9f6]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Card
            </button>

            <button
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

        {viewMode === "payoff" && (
          <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[#eeebe4] pt-5 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-4">
              <div className="rounded-lg border border-[#e4e1da] bg-[#faf9f6] p-3.5">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>What if I add extra / month</span>
                  <span className="font-mono text-sm font-bold text-[#171614] tabular-nums">
                    +{fmtCurrency(activeExtra)}/mo
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={3200}
                  step={50}
                  value={activeExtra}
                  onChange={(e) => setExtraBudget(Number(e.target.value))}
                  className="mt-2.5 w-full accent-[#14533c]"
                />
                <div className="mt-1 flex justify-between text-[11px] text-[#6d6a64] tabular-nums">
                  <span>$0 extra</span>
                  <span>Total pay: {fmtCurrency(activeSim.totalMonthlyDebtPayment)}/mo</span>
                </div>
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
        )}
      </div>

      {viewMode === "optimizer" ? (
        <div className="rounded-xl border border-[#e4e1da] bg-white p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-[#171614]">
                <Percent className="h-4 w-4 text-[#14533c]" />
                Card Cashback Optimizer — Which Card to Use for What
              </h2>
              <p className="mt-0.5 text-xs text-[#6d6a64]">
                Calculated from your cards&apos; category multipliers and{" "}
                {optimizer.spendSourceUsed === "actual"
                  ? "your actual monthly spending."
                  : optimizer.spendSourceUsed === "mixed"
                  ? "your actual spending with budget fallbacks."
                  : "your monthly spending budget."}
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

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {optimizer.recommendations.map((rec) => (
              <div
                key={rec.category}
                className="rounded-xl border border-[#e4e1da] bg-[#faf9f6] p-4"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6d6a64]">
                    {rec.label}
                  </span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-xs font-bold text-emerald-800 tabular-nums">
                    {rec.rewardRatePct}% back
                  </span>
                </div>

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
              </div>
            ))}
          </div>
        </div>
      ) : (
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

          {/* Due-Date Calendar & Personal IOUs */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            {/* Due-Date Calendar & Reminders */}
            <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#171614]">
                  <Calendar className="h-4 w-4 text-[#6d6a64]" />
                  Due Dates &amp; Reminders
                </h2>
                <span className="text-xs text-[#8f8c85]">Next 30 days</span>
              </div>

              <div className="mt-3 space-y-2">
                {upcomingBills.slice(0, 5).map((b) => (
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
                ))}
              </div>

              <div className="mt-4 grid grid-cols-7 gap-1 border-t border-[#eeebe4] pt-3 text-center text-[11px]">
                {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
                  const items = dueByDay.get(day);
                  const hasDue = Boolean(items && items.length > 0);
                  return (
                    <div
                      key={day}
                      title={
                        items
                          ? items.map((it) => `${it.name}: ${fmtCurrency(it.amount)}`).join("\n")
                          : `Day ${day}`
                      }
                      className={`rounded py-1 font-mono tabular-nums ${
                        hasDue
                          ? "bg-[#14533c] font-bold text-white"
                          : "bg-[#faf9f6] text-[#8f8c85]"
                      }`}
                    >
                      {day}
                    </div>
                  );
                })}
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
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#171614]">
              <History className="h-4 w-4 text-[#6d6a64]" />
              Recorded Debt Payments
            </h2>
            {state.debtPaymentLogs.length === 0 ? (
              <p className="mt-3 text-xs text-[#8f8c85]">No recorded debt payments yet.</p>
            ) : (
              <div className="mt-3 divide-y divide-[#eeebe4]">
                {state.debtPaymentLogs.map((log) => (
                  <div key={log.id} className="flex items-center justify-between py-2 text-xs">
                    <div>
                      <span className="font-medium text-[#171614]">{log.targetName}</span>
                      <span className="ml-2 text-[#8f8c85]">
                        {log.paidAt.slice(0, 10)} • {log.note}
                      </span>
                    </div>
                    <span className="font-mono font-semibold text-emerald-600 tabular-nums">
                      -{fmtCurrencyExact(log.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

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
                  <label key={cat} className="text-xs capitalize text-[#5b5853]">
                    {cat}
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
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handlePaySubmit}
            className="w-full max-w-md rounded-xl border border-[#e4e1da] bg-white p-5 shadow-lg"
          >
            <h3 className="text-base font-semibold text-[#171614]">
              Record Payment — {payTarget.name}
            </h3>
            <p className="mt-1 text-xs text-[#6d6a64]">
              Remaining balance: {fmtCurrencyExact(payTarget.balance)}
            </p>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-medium text-[#5b5853]">
                Amount ($)
                <input
                  type="number"
                  step="0.01"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
                />
              </label>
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
      )}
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
