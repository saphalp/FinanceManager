"use client";

import React, { useMemo, useState } from"react";
import Link from"next/link";
import { Pencil, Plus, RotateCcw, Trash2 } from"lucide-react";
import { useFinance } from"@/components/FinanceProvider";
import { computeBudgetProgress } from"@/lib/budgets-goals-engine";
import { fmtCurrency, fmtCurrencyExact } from"@/lib/format";
import { SpendCategory } from"@/lib/types";

export default function BudgetsPage() {
  const { state, loading, saving, patchFinance } = useFinance();

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editLimit, setEditLimit] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [newLimit, setNewLimit] = useState("");
  const [newEssential, setNewEssential] = useState(true);
  const [newRollover, setNewRollover] = useState(false);
  const [newSpendCat, setNewSpendCat] = useState<SpendCategory>("other");

  const budgetSummary = useMemo(
    () => (state ? computeBudgetProgress(state.budgets, state.transactions) : null),
    [state]
  );

  if (loading || !state || !budgetSummary) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
        <div className="h-64 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
      </div>
    );
  }

  const handleSaveLimit = async (id: number) => {
    const val = Number.parseFloat(editLimit);
    if (Number.isNaN(val) || val < 0) return;
    await patchFinance({ budgetItem: { id, monthlyLimit: val } });
    setEditingId(null);
  };

  const handleToggleRollover = async (id: number, current: boolean) => {
    await patchFinance({ budgetItem: { id, rollover: !current } });
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number.parseFloat(newLimit);
    if (!newCat.trim() || Number.isNaN(val) || val < 0) return;
    await patchFinance({
      budgetItem: {
        category: newCat.trim(),
        monthlyLimit: val,
        isEssential: newEssential,
        spendCategory: newSpendCat,
        rollover: newRollover,
      },
    });
    setNewCat("");
    setNewLimit("");
    setNewRollover(false);
    setShowAdd(false);
  };

  const overallBarColor =
    budgetSummary.overallUsedPct >= 100
      ? "bg-red-600"
      : budgetSummary.overallUsedPct >= 80
      ? "bg-amber-500"
      : "bg-[#5b5853]";

  return (
    <div className="space-y-6">
      {/* Header + Key Number + Primary Pace Chart */}
      <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[#6d6a64]">
              This Month&apos;s Budgets
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
              <h1 className="text-3xl font-bold tracking-tight text-[#171614] tabular-nums">
                {fmtCurrencyExact(budgetSummary.totalSpent)}
              </h1>
              <span className="text-sm text-[#6d6a64] tabular-nums">
                of {fmtCurrency(budgetSummary.totalEffectiveBudget)} budgeted
              </span>
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  budgetSummary.totalRemaining >= 0
                    ? "text-emerald-600"
                    : "text-red-600"
                }`}
              >
                ({budgetSummary.totalRemaining >= 0 ? "+" : ""}
                {fmtCurrency(budgetSummary.totalRemaining)} left)
              </span>
            </div>
          </div>

          <button
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#14533c] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#114431]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Budget Category
          </button>
        </div>

        {/* Primary Pace Visual */}
        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between text-xs text-[#5b5853]">
            <span className="tabular-nums">
              {Math.round(budgetSummary.overallUsedPct)}% of total budget used
            </span>
            <span className="tabular-nums text-[#6d6a64]">
              {Math.round(budgetSummary.monthElapsedPct)}% through the month
            </span>
          </div>
          <div className="relative h-3 w-full overflow-hidden rounded-full bg-[#f2efe8]">
            <div
              className={`h-full rounded-full transition-all ${overallBarColor}`}
              style={{ width: `${Math.min(100, budgetSummary.overallUsedPct)}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-black/60"
              style={{ left: `${Math.min(100, budgetSummary.monthElapsedPct)}%` }}
              title={`Month elapsed: ${Math.round(budgetSummary.monthElapsedPct)}%`}
            />
          </div>
        </div>

        {showAdd && (
          <form
            onSubmit={handleAdd}
            className="mt-4 grid grid-cols-1 gap-2.5 border-t border-[#eeebe4] pt-4 sm:grid-cols-5"
          >
            <input
              type="text"
              placeholder="Category name"
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
              className="rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-3 py-1.5 text-xs sm:col-span-2"
              required
            />
            <input
              type="number"
              placeholder="Monthly limit ($)"
              value={newLimit}
              onChange={(e) => setNewLimit(e.target.value)}
              className="rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-3 py-1.5 font-mono text-xs tabular-nums"
              required
            />
            <select
              value={newSpendCat}
              onChange={(e) => setNewSpendCat(e.target.value as SpendCategory)}
              className="rounded-lg border border-[#e4e1da] bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="groceries">Groceries</option>
              <option value="dining">Dining</option>
              <option value="gas">Gas</option>
              <option value="travel">Travel</option>
              <option value="streaming">Streaming/Util</option>
              <option value="online">Online</option>
              <option value="other">Other</option>
            </select>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#14533c] px-3 py-1.5 text-xs font-medium text-white"
            >
              Save Category
            </button>
            <div className="flex flex-wrap items-center gap-4 text-xs text-[#5b5853] sm:col-span-5">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={newEssential}
                  onChange={(e) => setNewEssential(e.target.checked)}
                />
                Essential cost (counted in runway)
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={newRollover}
                  onChange={(e) => setNewRollover(e.target.checked)}
                />
                Roll over unspent balance from prior month
              </label>
            </div>
          </form>
        )}
      </div>

      {/* Category Progress Rows */}
      {budgetSummary.items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#e4e1da] bg-white p-8 text-center text-sm text-[#6d6a64]">
          No budget categories yet. Click <strong>Add Budget Category</strong> above to set monthly spending targets.
        </div>
      ) : (
        <div className="rounded-xl border border-[#e4e1da] bg-white divide-y divide-[#eeebe4]">
          {budgetSummary.items.map((item) => {
            const barClass =
              item.status === "over"
                ? "bg-red-600"
                : item.status === "warning"
                ? "bg-amber-500"
                : "bg-[#5b5853]";

            return (
              <div key={item.id} className="p-4 sm:p-5">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/transactions?category=${encodeURIComponent(item.category)}`}
                        className="text-sm font-semibold text-[#171614] hover:underline"
                      >
                        {item.category}
                      </Link>
                      {item.rolloverEnabled && item.rolloverAmount > 0 && (
                        <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-700">
                          +{fmtCurrency(item.rolloverAmount)} rolled over
                        </span>
                      )}
                      {item.status === "over" && (
                        <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-red-700">
                          Over budget
                        </span>
                      )}
                      {item.status === "warning" && (
                        <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                          80%+ used
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[#6d6a64]">
                      {item.paceLabel}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    {editingId === item.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          value={editLimit}
                          onChange={(e) => setEditLimit(e.target.value)}
                          className="w-24 rounded-lg border border-[#d8d4ca] px-2 py-1 text-right font-mono text-xs tabular-nums"
                          autoFocus
                        />
                        <button
                          onClick={() => handleSaveLimit(item.id)}
                          className="rounded-lg bg-[#14533c] px-2.5 py-1 text-xs font-medium text-white"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <Link
                        href={`/transactions?category=${encodeURIComponent(item.category)}`}
                        className="text-right font-mono text-sm tabular-nums"
                      >
                        <span className="font-semibold text-[#171614]">
                          {fmtCurrencyExact(item.spentThisMonth)}
                        </span>
                        <span className="text-[#8f8c85]">
                          {""}
                          / {fmtCurrency(item.effectiveLimit)}
                        </span>
                      </Link>
                    )}

                    <button
                      onClick={() => handleToggleRollover(item.id, item.rolloverEnabled)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                        item.rolloverEnabled
                          ? "border-[#14533c] bg-[#14533c] text-white"
                          : "border-[#e4e1da] text-[#6d6a64] hover:bg-[#faf9f6]"
                      }`}
                      title="Toggle rollover of unspent budget"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Rollover
                    </button>

                    <button
                      onClick={() => {
                        setEditingId(item.id);
                        setEditLimit(String(item.baseLimit));
                      }}
                      className="rounded p-1 text-[#8f8c85] hover:bg-[#f2efe8] hover:text-[#4a4843]"
                      title="Edit monthly limit"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>

                    <button
                      onClick={() => patchFinance({ deleteBudgetId: item.id })}
                      className="rounded p-1 text-[#b5b2aa] hover:bg-red-50 hover:text-red-600"
                      title="Delete category"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="relative mt-3 h-2 w-full overflow-hidden rounded-full bg-[#f2efe8]">
                  <div
                    className={`h-full rounded-full transition-all ${barClass}`}
                    style={{ width: `${Math.min(100, item.usedPct)}%` }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-black/60"
                    style={{ left: `${Math.min(100, item.monthElapsedPct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
