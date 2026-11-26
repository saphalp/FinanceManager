"use client";

import React, { useMemo, useState } from "react";
import {
  CreditCard as CardIcon,
  Plus,
  Sparkles,
  Upload,
  CheckCircle2,
  Pencil,
  Trash2,
} from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";
import {
  computeCardOptimizer,
  computeFinancialSummary,
  DebtStrategy,
  simulateDebtPayoff,
} from "@/lib/finance-engine";
import { fmtCurrency, fmtCurrencyExact } from "@/lib/format";
import { CardRewards, CreditCard } from "@/lib/types";
import { CsvImportModal } from "@/components/CsvImportModal";

const DEFAULT_REWARDS: CardRewards = {
  groceries: 1,
  dining: 1,
  gas: 1,
  travel: 1,
  streaming: 1,
  online: 1,
  other: 1,
};

export default function CreditCardsPage() {
  const { state, saveCard, deleteCard, recordDebtPayment, saving } = useFinance();
  const [strategy, setStrategy] = useState<DebtStrategy>("avalanche");
  const [extraBudget, setExtraBudget] = useState<number | null>(null);

  const [editingCard, setEditingCard] = useState<Partial<CreditCard> | null>(null);
  const [payModalCard, setPayModalCard] = useState<CreditCard | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payNote, setPayNote] = useState("");
  const [csvTarget, setCsvTarget] = useState<{ label: string; cardId: number | null } | null>(null);

  const summary = useMemo(() => (state ? computeFinancialSummary(state) : null), [state]);
  const optimizer = useMemo(
    () => (state ? computeCardOptimizer(state.creditCards, state.budgets) : null),
    [state]
  );

  const activeExtra = extraBudget ?? state?.taxSettings.monthlyExtraDebtBudget ?? 1400;

  const cardSim = useMemo(() => {
    if (!state) return null;
    return simulateDebtPayoff(
      state.creditCards,
      state.autoLoan,
      state.personalDebts,
      strategy,
      activeExtra,
      false // focus on credit cards payoff plan here
    );
  }, [state, strategy, activeExtra]);

  if (!state || !summary || !optimizer || !cardSim) return null;

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCard) return;
    await saveCard(editingCard);
    setEditingCard(null);
  };

  const handleRecordPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalCard) return;
    const amt = Number.parseFloat(payAmount);
    if (Number.isNaN(amt) || amt <= 0) return;
    await recordDebtPayment({
      targetType: "card",
      targetId: payModalCard.id,
      amount: amt,
      note: payNote || "Monthly card payment",
    });
    setPayModalCard(null);
    setPayAmount("");
    setPayNote("");
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Credit Cards & Optimizer
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Connect statements, plan monthly card payments, and maximize cashback per category.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setCsvTarget({ label: "Credit Card Statement", cardId: state.creditCards[0]?.id ?? null })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-4 w-4 text-blue-600" />
            Import Card CSV
          </button>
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
                color: "#1e293b",
                rewards: { ...DEFAULT_REWARDS },
                notes: "",
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            Add Credit Card
          </button>
        </div>
      </div>

      {/* Top Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Card Balances</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {fmtCurrency(summary.totalCardsDebt)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Across {state.creditCards.length} cards • Limit {fmtCurrency(summary.totalCardsLimit)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Overall Credit Utilization</p>
          <p
            className={`mt-1.5 text-2xl font-bold tabular-nums ${
              summary.overallUtilizationPct > 30 ? "text-amber-600" : "text-emerald-600"
            }`}
          >
            {summary.overallUtilizationPct.toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-slate-400">Target under 30% (ideal under 10%)</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Est. Monthly Interest</p>
          <p className="mt-1.5 text-2xl font-bold text-rose-600 tabular-nums">
            {fmtCurrency(summary.monthlyCardInterestEst)}/mo
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Weighted avg APR {summary.avgCardAprPct.toFixed(2)}%
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Optimal Annual Cashback</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-600 tabular-nums">
            {fmtCurrency(optimizer.estimatedAnnualCashback)}/yr
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            +{fmtCurrency(optimizer.extraRewardsVsFlat)} vs flat 1.5% card
          </p>
        </div>
      </div>

      {/* Cards Wallet Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {state.creditCards.map((card) => {
          const util = card.creditLimit > 0 ? (card.balance / card.creditLimit) * 100 : 0;
          return (
            <div
              key={card.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-11 w-14 items-center justify-center rounded-xl text-xs font-bold text-white shadow-xs"
                      style={{ backgroundColor: card.color }}
                    >
                      •••• {card.last4}
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">{card.name}</h3>
                      <p className="text-xs text-slate-500">
                        {card.issuer} • Due {card.dueDay}th • APR{" "}
                        <span className="font-semibold text-slate-800">{card.apr.toFixed(2)}%</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setEditingCard(card)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      title="Edit card"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => deleteCard(card.id)}
                      className="rounded-lg p-1.5 text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete card"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex items-baseline justify-between">
                  <div>
                    <span className="text-2xl font-bold text-slate-900 tabular-nums">
                      {fmtCurrency(card.balance)}
                    </span>
                    <span className="ml-1.5 text-xs text-slate-400 tabular-nums">
                      / {fmtCurrency(card.creditLimit)} limit
                    </span>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                      util > 50
                        ? "bg-rose-50 text-rose-700"
                        : util > 30
                        ? "bg-amber-50 text-amber-700"
                        : "bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {util.toFixed(0)}% util
                  </span>
                </div>

                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${
                      util > 50 ? "bg-rose-500" : util > 30 ? "bg-amber-500" : "bg-emerald-500"
                    }`}
                    style={{ width: `${Math.min(100, util)}%` }}
                  />
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                  {Object.entries(card.rewards)
                    .filter(([, rate]) => rate >= 2)
                    .map(([cat, rate]) => (
                      <span
                        key={cat}
                        className="rounded-md bg-slate-100 px-2 py-0.5 font-medium capitalize text-slate-700"
                      >
                        {rate}% {cat}
                      </span>
                    ))}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <span className="text-[11px] text-slate-400">
                  Min {fmtCurrency(card.minPayment)}/mo
                  {card.connectionStatus === "csv" ? " • CSV Synced" : ""}
                </span>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setCsvTarget({ label: card.name, cardId: card.id })}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Import CSV
                  </button>
                  <button
                    onClick={() => {
                      setPayModalCard(card);
                      setPayAmount(String(card.minPayment));
                    }}
                    className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    Log Payment
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Monthly Card Payoff Planner */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-5 lg:flex-row lg:items-center">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Monthly Payment Planner — Which Card to Pay This Month
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Adjust your extra monthly budget and strategy to see exact dollar allocations per card.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["avalanche", "Avalanche (Highest APR)"],
                ["utilization", "Credit Score (<30% Util)"],
                ["snowball", "Snowball (Smallest Bal)"],
              ] as Array<[DebtStrategy, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setStrategy(key)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                  strategy === key
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                <span>Extra Monthly Budget for Cards</span>
                <span className="text-sm font-bold text-blue-700 tabular-nums">
                  {fmtCurrency(activeExtra)}/mo
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={3000}
                step={50}
                value={activeExtra}
                onChange={(e) => setExtraBudget(Number(e.target.value))}
                className="mt-3 w-full accent-blue-600"
              />
              <div className="mt-1 flex justify-between text-[11px] text-slate-400">
                <span>$0 (Mins only)</span>
                <span>Surplus: {fmtCurrency(Math.max(0, summary.monthlyFreeCashFlow))}</span>
                <span>$3,000</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 p-3.5">
                <p className="text-[11px] font-medium text-slate-500">Cards Debt-Free In</p>
                <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                  {cardSim.monthsToDebtFree} mo
                </p>
                <p className="text-xs text-slate-400">{cardSim.debtFreeDateLabel}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5">
                <p className="text-[11px] font-medium text-slate-500">Interest Saved</p>
                <p className="mt-1 text-xl font-bold text-emerald-600 tabular-nums">
                  {fmtCurrency(cardSim.interestSaved)}
                </p>
                <p className="text-xs text-slate-400">{cardSim.monthsSaved} mo faster</p>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto lg:col-span-8">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="pb-2.5 font-medium">Card</th>
                  <th className="pb-2.5 text-right font-medium">Balance</th>
                  <th className="pb-2.5 text-right font-medium">APR</th>
                  <th className="pb-2.5 text-right font-medium">Minimum</th>
                  <th className="pb-2.5 text-right font-medium">Pay This Month</th>
                  <th className="pb-2.5 pl-4 font-medium">Why</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cardSim.thisMonthAllocations.map((alloc) => (
                  <tr key={alloc.key}>
                    <td className="py-3 font-medium text-slate-900">{alloc.name}</td>
                    <td className="py-3 text-right text-slate-600 tabular-nums">
                      {fmtCurrency(alloc.currentBalance)}
                    </td>
                    <td className="py-3 text-right text-slate-600 tabular-nums">
                      {alloc.apr.toFixed(2)}%
                    </td>
                    <td className="py-3 text-right text-slate-500 tabular-nums">
                      {fmtCurrency(alloc.minPayment)}
                    </td>
                    <td className="py-3 text-right font-bold text-blue-700 tabular-nums">
                      {fmtCurrency(alloc.recommendedPayment)}
                    </td>
                    <td className="py-3 pl-4 text-xs text-slate-500">{alloc.reason}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-slate-200 font-semibold text-slate-900">
                <tr>
                  <td className="pt-3">Total Monthly Card Payment</td>
                  <td colSpan={3} />
                  <td className="pt-3 text-right tabular-nums">
                    {fmtCurrency(cardSim.totalMonthlyDebtPayment)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>

      {/* Cashback Optimizer ("Which Card To Use For What") */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <Sparkles className="h-5 w-5 text-amber-500" />
              Card Cashback Optimizer — Which Card to Use for What
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Calculated from your cards&apos; category multipliers and your monthly spending budget.
            </p>
          </div>
          <div className="rounded-xl bg-emerald-50 px-3.5 py-2 text-right">
            <p className="text-[11px] font-medium text-emerald-700">Projected Rewards</p>
            <p className="text-sm font-bold text-emerald-900 tabular-nums">
              {fmtCurrencyExact(optimizer.estimatedMonthlyCashback)}/mo (
              {fmtCurrency(optimizer.estimatedAnnualCashback)}/yr)
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {optimizer.recommendations.map((rec) => (
            <div
              key={rec.category}
              className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {rec.label}
                </span>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800 tabular-nums">
                  {rec.rewardRatePct}% back
                </span>
              </div>

              <p className="mt-2 text-sm font-bold text-slate-900">
                {rec.bestCard ? rec.bestCard.name : "No card"}
              </p>

              <div className="mt-2 flex items-center justify-between text-xs text-slate-500 tabular-nums">
                <span>Spend: {fmtCurrency(rec.monthlySpend)}/mo</span>
                <span className="font-semibold text-emerald-700">
                  +{fmtCurrencyExact(rec.monthlyCashback)}/mo
                </span>
              </div>

              {rec.runnerUpCard && (
                <p className="mt-2 border-t border-slate-200/70 pt-2 text-[11px] text-slate-400">
                  Backup: {rec.runnerUpCard.name} ({rec.runnerUpRatePct}%)
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Edit / Add Card Modal */}
      {editingCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveCard}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-semibold text-slate-900">
              {editingCard.id ? "Edit Credit Card" : "Add Credit Card"}
            </h3>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-600">
                Card Name
                <input
                  type="text"
                  required
                  value={editingCard.name ?? ""}
                  onChange={(e) => setEditingCard({ ...editingCard, name: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Issuer & Last 4
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    placeholder="Issuer"
                    value={editingCard.issuer ?? ""}
                    onChange={(e) => setEditingCard({ ...editingCard, issuer: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
                  />
                  <input
                    type="text"
                    maxLength={4}
                    placeholder="1234"
                    value={editingCard.last4 ?? ""}
                    onChange={(e) => setEditingCard({ ...editingCard, last4: e.target.value })}
                    className="w-20 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 tabular-nums"
                  />
                </div>
              </label>

              <label className="text-xs font-medium text-slate-600">
                Current Balance ($)
                <input
                  type="number"
                  step="0.01"
                  required
                  value={editingCard.balance ?? 0}
                  onChange={(e) =>
                    setEditingCard({ ...editingCard, balance: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Credit Limit ($)
                <input
                  type="number"
                  step="1"
                  required
                  value={editingCard.creditLimit ?? 5000}
                  onChange={(e) =>
                    setEditingCard({ ...editingCard, creditLimit: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>

              <label className="text-xs font-medium text-slate-600">
                APR (%)
                <input
                  type="number"
                  step="0.01"
                  required
                  value={editingCard.apr ?? 20}
                  onChange={(e) =>
                    setEditingCard({ ...editingCard, apr: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Min Payment ($) & Due Day
                <div className="mt-1 flex gap-2">
                  <input
                    type="number"
                    step="1"
                    value={editingCard.minPayment ?? 50}
                    onChange={(e) =>
                      setEditingCard({ ...editingCard, minPayment: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={editingCard.dueDay ?? 15}
                    onChange={(e) =>
                      setEditingCard({ ...editingCard, dueDay: Number(e.target.value) })
                    }
                    className="w-20 rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </label>
            </div>

            <div className="mt-4 border-t border-slate-100 pt-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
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
                  <label key={cat} className="text-xs capitalize text-slate-600">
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
                      className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm tabular-nums"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingCard(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                {saving ? "Saving..." : "Save Card"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Log Card Payment Modal */}
      {payModalCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleRecordPay}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h3 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <CardIcon className="h-5 w-5 text-blue-600" />
              Log Payment — {payModalCard.name}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Current balance: {fmtCurrencyExact(payModalCard.balance)}. Recording a payment updates the balance and logs it in your transaction history.
            </p>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-medium text-slate-600">
                Payment Amount ($)
                <input
                  type="number"
                  step="0.01"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600">
                Note (optional)
                <input
                  type="text"
                  placeholder="e.g. November extra payment"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayModalCard(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                <CheckCircle2 className="h-4 w-4" />
                Record Payment
              </button>
            </div>
          </form>
        </div>
      )}

      {csvTarget && (
        <CsvImportModal
          open={true}
          onClose={() => setCsvTarget(null)}
          targetLabel={csvTarget.label}
          cardId={csvTarget.cardId}
        />
      )}
    </div>
  );
}
