"use client";

import React, { useMemo, useState } from"react";
import Link from"next/link";
import { Pencil, Plus, RotateCcw, Trash2 } from"lucide-react";
import { useFinance } from"@/components/FinanceProvider";
import { computeBudgetProgress } from"@/lib/budgets-goals-engine";
import {
  categoryToRewardBucket,
  getDefaultEssentialForCategory,
  isPaymentCategory,
} from"@/lib/categories";
import { fmtCurrency, fmtCurrencyExact } from"@/lib/format";

export default function BudgetsPage() {
  const { state, loading, saving, refDate, patchFinance } = useFinance();

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editCat, setEditCat] = useState("");
  const [editLimit, setEditLimit] = useState("");
  const [editEssential, setEditEssential] = useState(true);
  const [editRollover, setEditRollover] = useState(false);
  const [editDueDay, setEditDueDay] = useState<string>("");
  const [showAdd, setShowAdd] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [newLimit, setNewLimit] = useState("");
  const [newEssential, setNewEssential] = useState(true);
  const [newRollover, setNewRollover] = useState(false);
  const [newDueDay, setNewDueDay] = useState<string>("");

  const budgetSummary = useMemo(
    () => (state ? computeBudgetProgress(state.budgets, state.transactions, refDate) : null),
    [state, refDate]
  );

  if (loading || !state || !budgetSummary) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
        <div className="h-64 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
      </div>
    );
  }

  const handleSaveEdit = async (e: React.FormEvent, id: number) => {
    e.preventDefault();
    const resolvedCat = editCat.trim();
    const val = Number.parseFloat(editLimit);
    if (!resolvedCat || Number.isNaN(val) || val < 0) return;
    await patchFinance({
      budgetItem: {
        id,
        category: resolvedCat,
        monthlyLimit: val,
        spendCategory: categoryToRewardBucket(resolvedCat) ?? "other",
        isEssential: editEssential,
        rollover: editRollover,
        dueDay: editDueDay ? Number.parseInt(editDueDay, 10) : null,
      },
    });
    setEditingId(null);
  };

  const handleToggleRollover = async (id: number, current: boolean) => {
    await patchFinance({ budgetItem: { id, rollover: !current } });
  };

  const handleDueDayChange = async (id: number, raw: string) => {
    const dueDay = raw === "" ? null : Number.parseInt(raw, 10);
    await patchFinance({ budgetItem: { id, dueDay } });
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedCat = newCat.trim();
    const val = Number.parseFloat(newLimit);
    if (!resolvedCat || Number.isNaN(val) || val < 0) return;
    await patchFinance({
      budgetItem: {
        category: resolvedCat,
        monthlyLimit: val,
        isEssential: newEssential,
        spendCategory: categoryToRewardBucket(resolvedCat) ?? "other",
        rollover: newRollover,
        dueDay: newDueDay ? Number.parseInt(newDueDay, 10) : null,
      },
    });
    setNewCat("");
    setNewLimit("");
    setNewEssential(true);
    setNewRollover(false);
    setNewDueDay("");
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
            className="mt-4 grid grid-cols-1 gap-2.5 border-t border-[#eeebe4] pt-4 sm:grid-cols-4"
          >
            <input
              type="text"
              placeholder="Category name (used app-wide)"
              value={newCat}
              onChange={(e) => {
                const val = e.target.value;
                setNewCat(val);
                setNewEssential(getDefaultEssentialForCategory(val));
              }}
              className="rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-3 py-1.5 text-xs text-[#171614] sm:col-span-2"
              required
            />
            <input
              type="number"
              placeholder="Monthly limit ($)"
              value={newLimit}
              onChange={(e) => setNewLimit(e.target.value)}
              className="h-fit rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-3 py-1.5 font-mono text-xs tabular-nums"
              required
            />
            <button
              type="submit"
              disabled={saving}
              className="h-fit rounded-lg bg-[#14533c] px-3 py-1.5 text-xs font-medium text-white"
            >
              Save Category
            </button>
            <div className="flex flex-wrap items-center gap-4 text-xs text-[#5b5853] sm:col-span-4">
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
              <label className="flex items-center gap-1.5">
                <span>Due day (optional):</span>
                <select
                  value={newDueDay}
                  onChange={(e) => setNewDueDay(e.target.value)}
                  className="rounded-md border border-[#e4e1da] bg-white px-2 py-1 font-mono text-xs"
                >
                  <option value="">No fixed day</option>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      Day {d}
                    </option>
                  ))}
                </select>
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
                {editingId === item.id ? (
                  <form
                    onSubmit={(e) => handleSaveEdit(e, item.id)}
                    className="grid grid-cols-1 gap-2.5 rounded-lg border border-[#e4e1da] bg-[#faf9f6] p-3.5 sm:grid-cols-5"
                  >
                    <label className="text-xs font-medium text-[#5b5853] sm:col-span-2">
                      Category Name
                      <input
                        type="text"
                        required
                        value={editCat}
                        onChange={(e) => setEditCat(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#e4e1da] bg-white px-2.5 py-1.5 text-xs text-[#171614]"
                        autoFocus
                      />
                    </label>
                    <label className="text-xs font-medium text-[#5b5853]">
                      Monthly Limit ($)
                      <input
                        type="number"
                        required
                        min={0}
                        step="any"
                        value={editLimit}
                        onChange={(e) => setEditLimit(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#e4e1da] bg-white px-2.5 py-1.5 font-mono text-xs text-[#171614] tabular-nums"
                      />
                    </label>
                    <label className="text-xs font-medium text-[#5b5853]">
                      Due Day
                      <select
                        value={editDueDay}
                        onChange={(e) => setEditDueDay(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#e4e1da] bg-white px-2 py-1.5 font-mono text-xs text-[#171614]"
                      >
                        <option value="">No fixed day</option>
                        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                          <option key={d} value={d}>
                            Day {d}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="flex items-end justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-[#e4e1da] bg-white px-3 py-1.5 text-xs font-medium text-[#5b5853] hover:bg-[#f2efe8]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={saving}
                        className="rounded-lg bg-[#14533c] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#114431] disabled:opacity-50"
                      >
                        Save
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-[#5b5853] sm:col-span-5">
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={editEssential}
                          onChange={(e) => setEditEssential(e.target.checked)}
                        />
                        Essential cost (counted in runway)
                      </label>
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={editRollover}
                          onChange={(e) => setEditRollover(e.target.checked)}
                        />
                        Roll over unspent balance from prior month
                      </label>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/transactions?category=${encodeURIComponent(item.category)}`}
                            className="text-sm font-semibold text-[#171614] hover:underline"
                          >
                            {item.category}
                          </Link>
                          {isPaymentCategory(item.category) && (
                            <span className="rounded border border-[#14533c]/30 bg-[#eef5f1] px-1.5 py-0.5 text-[10px] font-medium text-[#14533c]">
                              Payment target
                            </span>
                          )}
                          {item.isEssential && (
                            <span className="rounded border border-[#e4e1da] px-1.5 py-0.5 text-[10px] text-[#6d6a64]">
                              Essential
                            </span>
                          )}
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

                      <div className="flex flex-wrap items-center gap-2.5">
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

                        <select
                          value={item.dueDay ?? ""}
                          onChange={(e) => handleDueDayChange(item.id, e.target.value)}
                          disabled={saving}
                          title="Monthly due date used by the Debt Calendar to avoid cash crunches"
                          className={`rounded-md border px-2 py-1 font-mono text-[11px] font-medium ${
                            item.dueDay
                              ? "border-[#14533c]/35 bg-[#eef5f1] text-[#14533c]"
                              : "border-[#e4e1da] bg-white text-[#6d6a64]"
                          }`}
                        >
                          <option value="">Due date: None</option>
                          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                            <option key={d} value={d}>
                              Due Day {d}
                            </option>
                          ))}
                        </select>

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
                            setEditCat(item.category);
                            setEditLimit(String(item.baseLimit));
                            setEditEssential(item.isEssential);
                            setEditRollover(item.rolloverEnabled);
                            setEditDueDay(item.dueDay ? String(item.dueDay) : "");
                          }}
                          className="rounded p-1 text-[#8f8c85] hover:bg-[#f2efe8] hover:text-[#4a4843]"
                          title="Edit budget category"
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
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
