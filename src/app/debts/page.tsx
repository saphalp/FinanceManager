"use client";

import React, { useMemo, useState } from "react";
import {
  Car,
  CheckCircle2,
  Pencil,
  Plus,
  Trash2,
  Users,
  TrendingDown,
  History,
} from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";
import {
  computeFinancialSummary,
  DebtStrategy,
  simulateDebtPayoff,
} from "@/lib/finance-engine";
import { fmtCurrency, fmtCurrencyExact } from "@/lib/format";
import { DebtPaydownChart } from "@/components/Charts";
import { PersonalDebt } from "@/lib/types";

export default function DebtsPage() {
  const {
    state,
    patchFinance,
    savePersonalDebt,
    deletePersonalDebt,
    recordDebtPayment,
    saving,
  } = useFinance();

  const [strategy, setStrategy] = useState<DebtStrategy>("avalanche");
  const [extraBudget, setExtraBudget] = useState<number | null>(null);

  const [editingAuto, setEditingAuto] = useState(false);
  const [autoDraft, setAutoDraft] = useState<{
    lender: string;
    vehicleName: string;
    currentBalance: number;
    originalAmount: number;
    apr: number;
    monthlyPayment: number;
    estimatedVehicleValue: number;
  } | null>(null);

  const [editingPerson, setEditingPerson] = useState<Partial<PersonalDebt> | null>(null);
  const [payTarget, setPayTarget] = useState<{
    type: "personal" | "auto";
    id: number;
    name: string;
    balance: number;
  } | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payNote, setPayNote] = useState("");

  const summary = useMemo(() => (state ? computeFinancialSummary(state) : null), [state]);
  const activeExtra = extraBudget ?? state?.taxSettings.monthlyExtraDebtBudget ?? 1400;

  const sim = useMemo(() => {
    if (!state) return null;
    return simulateDebtPayoff(
      state.creditCards,
      state.autoLoan,
      state.personalDebts,
      strategy,
      activeExtra,
      true
    );
  }, [state, strategy, activeExtra]);

  if (!state || !summary || !sim) return null;

  const autoEquity = state.autoLoan.estimatedVehicleValue - state.autoLoan.currentBalance;
  const autoPaidPct =
    state.autoLoan.originalAmount > 0
      ? Math.max(
          0,
          Math.min(
            100,
            ((state.autoLoan.originalAmount - state.autoLoan.currentBalance) /
              state.autoLoan.originalAmount) *
              100
          )
        )
      : 0;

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
      note: payNote || "Debt repayment",
    });
    setPayTarget(null);
    setPayAmount("");
    setPayNote("");
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Debts & Personal Ledger
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Track total debt paydown across credit cards, your auto loan, and money owed to people.
          </p>
        </div>

        <button
          onClick={() =>
            setEditingPerson({
              personName: "",
              balance: 0,
              originalAmount: 0,
              dueNote: "Flexible / 0% APR",
              priority: state.personalDebts.length + 1,
              notes: "",
            })
          }
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" />
          Add Personal Debt
        </button>
      </div>

      {/* Top Debt Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total All Debts</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {fmtCurrency(summary.totalDebt)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            {fmtCurrency(summary.totalCardsDebt)} cards • {fmtCurrency(summary.autoLoanDebt)} auto •{" "}
            {fmtCurrency(summary.personalDebtTotal)} people
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Completely Debt-Free</p>
          <p className="mt-1.5 text-2xl font-bold text-blue-600 tabular-nums">
            {sim.debtFreeDateLabel}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            In {sim.monthsToDebtFree} months ({sim.monthsSaved} mo faster)
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Interest Saved vs Mins</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-600 tabular-nums">
            {fmtCurrency(sim.interestSaved)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Cards clear in {sim.monthsCardsFree} mo
          </p>
        </div>
      </div>

      {/* Debt Trajectory Simulator */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <TrendingDown className="h-5 w-5 text-blue-600" />
              How Your Total Debt Decreases Over Time
            </h2>
            <p className="text-xs text-slate-500">
              Compare payoff order strategies and extra monthly payment power.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["avalanche", "Avalanche (Save Most $)"],
                ["personal_first", "People First (Nemica/Anup/Biswo)"],
                ["snowball", "Snowball (Quick Wins)"],
              ] as Array<[DebtStrategy, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setStrategy(k)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                  strategy === k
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
          <div className="lg:col-span-8">
            <DebtPaydownChart data={sim.trajectory} />
          </div>
          <div className="space-y-4 lg:col-span-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                <span>Extra Monthly Payment</span>
                <span className="text-sm font-bold text-blue-700 tabular-nums">
                  {fmtCurrency(activeExtra)}/mo
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={3200}
                step={50}
                value={activeExtra}
                onChange={(e) => setExtraBudget(Number(e.target.value))}
                className="mt-3 w-full accent-blue-600"
              />
              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                <span>Total monthly debt pay:</span>
                <span className="font-semibold text-slate-700 tabular-nums">
                  {fmtCurrency(sim.totalMonthlyDebtPayment)}/mo
                </span>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 p-4 text-xs">
              <p className="font-semibold uppercase tracking-wider text-slate-400">
                Payoff Order Milestones
              </p>
              <div className="flex justify-between py-1">
                <span className="text-slate-600">Personal Debts Cleared</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  Month {sim.monthsPersonalFree}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-600">Credit Cards Cleared</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  Month {sim.monthsCardsFree}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-100 pt-2">
                <span className="font-medium text-slate-800">Auto Loan + All Debt $0</span>
                <span className="font-bold text-emerald-600 tabular-nums">
                  Month {sim.monthsToDebtFree}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Personal Debts (Nemica, Anup, Biswo) + Auto Loan */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Personal Debts Manager */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs xl:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Users className="h-5 w-5 text-amber-500" />
                Personal Debts (People You Owe)
              </h2>
              <p className="text-xs text-slate-500">
                Total owed: {fmtCurrency(summary.personalDebtTotal)} across {state.personalDebts.length}{" "}
                people. Log partial payments anytime.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {state.personalDebts.map((p) => {
              const paid = Math.max(0, p.originalAmount - p.balance);
              const pct = p.originalAmount > 0 ? (paid / p.originalAmount) * 100 : 100;
              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-semibold text-slate-900">{p.personName}</h3>
                        {p.balance <= 0 ? (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            Settled
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                            {p.dueNote || "0% APR"}
                          </span>
                        )}
                      </div>
                      {p.notes && <p className="mt-0.5 text-xs text-slate-500">{p.notes}</p>}
                    </div>

                    <div className="text-right">
                      <p className="text-lg font-bold text-slate-900 tabular-nums">
                        {fmtCurrencyExact(p.balance)}
                      </p>
                      <p className="text-[11px] text-slate-400 tabular-nums">
                        of {fmtCurrency(p.originalAmount)} original
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {pct.toFixed(0)}% repaid ({fmtCurrency(paid)} paid)
                    </span>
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
                          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                        >
                          Record Payment
                        </button>
                      )}
                      <button
                        onClick={() => setEditingPerson(p)}
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100"
                        title="Edit"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => deletePersonalDebt(p.id)}
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Auto Loan Tracker */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs xl:col-span-5">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Car className="h-5 w-5 text-blue-600" />
                Auto Loan
              </h2>
              <p className="text-xs text-slate-500">
                {state.autoLoan.lender} • {state.autoLoan.vehicleName}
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
                  estimatedVehicleValue: state.autoLoan.estimatedVehicleValue,
                });
                setEditingAuto((v) => !v);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <Pencil className="h-3.5 w-3.5" /> Edit Loan
            </button>
          </div>

          {editingAuto && autoDraft ? (
            <form onSubmit={handleSaveAuto} className="mt-4 space-y-3 rounded-xl bg-slate-50 p-4">
              <div className="grid grid-cols-2 gap-2.5">
                <label className="text-xs text-slate-600">
                  Lender
                  <input
                    type="text"
                    value={autoDraft.lender}
                    onChange={(e) => setAutoDraft({ ...autoDraft, lender: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  Vehicle
                  <input
                    type="text"
                    value={autoDraft.vehicleName}
                    onChange={(e) => setAutoDraft({ ...autoDraft, vehicleName: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  Balance ($)
                  <input
                    type="number"
                    value={autoDraft.currentBalance}
                    onChange={(e) =>
                      setAutoDraft({ ...autoDraft, currentBalance: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm tabular-nums"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  APR (%)
                  <input
                    type="number"
                    step="0.01"
                    value={autoDraft.apr}
                    onChange={(e) => setAutoDraft({ ...autoDraft, apr: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm tabular-nums"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  Monthly Payment ($)
                  <input
                    type="number"
                    value={autoDraft.monthlyPayment}
                    onChange={(e) =>
                      setAutoDraft({ ...autoDraft, monthlyPayment: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm tabular-nums"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  Est. Vehicle Value ($)
                  <input
                    type="number"
                    value={autoDraft.estimatedVehicleValue}
                    onChange={(e) =>
                      setAutoDraft({
                        ...autoDraft,
                        estimatedVehicleValue: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm tabular-nums"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingAuto(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
                >
                  Save Auto Loan
                </button>
              </div>
            </form>
          ) : (
            <div className="mt-5 space-y-4">
              <div className="flex items-baseline justify-between">
                <div>
                  <p className="text-xs text-slate-500">Remaining Principal</p>
                  <p className="text-3xl font-bold text-slate-900 tabular-nums">
                    {fmtCurrency(state.autoLoan.currentBalance)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500">APR & Monthly</p>
                  <p className="text-sm font-semibold text-slate-900 tabular-nums">
                    {state.autoLoan.apr.toFixed(2)}% • {fmtCurrency(state.autoLoan.monthlyPayment)}/mo
                  </p>
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs text-slate-500 tabular-nums">
                  <span>{autoPaidPct.toFixed(0)}% paid off</span>
                  <span>Original {fmtCurrency(state.autoLoan.originalAmount)}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-blue-600"
                    style={{ width: `${autoPaidPct}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-xs">
                <div>
                  <p className="text-slate-500">Est. Vehicle Value</p>
                  <p className="mt-0.5 font-semibold text-slate-900 tabular-nums">
                    {fmtCurrency(state.autoLoan.estimatedVehicleValue)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Net Vehicle Equity</p>
                  <p
                    className={`mt-0.5 font-semibold tabular-nums ${
                      autoEquity >= 0 ? "text-emerald-600" : "text-amber-600"
                    }`}
                  >
                    {fmtCurrency(autoEquity)}
                  </p>
                </div>
              </div>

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
                className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
              >
                Log Auto Loan Payment
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Payment Log History */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <History className="h-4 w-4 text-slate-500" />
          Recorded Debt Payments
        </h2>
        {state.debtPaymentLogs.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">
            No payments logged yet. Use &ldquo;Record Payment&rdquo; above or on Credit Cards to track paydowns.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-slate-100">
            {state.debtPaymentLogs.map((log) => (
              <div key={log.id} className="flex items-center justify-between py-2.5 text-sm">
                <div>
                  <p className="font-medium text-slate-900">{log.targetName}</p>
                  <p className="text-xs text-slate-400">
                    {log.paidAt.slice(0, 10)} • {log.targetType.toUpperCase()} • {log.note}
                  </p>
                </div>
                <span className="font-semibold text-emerald-600 tabular-nums">
                  -{fmtCurrencyExact(log.amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit / Add Personal Debt Modal */}
      {editingPerson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSavePerson}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-semibold text-slate-900">
              {editingPerson.id ? `Edit Debt — ${editingPerson.personName}` : "Add Personal Debt"}
            </h3>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-medium text-slate-600">
                Person Name
                <input
                  type="text"
                  required
                  value={editingPerson.personName ?? ""}
                  onChange={(e) =>
                    setEditingPerson({ ...editingPerson, personName: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-slate-600">
                  Remaining Balance ($)
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={editingPerson.balance ?? 0}
                    onChange={(e) =>
                      setEditingPerson({ ...editingPerson, balance: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600">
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
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </label>
              </div>
              <label className="block text-xs font-medium text-slate-600">
                Terms / Due Note
                <input
                  type="text"
                  value={editingPerson.dueNote ?? ""}
                  onChange={(e) => setEditingPerson({ ...editingPerson, dueNote: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600">
                Notes
                <input
                  type="text"
                  value={editingPerson.notes ?? ""}
                  onChange={(e) => setEditingPerson({ ...editingPerson, notes: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPerson(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Payment Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={handlePaySubmit}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-semibold text-slate-900">
              Record Payment to {payTarget.name}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Remaining balance: {fmtCurrencyExact(payTarget.balance)}
            </p>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-medium text-slate-600">
                Amount ($)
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
                Note (e.g. Zelle / Venmo / Cash)
                <input
                  type="text"
                  placeholder="Zelle transfer"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white"
              >
                <CheckCircle2 className="h-4 w-4" />
                Save Payment
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
