"use client";

import React, { useMemo, useState } from"react";
import Link from"next/link";
import { useRouter } from"next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Plus,
  X,
} from "lucide-react";
import { useFinance } from"@/components/FinanceProvider";
import {
  computeMonthlyCashFlowSeries,
  computeNeedsAttention,
  computeThisMonthSummary,
  computeUpcomingBills,
} from"@/lib/dashboard-engine";
import { computeSpendingBreakdown } from"@/lib/spending-engine";
import { computeFinancialSummary } from"@/lib/finance-engine";
import { computeTrendCallouts, computeWeeklySummary, formatMerchantLink } from"@/lib/insights-engine";
import { computeEndOfMonthForecast, computeThirtyDayBillsTimeline } from"@/lib/forecast-engine";
import { fmtCurrency, fmtCurrencyExact } from"@/lib/format";
import { getCategoryDefaultType, isPaymentCategory } from"@/lib/categories";
import { CashFlowProjectionChart, CategoryPieChart } from "@/components/Charts";

export default function DashboardPage() {
  const router = useRouter();
  const {
    state,
    loading,
    saving,
    dateBounds,
    todayIso,
    refDate,
    addTransaction,
    dismissAlert,
  } = useFinance();

  const [showQuickTx, setShowQuickTx] = useState(false);
  const [txMerchant, setTxMerchant] = useState("");
  const [txAmount, setTxAmount] = useState("");
  const [txCategory, setTxCategory] = useState("");
  const [txType, setTxType] = useState<"expense" | "income" | "payment" | "transfer">("expense");
  const [txAccount, setTxAccount] = useState("Primary Checking");

  const budgetCategories = useMemo(
    () => (state ? Array.from(new Set(state.budgets.map((b) => b.category))) : []),
    [state]
  );

  const monthSummary = useMemo(
    () => (state ? computeThisMonthSummary(state, dateBounds, refDate) : null),
    [state, dateBounds, refDate]
  );
  const finSummary = useMemo(
    () => (state ? computeFinancialSummary(state) : null),
    [state]
  );
  const cashFlowSeries = useMemo(
    () => (state ? computeMonthlyCashFlowSeries(state, refDate) : []),
    [state, refDate]
  );
  const attentionItems = useMemo(
    () => (state ? computeNeedsAttention(state, dateBounds, refDate) : []),
    [state, dateBounds, refDate]
  );
  const spendingBreakdown = useMemo(
    () =>
      state
        ? computeSpendingBreakdown(state.transactions, dateBounds, budgetCategories)
        : { totalSpent: 0, items: [] },
    [state, dateBounds, budgetCategories]
  );
  const upcomingBills = useMemo(
    () => (state ? computeUpcomingBills(state, 14, refDate) : []),
    [state, refDate]
  );
  const weeklySummary = useMemo(
    () => (state ? computeWeeklySummary(state.transactions, refDate) : null),
    [state, refDate]
  );
  const trendCallouts = useMemo(
    () => (state ? computeTrendCallouts(state.transactions, refDate) : []),
    [state, refDate]
  );
  const eomForecast = useMemo(
    () => (state ? computeEndOfMonthForecast(state, refDate) : null),
    [state, refDate]
  );
  const next30Bills = useMemo(
    () => (state ? computeThirtyDayBillsTimeline(state, refDate) : []),
    [state, refDate]
  );

  if (loading || !state || !monthSummary || !finSummary || !weeklySummary || !eomForecast) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
        <div className="h-64 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
      </div>
    );
  }

  const handleQuickTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number.parseFloat(txAmount);
    const activeCategory =
      txType === "transfer"
        ? "Transfer"
        : txType === "income"
        ? "Income"
        : txCategory && budgetCategories.includes(txCategory)
        ? txCategory
        : (budgetCategories[0] ?? "");
    if (!txMerchant.trim() || Number.isNaN(amt) || amt <= 0) return;
    await addTransaction({
      merchant: txMerchant.trim(),
      amount: amt,
      category: activeCategory,
      type: txType,
      accountName: txAccount,
      date: todayIso,
      notes:"",
    });
    setTxMerchant("");
    setTxAmount("");
    setShowQuickTx(false);
  };

  return (
    <div className="space-y-6">
      {/*"This month" Header: Safe-to-Spend (Key Number) + Money In / Out / Net */}
      <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6d6a64]">
              Safe to Spend — {dateBounds.label}
            </p>
            <h1
              className={`mt-1 font-mono text-3xl font-bold tracking-tight tabular-nums ${
                monthSummary.safeToSpend >= 0
                  ? "text-emerald-700"
                  : "text-red-700"
              }`}
            >
              {fmtCurrencyExact(monthSummary.safeToSpend)}
            </h1>
            <p className="mt-1 text-xs text-[#6d6a64] tabular-nums">
              Verified deposits ({fmtCurrency(monthSummary.verifiedIncome)}) minus spent (
              {fmtCurrency(monthSummary.moneyOut)}), remaining debt mins (
              {fmtCurrency(monthSummary.remainingDebtMinimums)}), and unspent budgets (
              {fmtCurrency(monthSummary.remainingBudgets)})
            </p>
            <div className="mt-2">
              <Link
                href="/transactions?type=income"
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  monthSummary.directDepositCount > 0
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                    : monthSummary.moneyIn > 0
                    ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                    : "border-[#e4e1da] bg-[#faf9f6] text-[#5b5853] hover:bg-[#f2efe8]"
                }`}
              >
                {monthSummary.directDepositCount > 0 ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                    <span>
                      Verified {monthSummary.directDepositCount} direct deposit
                      {monthSummary.directDepositCount === 1 ? "" : "s"} (
                      {fmtCurrencyExact(monthSummary.directDepositTotal)}) vs{" "}
                      {fmtCurrency(monthSummary.estimatedPaycheckNetMonthly)} tax est.
                    </span>
                  </>
                ) : monthSummary.moneyIn > 0 ? (
                  <>
                    <AlertCircle className="h-3.5 w-3.5 text-amber-700" />
                    <span>
                      {fmtCurrencyExact(monthSummary.moneyIn)} deposited — no payroll direct deposit verified yet
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-3.5 w-3.5 text-[#6d6a64]" />
                    <span>
                      No direct deposits verified in {dateBounds.label} (income is not assumed)
                    </span>
                  </>
                )}
              </Link>
            </div>
          </div>

          <button
            onClick={() => setShowQuickTx((v) => !v)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#14533c] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#114431]"
          >
            <Plus className="h-3.5 w-3.5" />
            Log Expense / Cash
          </button>
        </div>

        {/* Clickable Money In / Money Out / Net / Total Debt */}
        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#eeebe4] pt-4 sm:grid-cols-4">
          <Link
            href="/transactions?type=income"
            className="rounded-lg p-2.5 transition-colors hover:bg-[#f7f6f2]"
          >
            <p className="text-xs text-[#6d6a64]">Money In</p>
            <p className="mt-1 font-mono text-lg font-semibold text-emerald-700 tabular-nums">
              +{fmtCurrencyExact(monthSummary.moneyIn)}
            </p>
          </Link>

          <Link
            href="/transactions?type=expense"
            className="rounded-lg p-2.5 transition-colors hover:bg-[#f7f6f2]"
          >
            <p className="text-xs text-[#6d6a64]">Money Out</p>
            <p className="mt-1 font-mono text-lg font-semibold text-[#171614] tabular-nums">
              -{fmtCurrencyExact(monthSummary.moneyOut)}
            </p>
            {(monthSummary.cardPaymentsPaid > 0 || monthSummary.nonCardDebtPaymentsPaid > 0) && (
              <p className="mt-0.5 text-[11px] text-[#8f8c85] tabular-nums">
                {monthSummary.nonCardDebtPaymentsPaid > 0
                  ? `${fmtCurrency(monthSummary.expenseOut)} exp + ${fmtCurrency(
                      monthSummary.nonCardDebtPaymentsPaid
                    )} loan pmt`
                  : `Excl. ${fmtCurrency(monthSummary.cardPaymentsPaid)} card payoffs`}
              </p>
            )}
          </Link>

          <Link
            href="/transactions"
            className="rounded-lg p-2.5 transition-colors hover:bg-[#f7f6f2]"
          >
            <p className="text-xs text-[#6d6a64]">Net Cash Flow</p>
            <p
              className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                monthSummary.net >= 0
                  ? "text-emerald-700"
                  : "text-red-700"
              }`}
            >
              {monthSummary.net >= 0 ? "+" : ""}
              {fmtCurrencyExact(monthSummary.net)}
            </p>
            {monthSummary.transfersMoved > 0 && (
              <p className="mt-0.5 text-[11px] text-[#8f8c85] tabular-nums">
                Excl. {fmtCurrency(monthSummary.transfersMoved)} internal transfers
              </p>
            )}
          </Link>

          <Link
            href="/debts"
            className="rounded-lg p-2.5 transition-colors hover:bg-[#f7f6f2]"
          >
            <p className="text-xs text-[#6d6a64]">Total Debt</p>
            <p className="mt-1 font-mono text-lg font-semibold text-[#171614] tabular-nums">
              {fmtCurrency(finSummary.totalDebt)}
            </p>
          </Link>
        </div>

        {showQuickTx && (
          <form
            onSubmit={handleQuickTx}
            className="mt-4 grid grid-cols-1 gap-2.5 border-t border-[#eeebe4] pt-4 sm:grid-cols-6"
          >
            <input
              type="text"
              placeholder="Merchant (e.g. Rouses Market)"
              value={txMerchant}
              onChange={(e) => setTxMerchant(e.target.value)}
              className="rounded-lg border border-[#dedad1] bg-[#faf9f6] px-3 py-1.5 text-xs sm:col-span-2"
              required
            />
            <input
              type="number"
              step="0.01"
              placeholder="Amount ($)"
              value={txAmount}
              onChange={(e) => setTxAmount(e.target.value)}
              className="rounded-lg border border-[#dedad1] bg-[#faf9f6] px-3 py-1.5 font-mono text-xs tabular-nums"
              required
            />
            <select
              value={txAccount}
              onChange={(e) => setTxAccount(e.target.value)}
              className="rounded-lg border border-[#dedad1] bg-white px-2.5 py-1.5 text-xs"
            >
              {state.bankAccounts.map((a) => (
                <option key={a.id} value={a.name}>
                  {a.name}
                </option>
              ))}
              <option value="Cash">Cash</option>
            </select>
            <select
              value={txType}
              onChange={(e) => {
                const nextType = e.target.value as "expense" | "income" | "payment" | "transfer";
                setTxType(nextType);
                if (nextType === "transfer") {
                  setTxCategory("Transfer");
                } else if (nextType === "income") {
                  setTxCategory("Income");
                } else if (nextType === "payment") {
                  const paymentMatch = budgetCategories.find((c) => isPaymentCategory(c));
                  if (paymentMatch) setTxCategory(paymentMatch);
                } else if (nextType === "expense" && isPaymentCategory(txCategory)) {
                  const firstExpenseCat = budgetCategories.find((c) => !isPaymentCategory(c));
                  if (firstExpenseCat) setTxCategory(firstExpenseCat);
                }
              }}
              className="rounded-lg border border-[#dedad1] bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="expense">Expense</option>
              <option value="payment">Payment</option>
              <option value="income">Income</option>
              <option value="transfer">Transfer</option>
            </select>
            <div className="flex gap-1.5">
              <select
                value={
                  txCategory && budgetCategories.includes(txCategory)
                    ? txCategory
                    : (budgetCategories[0] ?? "")
                }
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setTxCategory(nextCat);
                  setTxType(getCategoryDefaultType(nextCat));
                }}
                className="w-full rounded-lg border border-[#dedad1] bg-white px-2 py-1.5 text-xs"
              >
                {budgetCategories.length === 0 ? (
                  <option value="">No budget categories yet</option>
                ) : (
                  budgetCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))
                )}
              </select>
              <button
                type="submit"
                disabled={saving}
                className="shrink-0 rounded-lg bg-[#14533c] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#114431]"
              >
                Save
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Primary Chart: Cash-Flow with Upcoming Bills Projected Forward */}
      <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#171614]">
              Monthly Cash Flow &amp; Projected Bills
            </h2>
            <p className="text-xs text-[#6d6a64]">
              Cumulative net cash flow through today, projected through month-end with upcoming scheduled minimums.
            </p>
          </div>
          {upcomingBills.length > 0 && (
            <span className="text-xs text-[#6d6a64] tabular-nums">
              Projected month-end cash:{""}
              <Link href="/assets" className="font-mono font-semibold text-[#14533c] underline">
                {fmtCurrency(eomForecast.projectedEndOfMonthBalance)}
              </Link>{""}
              • {next30Bills.length} bills in next 30d ({fmtCurrency(next30Bills.length > 0 ? next30Bills[next30Bills.length - 1].cumulativeOutflow : 0)})
            </span>
          )}
        </div>

        <CashFlowProjectionChart
          data={cashFlowSeries}
          onSelectDate={(date) => router.push(`/transactions?date=${date}`)}
        />
      </div>

      {/* Details Row: Needs Attention + Clickable Spending Breakdown */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Needs Attention Panel */}
        <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#171614]">
              Needs Attention
            </h2>
            <span className="font-mono text-xs text-[#8f8c85] tabular-nums">
              {attentionItems.length} item{attentionItems.length === 1 ? "" : "s"}
            </span>
          </div>

          {attentionItems.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-[#e4e1da] bg-[#faf9f6] p-4 text-xs text-[#5b5853]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              <span>No uncategorized transactions, unusual charges, or urgent bills in the next 7 days.</span>
            </div>
          ) : (
            <div className="divide-y divide-[#eeebe4]">
              {attentionItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 py-2.5"
                >
                  <Link
                    href={item.href}
                    className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded transition-colors hover:bg-[#f7f6f2]"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <AlertCircle
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          item.severity === "danger"
                            ? "text-red-700"
                            : "text-amber-700"
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#171614]">
                          {item.title}
                        </p>
                        <p className="truncate text-[11px] text-[#6d6a64]">
                          {item.detail}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#8f8c85]" />
                  </Link>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => dismissAlert(item.id)}
                    className="shrink-0 rounded p-1 text-[#8f8c85] hover:bg-[#f2efe8] hover:text-red-600"
                    title="Dismiss alert"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Clickable Spending by Category */}
        <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#171614]">
                Spending by Category ({dateBounds.label})
              </h2>
              <p className="text-xs text-[#6d6a64]">
                Click any slice or category to inspect its transactions.
              </p>
            </div>
            <Link
              href="/transactions"
              className="text-xs font-medium text-[#14533c] underline"
            >
              All transactions
            </Link>
          </div>

          {spendingBreakdown.items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#dedad1] p-6 text-center text-xs text-[#6d6a64]">
              No expenses recorded in {dateBounds.label}.{""}
              <Link href="/connect" className="font-medium text-[#14533c] underline">
                Connect an account
              </Link>{""}
              or log an expense above.
            </div>
          ) : (
            <CategoryPieChart
              items={spendingBreakdown.items}
              maxItems={6}
              onSelectCategory={(cat) =>
                router.push(`/transactions?category=${encodeURIComponent(cat)}`)
              }
            />
          )}
        </div>
      </div>

      {/* Weekly Summary & Trend Callouts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#171614]">
              Weekly Summary ({weeklySummary.startDate} – {weeklySummary.endDate})
            </h2>
            <Link
              href="/transactions"
              className="text-xs font-medium text-[#14533c] underline"
            >
              View ledger
            </Link>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-3 text-xs">
            <Link
              href="/transactions?type=expense"
              className="rounded-lg border border-[#eeebe4] bg-[#faf9f6] p-3 hover:bg-[#f2efe8]"
            >
              <p className="text-[#6d6a64]">Spent (7d)</p>
              <p className="mt-1 font-mono text-base font-bold text-[#171614] tabular-nums">
                {fmtCurrencyExact(weeklySummary.totalSpent)}
              </p>
              {weeklySummary.deltaPct !== null && (
                <p
                  className={`mt-0.5 font-mono text-[11px] tabular-nums ${
                    weeklySummary.deltaPct > 0
                      ? "text-red-700"
                      : "text-emerald-700"
                  }`}
                >
                  {weeklySummary.deltaPct > 0 ? "+" : ""}
                  {weeklySummary.deltaPct.toFixed(0)}% vs prior 7d
                </p>
              )}
            </Link>

            <Link
              href={
                weeklySummary.topCategory
                  ? `/transactions?category=${encodeURIComponent(weeklySummary.topCategory)}`
                  : "/transactions"
              }
              className="rounded-lg border border-[#eeebe4] bg-[#faf9f6] p-3 hover:bg-[#f2efe8]"
            >
              <p className="text-[#6d6a64]">Top Category</p>
              <p className="mt-1 truncate font-semibold text-[#171614]">
                {weeklySummary.topCategory ?? "—"}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#6d6a64] tabular-nums">
                {weeklySummary.topCategory ? fmtCurrencyExact(weeklySummary.topCategoryAmount) : "—"}
              </p>
            </Link>

            <Link
              href={
                weeklySummary.topMerchant
                  ? formatMerchantLink(weeklySummary.topMerchant)
                  : "/transactions"
              }
              className="rounded-lg border border-[#eeebe4] bg-[#faf9f6] p-3 hover:bg-[#f2efe8]"
            >
              <p className="text-[#6d6a64]">Top Merchant</p>
              <p className="mt-1 truncate font-semibold text-[#171614]">
                {weeklySummary.topMerchant ?? "—"}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#6d6a64] tabular-nums">
                {weeklySummary.topMerchant ? fmtCurrencyExact(weeklySummary.topMerchantAmount) : "—"}
              </p>
            </Link>
          </div>
        </div>

        <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-6">
          <h2 className="text-sm font-semibold text-[#171614]">
            Category Trends (vs. 3-Month Average)
          </h2>
          {trendCallouts.length === 0 ? (
            <p className="mt-3 text-xs text-[#6d6a64]">
              No category swings of 15% or more compared to your 3-month average.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[#eeebe4]">
              {trendCallouts.slice(0, 4).map((t) => (
                <Link
                  key={t.category}
                  href={`/transactions?category=${encodeURIComponent(t.category)}`}
                  className="flex items-center justify-between py-2 text-xs hover:bg-[#f7f6f2]"
                >
                  <span className="text-[#2f2d29]">{t.text}</span>
                  <span
                    className={`ml-2 shrink-0 font-mono font-semibold tabular-nums ${
                      t.direction === "up"
                        ? "text-red-700"
                        : "text-emerald-700"
                    }`}
                  >
                    {t.direction === "up" ? "+" : ""}
                    {Math.round(t.pctChange)}%
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
