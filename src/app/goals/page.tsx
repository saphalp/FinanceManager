"use client";

import React, { useMemo, useState } from"react";
import Link from"next/link";
import { Pencil, Plus, Trash2, X } from"lucide-react";
import { useFinance } from"@/components/FinanceProvider";
import { computeGoalProgress } from"@/lib/budgets-goals-engine";
import { computeFinancialSummary } from"@/lib/finance-engine";
import { fmtCurrency, fmtCurrencyExact } from"@/lib/format";
import { SavingsGoal } from"@/lib/types";

export default function GoalsPage() {
  const { state, loading, saving, refDate, saveGoal, contributeToGoal, deleteGoal } = useFinance();

  const [editingGoal, setEditingGoal] = useState<Partial<SavingsGoal> | null>(null);
  const [contribTarget, setContribTarget] = useState<{ id: number; name: string } | null>(null);
  const [contribAmt, setContribAmt] = useState("250");

  const goalItems = useMemo(
    () => (state ? computeGoalProgress(state.goals, refDate) : []),
    [state, refDate]
  );
  const finSummary = useMemo(
    () => (state ? computeFinancialSummary(state) : null),
    [state]
  );

  if (loading || !state || !finSummary) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
        <div className="h-64 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
      </div>
    );
  }

  const totalSaved = goalItems.reduce((s, g) => s + g.currentAmount, 0);
  const totalTarget = goalItems.reduce((s, g) => s + g.targetAmount, 0);
  const overallPct = totalTarget > 0 ? Math.min(100, (totalSaved / totalTarget) * 100) : 0;

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGoal) return;
    await saveGoal(editingGoal);
    setEditingGoal(null);
  };

  const handleContribute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contribTarget) return;
    const amt = Number.parseFloat(contribAmt);
    if (Number.isNaN(amt) || amt <= 0) return;
    await contributeToGoal(contribTarget.id, amt);
    setContribTarget(null);
  };

  return (
    <div className="space-y-6">
      {/* Header + Key Number + Primary Progress Bar */}
      <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[#6d6a64]">
              Savings Goals
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
              <h1 className="text-3xl font-bold tracking-tight text-[#171614] tabular-nums">
                {fmtCurrencyExact(totalSaved)}
              </h1>
              <span className="text-sm text-[#6d6a64] tabular-nums">
                saved of {fmtCurrency(totalTarget)} target across {goalItems.length} goal
                {goalItems.length === 1 ? "" : "s"}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#6d6a64] tabular-nums">
              Liquid cash available:{""}
              <Link href="/assets" className="font-medium underline">
                {fmtCurrency(finSummary.liquidCash)}
              </Link>{""}
              ({finSummary.runwayMonths.toFixed(1)} months runway)
            </p>
          </div>

          <button
            onClick={() =>
              setEditingGoal({
                name:"",
                targetAmount: 5000,
                currentAmount: 0,
                monthlyContribution: 400,
                targetDate:"",
                notes:"",
              })
            }
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#14533c] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#114431]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Savings Goal
          </button>
        </div>

        <div className="mt-5">
          <div className="mb-1.5 flex justify-between text-xs text-[#6d6a64] tabular-nums">
            <span>Overall progress</span>
            <span>{overallPct.toFixed(1)}%</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#f2efe8]">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all"
              style={{ width: `${overallPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Goals List */}
      {goalItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#e4e1da] bg-white p-8 text-center text-sm text-[#6d6a64]">
          No savings goals yet. Add an emergency fund, car payoff reserve, or travel goal to project completion dates.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {goalItems.map((g) => (
            <div
              key={g.id}
              className="flex flex-col justify-between rounded-xl border border-[#e4e1da] bg-white p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-[#171614]">
                      {g.name}
                    </h2>
                    {g.notes && (
                      <p className="mt-0.5 text-xs text-[#6d6a64]">
                        {g.notes}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() =>
                        setEditingGoal({
                          id: g.id,
                          name: g.name,
                          targetAmount: g.targetAmount,
                          currentAmount: g.currentAmount,
                          monthlyContribution: g.monthlyContribution,
                          targetDate: g.targetDate ?? "",
                          notes: g.notes,
                        })
                      }
                      className="rounded p-1 text-[#8f8c85] hover:bg-[#f2efe8] hover:text-[#4a4843]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => deleteGoal(g.id)}
                      className="rounded p-1 text-[#b5b2aa] hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex items-baseline justify-between font-mono tabular-nums">
                  <div>
                    <span className="text-xl font-bold text-[#171614]">
                      {fmtCurrencyExact(g.currentAmount)}
                    </span>
                    <span className="ml-1.5 text-xs text-[#8f8c85]">
                      / {fmtCurrency(g.targetAmount)}
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-emerald-600">
                    {g.progressPct.toFixed(0)}%
                  </span>
                </div>

                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#f2efe8]">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all"
                    style={{ width: `${g.progressPct}%` }}
                  />
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-[#6d6a64]">
                  <div>
                    <span>Monthly pace: </span>
                    <span className="font-mono font-semibold text-[#2f2d29]">
                      {fmtCurrency(g.monthlyContribution)}/mo
                    </span>
                  </div>
                  <div className="text-right">
                    <span>Projected: </span>
                    <span className="font-semibold text-[#2f2d29]">
                      {g.projectedDateLabel}
                    </span>
                  </div>
                </div>

                {g.targetDate && g.requiredMonthlyForTargetDate !== null && (
                  <p
                    className={`mt-2 text-xs ${
                      g.onTrack
                        ? "text-emerald-600"
                        : "text-red-600"
                    }`}
                  >
                    Target {g.targetDate}: requires {fmtCurrency(g.requiredMonthlyForTargetDate)}/mo (
                    {g.onTrack ? "on track" : "behind pace"})
                  </p>
                )}
              </div>

              {g.remaining > 0 && (
                <div className="mt-4 border-t border-[#eeebe4] pt-3">
                  <button
                    onClick={() => {
                      setContribTarget({ id: g.id, name: g.name });
                      setContribAmt(String(Math.min(g.remaining, g.monthlyContribution || 250)));
                    }}
                    className="w-full rounded-lg border border-[#e4e1da] py-1.5 text-xs font-medium text-[#4a4843] hover:bg-[#faf9f6]"
                  >
                    Add Contribution ({fmtCurrency(g.remaining)} left)
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Goal Modal */}
      {editingGoal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSaveGoal}
            className="w-full max-w-md rounded-xl border border-[#e4e1da] bg-white p-5 shadow-lg"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#171614]">
                {editingGoal.id ? "Edit Savings Goal" : "Add Savings Goal"}
              </h3>
              <button
                type="button"
                onClick={() => setEditingGoal(null)}
                className="rounded p-1 text-[#8f8c85] hover:bg-[#f2efe8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <label className="block text-xs font-medium text-[#5b5853]">
                Goal Name
                <input
                  type="text"
                  required
                  placeholder="e.g. 3-Month Emergency Fund"
                  value={editingGoal.name ?? ""}
                  onChange={(e) => setEditingGoal({ ...editingGoal, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 text-sm"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-[#5b5853]">
                  Target Amount ($)
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={editingGoal.targetAmount ?? 0}
                    onChange={(e) =>
                      setEditingGoal({ ...editingGoal, targetAmount: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs font-medium text-[#5b5853]">
                  Saved So Far ($)
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={editingGoal.currentAmount ?? 0}
                    onChange={(e) =>
                      setEditingGoal({ ...editingGoal, currentAmount: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-[#5b5853]">
                  Monthly Contribution ($)
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={editingGoal.monthlyContribution ?? 0}
                    onChange={(e) =>
                      setEditingGoal({
                        ...editingGoal,
                        monthlyContribution: Number(e.target.value),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs font-medium text-[#5b5853]">
                  Target Date (optional)
                  <input
                    type="date"
                    value={editingGoal.targetDate ?? ""}
                    onChange={(e) =>
                      setEditingGoal({
                        ...editingGoal,
                        targetDate: e.target.value || null,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <label className="block text-xs font-medium text-[#5b5853]">
                Notes
                <input
                  type="text"
                  value={editingGoal.notes ?? ""}
                  onChange={(e) => setEditingGoal({ ...editingGoal, notes: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingGoal(null)}
                className="rounded-lg border border-[#e4e1da] px-3 py-1.5 text-xs font-medium text-[#5b5853]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#14533c] px-4 py-1.5 text-xs font-medium text-white"
              >
                Save Goal
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Contribution Modal */}
      {contribTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleContribute}
            className="w-full max-w-sm rounded-xl border border-[#e4e1da] bg-white p-5 shadow-lg"
          >
            <h3 className="text-base font-semibold text-[#171614]">
              Contribute to {contribTarget.name}
            </h3>
            <label className="mt-3 block text-xs font-medium text-[#5b5853]">
              Amount ($)
              <input
                type="number"
                step="0.01"
                required
                value={contribAmt}
                onChange={(e) => setContribAmt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#e4e1da] px-3 py-2 font-mono text-sm tabular-nums"
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setContribTarget(null)}
                className="rounded-lg border border-[#e4e1da] px-3 py-1.5 text-xs font-medium text-[#5b5853]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
              >
                Add Funds
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
