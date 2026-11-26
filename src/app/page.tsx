"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CreditCard as CardIcon,
  DollarSign,
  Plus,
  ShieldCheck,
  TrendingDown,
  Wallet,
  Pencil,
  Trash2,
} from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";
import {
  computeFinancialSummary,
  simulateDebtPayoff,
} from "@/lib/finance-engine";
import { fmtCurrency, fmtCurrencyExact } from "@/lib/format";
import { DebtPaydownChart, DonutBreakdownChart, NetWorthHistoryChart } from "@/components/Charts";
import { PayFrequency, SpendCategory } from "@/lib/types";

export default function DashboardPage() {
  const { state, patchFinance, addTransaction, saving } = useFinance();
  const [cadence, setCadence] = useState<PayFrequency>("monthly");
  const [showQuickTx, setShowQuickTx] = useState(false);
  const [txMerchant, setTxMerchant] = useState("");
  const [txAmount, setTxAmount] = useState("");
  const [txCategory, setTxCategory] = useState("Groceries & Household");
  const [txType, setTxType] = useState<"expense" | "income" | "payment">("expense");

  const [editingBudgetId, setEditingBudgetId] = useState<number | null>(null);
  const [editBudgetLimit, setEditBudgetLimit] = useState("");
  const [showAddBudget, setShowAddBudget] = useState(false);
  const [newBudgetCat, setNewBudgetCat] = useState("");
  const [newBudgetAmt, setNewBudgetAmt] = useState("");
  const [newBudgetEssential, setNewBudgetEssential] = useState(true);
  const [newBudgetSpendCat, setNewBudgetSpendCat] = useState<SpendCategory>("other");

  const summary = useMemo(() => (state ? computeFinancialSummary(state) : null), [state]);
  const sim = useMemo(() => {
    if (!state) return null;
    return simulateDebtPayoff(
      state.creditCards,
      state.autoLoan,
      state.personalDebts,
      "avalanche",
      state.taxSettings.monthlyExtraDebtBudget,
      true
    );
  }, [state]);

  if (!state || !summary || !sim) return null;

  const displayedPay =
    cadence === "monthly"
      ? state.paycheck.netMonthly
      : cadence === "biweekly"
      ? state.paycheck.netBiweekly
      : state.paycheck.netWeekly;

  const displayedGross =
    cadence === "monthly"
      ? state.paycheck.grossMonthly
      : cadence === "biweekly"
      ? state.paycheck.grossBiweekly
      : state.paycheck.grossWeekly;

  const handleQuickTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number.parseFloat(txAmount);
    if (!txMerchant.trim() || Number.isNaN(amt) || amt <= 0) return;
    await addTransaction({
      merchant: txMerchant.trim(),
      amount: amt,
      category: txCategory,
      type: txType,
      accountName: "Primary Checking",
      date: new Date().toISOString().slice(0, 10),
      notes: "Quick entry",
    });
    setTxMerchant("");
    setTxAmount("");
    setShowQuickTx(false);
  };

  const handleSaveBudgetLimit = async (id: number) => {
    const val = Number.parseFloat(editBudgetLimit);
    if (Number.isNaN(val) || val < 0) return;
    await patchFinance({ budgetItem: { id, monthlyLimit: val } });
    setEditingBudgetId(null);
  };

  const handleAddBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number.parseFloat(newBudgetAmt);
    if (!newBudgetCat.trim() || Number.isNaN(val) || val < 0) return;
    await patchFinance({
      budgetItem: {
        category: newBudgetCat.trim(),
        monthlyLimit: val,
        isEssential: newBudgetEssential,
        spendCategory: newBudgetSpendCat,
      },
    });
    setNewBudgetCat("");
    setNewBudgetAmt("");
    setShowAddBudget(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Financial Overview</h1>
          <p className="mt-1 text-sm text-slate-500">
            Louisiana Single ($100k gross) • Net Worth{" "}
            <span
              className={`font-semibold tabular-nums ${
                summary.netWorth >= 0 ? "text-emerald-600" : "text-slate-700"
              }`}
            >
              {fmtCurrency(summary.netWorth)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-medium">
            {(["monthly", "biweekly", "weekly"] as PayFrequency[]).map((mode) => (
              <button
                key={mode}
                onClick={() => setCadence(mode)}
                className={`rounded-lg px-2.5 py-1.5 capitalize transition-colors ${
                  cadence === mode
                    ? "bg-slate-900 text-white"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <button
            onClick={() => setShowQuickTx((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Log Transaction
          </button>
        </div>
      </div>

      {/* Quick Transaction Drawer */}
      {showQuickTx && (
        <form
          onSubmit={handleQuickTx}
          className="grid grid-cols-1 gap-3 rounded-2xl border border-blue-200 bg-blue-50/50 p-4 sm:grid-cols-5"
        >
          <input
            type="text"
            placeholder="Merchant (e.g. Rouses Market)"
            value={txMerchant}
            onChange={(e) => setTxMerchant(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none sm:col-span-2"
            required
          />
          <input
            type="number"
            step="0.01"
            placeholder="Amount ($)"
            value={txAmount}
            onChange={(e) => setTxAmount(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums focus:border-blue-500 focus:outline-none"
            required
          />
          <select
            value={txType}
            onChange={(e) => setTxType(e.target.value as "expense" | "income" | "payment")}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          >
            <option value="expense">Expense</option>
            <option value="payment">Debt Payment</option>
            <option value="income">Income</option>
          </select>
          <div className="flex gap-2">
            <select
              value={txCategory}
              onChange={(e) => setTxCategory(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm focus:border-blue-500 focus:outline-none"
            >
              {state.budgets.map((b) => (
                <option key={b.id} value={b.category}>
                  {b.category}
                </option>
              ))}
              <option value="Income">Income</option>
              <option value="Debt Payment">Debt Payment</option>
            </select>
            <button
              type="submit"
              disabled={saving}
              className="shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Net Take-Home ({cadence})</span>
            <DollarSign className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {fmtCurrencyExact(displayedPay)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            From {fmtCurrency(displayedGross)} gross • {state.paycheck.effectiveTaxRatePct}% eff. tax
          </p>
          <Link
            href="/income"
            className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
          >
            Edit 401(k) / tax deductions <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Liquid Cash Runway</span>
            <ShieldCheck className="h-4 w-4 text-blue-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {summary.runwayMonths.toFixed(1)} <span className="text-base font-medium text-slate-500">months</span>
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {fmtCurrency(summary.liquidCash)} liquid vs {fmtCurrency(summary.essentialMonthlyBurn)}/mo burn
          </p>
          <Link
            href="/assets"
            className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
          >
            Manage bank accounts <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Debt</span>
            <TrendingDown className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {fmtCurrency(summary.totalDebt)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {fmtCurrency(summary.totalCardsDebt)} cards • {fmtCurrency(summary.autoLoanDebt)} auto •{" "}
            {fmtCurrency(summary.personalDebtTotal)} people
          </p>
          <Link
            href="/debts"
            className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
          >
            Debt paydown & personal ledger <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Monthly Surplus Cash Flow</span>
            <Wallet className="h-4 w-4 text-indigo-600" />
          </div>
          <p
            className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${
              summary.monthlyFreeCashFlow >= 0 ? "text-emerald-600" : "text-rose-600"
            }`}
          >
            {fmtCurrency(summary.monthlyFreeCashFlow)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            After {fmtCurrency(summary.monthlySpendingBudget)} spend +{" "}
            {fmtCurrency(summary.totalMonthlyMinDebtPayments)} mins
          </p>
          <Link
            href="/cards"
            className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
          >
            Allocate to credit cards <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Main Analytics Row */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs xl:col-span-7">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Total Debt Paydown Trajectory
              </h2>
              <p className="text-xs text-slate-500">
                Avalanche strategy with {fmtCurrency(state.taxSettings.monthlyExtraDebtBudget)}/mo extra debt payment
              </p>
            </div>
            <div className="flex items-center gap-3 text-right">
              <div className="rounded-xl bg-emerald-50 px-3 py-1.5">
                <p className="text-[11px] font-medium text-emerald-700">Debt-Free Target</p>
                <p className="text-sm font-bold text-emerald-900 tabular-nums">
                  {sim.debtFreeDateLabel} ({sim.monthsToDebtFree} mo)
                </p>
              </div>
              <div className="rounded-xl bg-blue-50 px-3 py-1.5">
                <p className="text-[11px] font-medium text-blue-700">Interest Saved</p>
                <p className="text-sm font-bold text-blue-900 tabular-nums">
                  {fmtCurrency(sim.interestSaved)}
                </p>
              </div>
            </div>
          </div>

          <DebtPaydownChart data={sim.trajectory} />
        </div>

        <div className="flex flex-col justify-between gap-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs xl:col-span-5">
          <div>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Debt Composition</h2>
                <p className="text-xs text-slate-500">
                  Card utilization: {summary.overallUtilizationPct}% • Avg card APR: {summary.avgCardAprPct}%
                </p>
              </div>
              <Link
                href="/debts"
                className="text-xs font-medium text-blue-600 hover:underline"
              >
                Full breakdown
              </Link>
            </div>
            <DonutBreakdownChart
              centerLabel="Total Debt"
              centerValue={fmtCurrency(summary.totalDebt)}
              slices={[
                { label: "Credit Cards (4)", value: summary.totalCardsDebt, color: "#e11d48" },
                { label: "Auto Loan", value: summary.autoLoanDebt, color: "#2563eb" },
                { label: "Personal (Nemica/Anup/Biswo)", value: summary.personalDebtTotal, color: "#f59e0b" },
              ]}
            />
          </div>

          <div className="border-t border-slate-100 pt-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Assets vs Debt Trend
            </h3>
            <NetWorthHistoryChart snapshots={state.snapshots} />
          </div>
        </div>
      </div>

      {/* Spending Budget & Insights Row */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Monthly Spending Plan */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs xl:col-span-6">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Monthly Spending Plan</h2>
              <p className="text-xs text-slate-500 tabular-nums">
                Total {fmtCurrency(summary.monthlySpendingBudget)}/mo • Essential{" "}
                {fmtCurrency(summary.essentialMonthlySpending)}/mo (powers runway)
              </p>
            </div>
            <button
              onClick={() => setShowAddBudget((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" /> Add Category
            </button>
          </div>

          {showAddBudget && (
            <form
              onSubmit={handleAddBudget}
              className="mb-4 grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4"
            >
              <input
                type="text"
                placeholder="Category name"
                value={newBudgetCat}
                onChange={(e) => setNewBudgetCat(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-2"
                required
              />
              <input
                type="number"
                placeholder="$/mo"
                value={newBudgetAmt}
                onChange={(e) => setNewBudgetAmt(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                required
              />
              <div className="flex items-center gap-2">
                <select
                  value={newBudgetSpendCat}
                  onChange={(e) => setNewBudgetSpendCat(e.target.value as SpendCategory)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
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
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
                >
                  Add
                </button>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-slate-600 sm:col-span-4">
                <input
                  type="checkbox"
                  checked={newBudgetEssential}
                  onChange={(e) => setNewBudgetEssential(e.target.checked)}
                />
                Essential living cost (included in Emergency Runway calculation)
              </label>
            </form>
          )}

          <div className="divide-y divide-slate-100">
            {state.budgets.map((b) => {
              const pctOfIncome =
                state.paycheck.netMonthly > 0
                  ? (b.monthlyLimit / state.paycheck.netMonthly) * 100
                  : 0;
              return (
                <div key={b.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div className="min-w-0 flex-1 pr-3">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium text-slate-800">{b.category}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                          b.isEssential
                            ? "bg-slate-100 text-slate-600"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {b.isEssential ? "Essential" : "Flex"}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full ${
                          b.isEssential ? "bg-slate-700" : "bg-blue-500"
                        }`}
                        style={{ width: `${Math.min(100, pctOfIncome * 2)}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {editingBudgetId === b.id ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          value={editBudgetLimit}
                          onChange={(e) => setEditBudgetLimit(e.target.value)}
                          className="w-20 rounded-lg border border-blue-400 px-2 py-1 text-right text-xs tabular-nums"
                          autoFocus
                        />
                        <button
                          onClick={() => handleSaveBudgetLimit(b.id)}
                          className="rounded-lg bg-blue-600 px-2 py-1 text-xs font-medium text-white"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {fmtCurrency(b.monthlyLimit)}
                        </span>
                        <button
                          onClick={() => {
                            setEditingBudgetId(b.id);
                            setEditBudgetLimit(String(b.monthlyLimit));
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title="Edit amount"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => patchFinance({ deleteBudgetId: b.id })}
                          className="rounded p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                          title="Remove category"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Recent Activity */}
        <div className="xl:col-span-6">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Recent Activity</h2>
              <Link href="/assets" className="text-xs font-medium text-blue-600 hover:underline">
                View all & import CSV
              </Link>
            </div>
            <div className="divide-y divide-slate-100">
              {state.transactions.slice(0, 5).map((tx) => (
                <div key={tx.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                      <CardIcon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{tx.merchant}</p>
                      <p className="text-xs text-slate-400">
                        {tx.date} • {tx.accountName} • {tx.category}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`ml-3 shrink-0 font-semibold tabular-nums ${
                      tx.type === "income"
                        ? "text-emerald-600"
                        : tx.type === "payment"
                        ? "text-blue-600"
                        : "text-slate-900"
                    }`}
                  >
                    {tx.type === "income" ? "+" : "-"}
                    {fmtCurrencyExact(tx.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
