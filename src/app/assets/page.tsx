"use client";

import React, { useMemo, useState } from"react";
import {
  Landmark,
  Plus,
  Pencil,
  Trash2,
  ShieldCheck,
} from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";
import { computeFinancialSummary } from "@/lib/finance-engine";
import {
  computeEndOfMonthForecast,
  computeNetWorthSeries,
  computeThirtyDayBillsTimeline,
} from "@/lib/forecast-engine";
import { fmtCurrency, fmtCurrencyExact } from "@/lib/format";
import { DonutBreakdownChart, NetWorthHistoryChart } from "@/components/Charts";
import { AccountType, BankAccount } from "@/lib/types";

export default function AssetsPage() {
  const { state, saveBankAccount, deleteBankAccount, saving } = useFinance();
  const [editingAcc, setEditingAcc] = useState<Partial<BankAccount> | null>(null);

  const summary = useMemo(() => (state ? computeFinancialSummary(state) : null), [state]);
  const forecast = useMemo(() => (state ? computeEndOfMonthForecast(state) : null), [state]);
  const timeline = useMemo(
    () => (state ? computeThirtyDayBillsTimeline(state) : []),
    [state]
  );
  const netWorthSeries = useMemo(
    () => (state ? computeNetWorthSeries(state) : []),
    [state]
  );

  if (!state || !summary) return null;

  const checkingTotal = state.bankAccounts
    .filter((a) => a.accountType === "checking" || a.accountType === "cash")
    .reduce((s, a) => s + a.balance, 0);
  const savingsTotal = state.bankAccounts
    .filter((a) => a.accountType === "savings")
    .reduce((s, a) => s + a.balance, 0);

  const threeMonthTarget = summary.essentialMonthlyBurn * 3;
  const sixMonthTarget = summary.essentialMonthlyBurn * 6;
  const runwayProgressPct =
    sixMonthTarget > 0 ? Math.min(100, (summary.liquidCash / sixMonthTarget) * 100) : 0;

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAcc) return;
    await saveBankAccount(editingAcc);
    setEditingAcc(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#171614]">
            Assets, Cash & Bank Accounts
          </h1>
          <p className="mt-1 text-sm text-[#6d6a64]">
            Visualize liquid cash runway, investments, bank accounts, and imported statements.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            onClick={() =>
              setEditingAcc({
                name: "",
                institution: "",
                accountType: "checking",
                last4: "",
                balance: 0,
                apy: 0.01,
                isLiquid: true,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#14533c] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#114431]"
          >
            <Plus className="h-4 w-4" />
            Add Account
          </button>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
          <p className="text-xs font-medium text-[#6d6a64]">Liquid Cash</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-600 tabular-nums">
            {fmtCurrency(summary.liquidCash)}
          </p>
          <p className="mt-1 text-xs text-[#8f8c85]">Checking + High-Yield Savings</p>
        </div>
        <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
          <p className="text-xs font-medium text-[#6d6a64]">Investments & Vehicle</p>
          <p className="mt-1.5 text-2xl font-bold text-[#171614] tabular-nums">
            {fmtCurrency(summary.investmentAssets + summary.vehicleValue)}
          </p>
          <p className="mt-1 text-xs text-[#8f8c85] tabular-nums">
            {fmtCurrency(summary.investmentAssets)} inv • {fmtCurrency(summary.vehicleValue)} car
          </p>
        </div>
        <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
          <p className="text-xs font-medium text-[#6d6a64]">Total Assets</p>
          <p className="mt-1.5 text-2xl font-bold text-[#171614] tabular-nums">
            {fmtCurrency(summary.totalAssets)}
          </p>
          <p className="mt-1 text-xs text-[#8f8c85]">Across all accounts & vehicle</p>
        </div>
        <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
          <p className="text-xs font-medium text-[#6d6a64]">Net Worth</p>
          <p
            className={`mt-1.5 text-2xl font-bold tabular-nums ${
              summary.netWorth >= 0 ? "text-emerald-600" : "text-[#171614]"
            }`}
          >
            {fmtCurrency(summary.netWorth)}
          </p>
          <p className="mt-1 text-xs text-[#8f8c85] tabular-nums">
            Assets ({fmtCurrency(summary.totalAssets)}) − Debt ({fmtCurrency(summary.totalDebt)})
          </p>
        </div>
      </div>

      {/* Emergency Runway & Asset Mix */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-xl border border-[#e4e1da] bg-white p-6 xl:col-span-6">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#171614]">Asset Allocation</h2>
              <p className="text-xs text-[#6d6a64]">Liquid cash vs retirement/brokerage vs vehicle</p>
            </div>
          </div>
          <DonutBreakdownChart
            centerLabel="Assets"
            centerValue={fmtCurrency(summary.totalAssets)}
            slices={[
              { label:"Checking & Cash", value: checkingTotal, color:"#059669" },
              { label:"High-Yield Savings", value: savingsTotal, color:"#0ea5e9" },
              { label:"Investments", value: summary.investmentAssets, color:"#6366f1" },
              { label:"Vehicle Value", value: summary.vehicleValue, color:"#78756e" },
            ]}
          />

          <div className="mt-6 border-t border-[#eeebe4] pt-4">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5 font-semibold text-[#171614]">
                <ShieldCheck className="h-4 w-4 text-[#14533c]" />
                Emergency Runway: {summary.runwayMonths.toFixed(1)} months
              </span>
              <span className="text-xs text-[#6d6a64] tabular-nums">
                Essential burn: {fmtCurrency(summary.essentialMonthlyBurn)}/mo
              </span>
            </div>
            <div className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-[#f2efe8]">
              <div
                className="h-full rounded-full bg-[#14533c] transition-all"
                style={{ width: `${runwayProgressPct}%` }}
              />
            </div>
            <div className="mt-1.5 flex justify-between text-[11px] text-[#8f8c85] tabular-nums">
              <span>$0</span>
              <span>3 mo target: {fmtCurrency(threeMonthTarget)}</span>
              <span>6 mo target: {fmtCurrency(sixMonthTarget)}</span>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#e4e1da] bg-white p-6 xl:col-span-6">
          <h2 className="mb-1 text-base font-semibold text-[#171614]">
            Net Worth Over Time (Assets − Debts)
          </h2>
          <p className="mb-4 text-xs text-[#6d6a64]">
            Current month reflects live asset and debt balances ({fmtCurrency(summary.netWorth)}).
          </p>
          <NetWorthHistoryChart snapshots={netWorthSeries} />
        </div>
      </div>

      {/* End-of-Month Balance Forecast & 30-Day Bills Timeline */}
      {forecast && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-5">
            <p className="text-xs font-medium uppercase tracking-wider text-[#6d6a64]">
              Projected End-of-Month Liquid Cash
            </p>
            <p
              className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                forecast.projectedEndOfMonthBalance >= 0
                  ? "text-emerald-600"
                  : "text-red-600"
              }`}
            >
              {fmtCurrencyExact(forecast.projectedEndOfMonthBalance)}
            </p>
            <div className="mt-4 space-y-1.5 text-xs text-[#5b5853]">
              <div className="flex justify-between">
                <span>Current liquid cash</span>
                <span className="font-mono tabular-nums">{fmtCurrencyExact(forecast.currentLiquidCash)}</span>
              </div>
              <div className="flex justify-between">
                <span>Expected remaining income</span>
                <span className="font-mono text-emerald-600 tabular-nums">
                  +{fmtCurrencyExact(forecast.expectedRemainingIncome)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Upcoming bills before month-end</span>
                <span className="font-mono text-red-600 tabular-nums">
                  -{fmtCurrencyExact(forecast.upcomingBillsBeforeMonthEnd)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>
                  Est. variable spend ({forecast.remainingDaysInMonth}d ×{""}
                  {fmtCurrencyExact(forecast.dailyAvgVariableSpend)}/d)
                </span>
                <span className="font-mono tabular-nums">
                  -{fmtCurrencyExact(forecast.projectedVariableSpend)}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-7">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#171614]">
                Next 30 Days Upcoming Bills Timeline
              </h2>
              <span className="font-mono text-xs text-[#6d6a64] tabular-nums">
                Total:{""}
                {fmtCurrencyExact(
                  timeline.length > 0 ? timeline[timeline.length - 1].cumulativeOutflow : 0
                )}
              </span>
            </div>
            {timeline.length === 0 ? (
              <p className="text-xs text-[#6d6a64]">No scheduled bills or recurring items due in the next 30 days.</p>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-[#eeebe4] text-xs">
                {timeline.map((b) => (
                  <div key={b.id} className="flex items-center justify-between py-2">
                    <div>
                      <span className="font-medium text-[#171614]">{b.name}</span>
                      <span className="ml-2 rounded bg-[#f2efe8] px-1.5 py-0.5 text-[10px] text-[#5b5853]">
                        {b.kind}
                      </span>
                      <span className="ml-2 font-mono text-[11px] text-[#8f8c85]">
                        {b.date} ({b.daysUntilDue === 0 ? "today" : `in ${b.daysUntilDue}d`})
                      </span>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <span className="font-semibold text-[#171614]">
                        {fmtCurrencyExact(b.amount)}
                      </span>
                      <span className="ml-2 text-[11px] text-[#8f8c85]">
                        cum {fmtCurrency(b.cumulativeOutflow)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bank Accounts List */}
      <div className="rounded-xl border border-[#e4e1da] bg-white p-6">
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-[#171614]">
          <Landmark className="h-5 w-5 text-[#5b5853]" />
          Connected Accounts
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {state.bankAccounts.map((acc) => (
            <div
              key={acc.id}
              className="flex flex-col justify-between rounded-xl border border-[#e4e1da] bg-[#faf9f6] p-4"
            >
              <div>
                <div className="flex items-start justify-between">
                  <div>
                    <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#6d6a64] border border-[#e4e1da]">
                      {acc.accountType}
                    </span>
                    <h3 className="mt-2 text-base font-semibold text-[#171614]">{acc.name}</h3>
                    <p className="text-xs text-[#6d6a64]">
                      {acc.institution} •••• {acc.last4} • {acc.apy}% APY
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <button
                      onClick={() => setEditingAcc(acc)}
                      className="rounded-lg p-1.5 text-[#8f8c85] hover:bg-white hover:text-[#4a4843]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => deleteBankAccount(acc.id)}
                      className="rounded-lg p-1.5 text-[#b5b2aa] hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="mt-3 text-2xl font-bold text-[#171614] tabular-nums">
                  {fmtCurrencyExact(acc.balance)}
                </p>
                <p className="mt-1 text-[11px] text-[#8f8c85]">
                  Last synced:{""}
                  {acc.lastSyncedAt ? new Date(acc.lastSyncedAt).toLocaleString() : "Manual entry"}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[#e4e1da] pt-3 text-xs">
                <span className="text-[#6d6a64]">
                  {acc.isLiquid ? "Included in Runway" : "Long-term Asset"}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Add / Edit Account Modal */}
      {editingAcc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSaveAccount}
            className="w-full max-w-md rounded-xl border border-[#e4e1da] bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-semibold text-[#171614]">
              {editingAcc.id ? "Edit Bank Account" : "Add Bank Account"}
            </h3>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-medium text-[#5b5853]">
                Account Name
                <input
                  type="text"
                  required
                  value={editingAcc.name ?? ""}
                  onChange={(e) => setEditingAcc({ ...editingAcc, name: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-[#e4e1da] px-3 py-2 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-[#5b5853]">
                  Institution
                  <input
                    type="text"
                    required
                    value={editingAcc.institution ?? ""}
                    onChange={(e) => setEditingAcc({ ...editingAcc, institution: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-[#e4e1da] px-3 py-2 text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-[#5b5853]">
                  Account Type
                  <select
                    value={editingAcc.accountType ?? "checking"}
                    onChange={(e) => {
                      const t = e.target.value as AccountType;
                      setEditingAcc({
                        ...editingAcc,
                        accountType: t,
                        isLiquid: t !== "investment",
                      });
                    }}
                    className="mt-1 w-full rounded-xl border border-[#e4e1da] px-3 py-2 text-sm"
                  >
                    <option value="checking">Checking</option>
                    <option value="savings">High-Yield Savings</option>
                    <option value="investment">Investment / 401k</option>
                    <option value="cash">Cash</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <label className="block text-xs font-medium text-[#5b5853]">
                  Balance ($)
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={editingAcc.balance ?? 0}
                    onChange={(e) =>
                      setEditingAcc({ ...editingAcc, balance: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-xl border border-[#e4e1da] px-3 py-2 text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs font-medium text-[#5b5853]">
                  APY (%)
                  <input
                    type="number"
                    step="0.01"
                    value={editingAcc.apy ?? 0}
                    onChange={(e) => setEditingAcc({ ...editingAcc, apy: Number(e.target.value) })}
                    className="mt-1 w-full rounded-xl border border-[#e4e1da] px-3 py-2 text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs font-medium text-[#5b5853]">
                  Last 4
                  <input
                    type="text"
                    maxLength={4}
                    value={editingAcc.last4 ?? ""}
                    onChange={(e) => setEditingAcc({ ...editingAcc, last4: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-[#e4e1da] px-3 py-2 text-sm tabular-nums"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs text-[#5b5853]">
                <input
                  type="checkbox"
                  checked={editingAcc.isLiquid ?? true}
                  onChange={(e) => setEditingAcc({ ...editingAcc, isLiquid: e.target.checked })}
                />
                Count toward liquid emergency runway
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingAcc(null)}
                className="rounded-xl border border-[#e4e1da] px-4 py-2 text-sm font-medium text-[#5b5853]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[#14533c] px-4 py-2 text-sm font-medium text-white"
              >
                Save Account
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}
