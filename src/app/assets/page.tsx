"use client";

import React, { useMemo, useState } from "react";
import {
  Landmark,
  Plus,
  Upload,
  Pencil,
  Trash2,
  ShieldCheck,
  Search,
} from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";
import { computeFinancialSummary } from "@/lib/finance-engine";
import { fmtCurrency, fmtCurrencyExact } from "@/lib/format";
import { DonutBreakdownChart, NetWorthHistoryChart } from "@/components/Charts";
import { CsvImportModal } from "@/components/CsvImportModal";
import { AccountType, BankAccount } from "@/lib/types";

export default function AssetsPage() {
  const { state, saveBankAccount, deleteBankAccount, saving } = useFinance();
  const [editingAcc, setEditingAcc] = useState<Partial<BankAccount> | null>(null);
  const [csvTarget, setCsvTarget] = useState<{ label: string; accountId: number | null } | null>(
    null
  );
  const [txSearch, setTxSearch] = useState("");
  const [txTypeFilter, setTxTypeFilter] = useState<"all" | "expense" | "income" | "payment">("all");

  const summary = useMemo(() => (state ? computeFinancialSummary(state) : null), [state]);

  const filteredTx = useMemo(() => {
    if (!state) return [];
    const q = txSearch.toLowerCase().trim();
    return state.transactions.filter((t) => {
      if (txTypeFilter !== "all" && t.type !== txTypeFilter) return false;
      if (!q) return true;
      return (
        t.merchant.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.accountName.toLowerCase().includes(q)
      );
    });
  }, [state, txSearch, txTypeFilter]);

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
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Assets, Cash & Bank Accounts
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Visualize liquid cash runway, investments, bank accounts, and imported statements.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            onClick={() =>
              setCsvTarget({
                label: state.bankAccounts[0]?.name ?? "Bank Account",
                accountId: state.bankAccounts[0]?.id ?? null,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-4 w-4 text-blue-600" />
            Import Bank CSV
          </button>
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
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            Add Account
          </button>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Liquid Cash</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-600 tabular-nums">
            {fmtCurrency(summary.liquidCash)}
          </p>
          <p className="mt-1 text-xs text-slate-400">Checking + High-Yield Savings</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Investments & Vehicle</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {fmtCurrency(summary.investmentAssets + summary.vehicleValue)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            {fmtCurrency(summary.investmentAssets)} inv • {fmtCurrency(summary.vehicleValue)} car
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Assets</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {fmtCurrency(summary.totalAssets)}
          </p>
          <p className="mt-1 text-xs text-slate-400">Across all accounts & vehicle</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Net Worth</p>
          <p
            className={`mt-1.5 text-2xl font-bold tabular-nums ${
              summary.netWorth >= 0 ? "text-emerald-600" : "text-slate-900"
            }`}
          >
            {fmtCurrency(summary.netWorth)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Assets ({fmtCurrency(summary.totalAssets)}) − Debt ({fmtCurrency(summary.totalDebt)})
          </p>
        </div>
      </div>

      {/* Emergency Runway & Asset Mix */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs xl:col-span-6">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Asset Allocation</h2>
              <p className="text-xs text-slate-500">Liquid cash vs retirement/brokerage vs vehicle</p>
            </div>
          </div>
          <DonutBreakdownChart
            centerLabel="Assets"
            centerValue={fmtCurrency(summary.totalAssets)}
            slices={[
              { label: "Checking & Cash", value: checkingTotal, color: "#059669" },
              { label: "High-Yield Savings", value: savingsTotal, color: "#0ea5e9" },
              { label: "Investments", value: summary.investmentAssets, color: "#6366f1" },
              { label: "Vehicle Value", value: summary.vehicleValue, color: "#94a3b8" },
            ]}
          />

          <div className="mt-6 border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5 font-semibold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-blue-600" />
                Emergency Runway: {summary.runwayMonths.toFixed(1)} months
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                Essential burn: {fmtCurrency(summary.essentialMonthlyBurn)}/mo
              </span>
            </div>
            <div className="mt-2.5 h-3 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-600 to-emerald-500 transition-all"
                style={{ width: `${runwayProgressPct}%` }}
              />
            </div>
            <div className="mt-1.5 flex justify-between text-[11px] text-slate-400 tabular-nums">
              <span>$0</span>
              <span>3 mo target: {fmtCurrency(threeMonthTarget)}</span>
              <span>6 mo target: {fmtCurrency(sixMonthTarget)}</span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs xl:col-span-6">
          <h2 className="mb-1 text-base font-semibold text-slate-900">
            Assets vs Debt Historical Progress
          </h2>
          <p className="mb-4 text-xs text-slate-500">
            Monthly net worth snapshots as debt drops and liquid savings grow.
          </p>
          <NetWorthHistoryChart snapshots={state.snapshots} />
        </div>
      </div>

      {/* Bank Accounts List */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs">
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
          <Landmark className="h-5 w-5 text-slate-600" />
          Connected Accounts
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {state.bankAccounts.map((acc) => (
            <div
              key={acc.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-slate-50/50 p-4"
            >
              <div>
                <div className="flex items-start justify-between">
                  <div>
                    <span className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border border-slate-200">
                      {acc.accountType}
                    </span>
                    <h3 className="mt-2 text-base font-semibold text-slate-900">{acc.name}</h3>
                    <p className="text-xs text-slate-500">
                      {acc.institution} •••• {acc.last4} • {acc.apy}% APY
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <button
                      onClick={() => setEditingAcc(acc)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => deleteBankAccount(acc.id)}
                      className="rounded-lg p-1.5 text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="mt-3 text-2xl font-bold text-slate-900 tabular-nums">
                  {fmtCurrencyExact(acc.balance)}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-200/70 pt-3 text-xs">
                <span className="text-slate-500">
                  {acc.isLiquid ? "Included in Runway" : "Long-term Asset"}
                </span>
                <button
                  onClick={() => setCsvTarget({ label: acc.name, accountId: acc.id })}
                  className="font-medium text-blue-600 hover:underline"
                >
                  Import CSV
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Transactions Ledger */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h2 className="text-base font-semibold text-slate-900">Transactions Ledger</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search merchant or category..."
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>
            <select
              value={txTypeFilter}
              onChange={(e) =>
                setTxTypeFilter(e.target.value as "all" | "expense" | "income" | "payment")
              }
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="all">All Types</option>
              <option value="expense">Expenses</option>
              <option value="payment">Debt Payments</option>
              <option value="income">Income</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="pb-2.5 font-medium">Date</th>
                <th className="pb-2.5 font-medium">Merchant</th>
                <th className="pb-2.5 font-medium">Account / Card</th>
                <th className="pb-2.5 font-medium">Category</th>
                <th className="pb-2.5 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTx.map((tx) => (
                <tr key={tx.id}>
                  <td className="py-2.5 text-xs text-slate-500 tabular-nums">{tx.date}</td>
                  <td className="py-2.5 font-medium text-slate-900">{tx.merchant}</td>
                  <td className="py-2.5 text-xs text-slate-500">{tx.accountName}</td>
                  <td className="py-2.5 text-xs text-slate-500">{tx.category}</td>
                  <td
                    className={`py-2.5 text-right font-semibold tabular-nums ${
                      tx.type === "income"
                        ? "text-emerald-600"
                        : tx.type === "payment"
                        ? "text-blue-600"
                        : "text-slate-900"
                    }`}
                  >
                    {tx.type === "income" ? "+" : "-"}
                    {fmtCurrencyExact(tx.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Account Modal */}
      {editingAcc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveAccount}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-semibold text-slate-900">
              {editingAcc.id ? "Edit Bank Account" : "Add Bank Account"}
            </h3>
            <div className="mt-4 space-y-3">
              <label className="block text-xs font-medium text-slate-600">
                Account Name
                <input
                  type="text"
                  required
                  value={editingAcc.name ?? ""}
                  onChange={(e) => setEditingAcc({ ...editingAcc, name: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-slate-600">
                  Institution
                  <input
                    type="text"
                    required
                    value={editingAcc.institution ?? ""}
                    onChange={(e) => setEditingAcc({ ...editingAcc, institution: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600">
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
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="checking">Checking</option>
                    <option value="savings">High-Yield Savings</option>
                    <option value="investment">Investment / 401k</option>
                    <option value="cash">Cash</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <label className="block text-xs font-medium text-slate-600">
                  Balance ($)
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={editingAcc.balance ?? 0}
                    onChange={(e) =>
                      setEditingAcc({ ...editingAcc, balance: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600">
                  APY (%)
                  <input
                    type="number"
                    step="0.01"
                    value={editingAcc.apy ?? 0}
                    onChange={(e) => setEditingAcc({ ...editingAcc, apy: Number(e.target.value) })}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600">
                  Last 4
                  <input
                    type="text"
                    maxLength={4}
                    value={editingAcc.last4 ?? ""}
                    onChange={(e) => setEditingAcc({ ...editingAcc, last4: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600">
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
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white"
              >
                Save Account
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
          accountId={csvTarget.accountId}
        />
      )}
    </div>
  );
}
