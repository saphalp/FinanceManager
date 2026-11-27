"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  KeyRound,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";
import {
  CategoryPieChart,
  HoldingsBarChart,
  PortfolioGrowthChart,
} from "@/components/Charts";
import { fmtCurrency, fmtCurrencyExact } from "@/lib/format";
import {
  computePortfolioSummary,
  simulatePortfolioGrowth,
} from "@/lib/investments-engine";
import { loadPlaidScript } from "@/lib/plaid-client";
import type { InvestmentHolding, SecurityType } from "@/lib/types";

const SECURITY_TYPES: Array<{ value: SecurityType; label: string }> = [
  { value: "equity", label: "Stock / Equity" },
  { value: "etf", label: "ETF" },
  { value: "mutual fund", label: "Mutual Fund" },
  { value: "cryptocurrency", label: "Cryptocurrency" },
  { value: "fixed income", label: "Bonds & Fixed Income" },
  { value: "cash", label: "Cash & Sweep" },
  { value: "derivative", label: "Options / Derivative" },
  { value: "other", label: "Other" },
];

export default function StocksPage() {
  const {
    state,
    saving,
    syncConnection,
    exchangePlaidPublicToken,
    saveHolding,
    deleteHolding,
  } = useFinance();

  const [allocMode, setAllocMode] = useState<"type" | "ticker">("type");
  const [selectedSlice, setSelectedSlice] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [accountFilter, setAccountFilter] = useState("All");
  const [typeFilter, setTypeFilter] = useState("All");
  const [plaidBusy, setPlaidBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Growth simulator controls
  const [monthlyContrib, setMonthlyContrib] = useState(500);
  const [annualReturnPct, setAnnualReturnPct] = useState(8);
  const [yearsHorizon, setYearsHorizon] = useState(15);

  // Manual holding modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTicker, setFormTicker] = useState("");
  const [formName, setFormName] = useState("");
  const [formAccount, setFormAccount] = useState("Robinhood");
  const [formType, setFormType] = useState<SecurityType>("equity");
  const [formQty, setFormQty] = useState("");
  const [formPrice, setFormPrice] = useState("");
  const [formCostBasis, setFormCostBasis] = useState("");

  // Resume Plaid OAuth if redirected back to /stocks
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!window.location.search.includes("oauth_state_id=")) return;
    const savedToken = window.sessionStorage.getItem("plaid_stocks_link_token");
    if (!savedToken) return;

    const resumeOAuth = async () => {
      setPlaidBusy(true);
      try {
        await loadPlaidScript();
        if (!window.Plaid) return;
        const mode = window.sessionStorage.getItem("plaid_stocks_mode");
        const connId = Number(window.sessionStorage.getItem("plaid_stocks_conn_id") || 0);
        const handler = window.Plaid.create({
          token: savedToken,
          receivedRedirectUri: window.location.href,
          onSuccess: async (publicToken, metadata) => {
            window.sessionStorage.removeItem("plaid_stocks_link_token");
            window.sessionStorage.removeItem("plaid_stocks_mode");
            window.sessionStorage.removeItem("plaid_stocks_conn_id");
            if (mode === "update" && connId > 0) {
              await syncConnection("plaid", connId);
              setStatusMsg("Brokerage holdings permission updated and synced.");
            } else {
              const instName = metadata?.institution?.name || "Brokerage";
              await exchangePlaidPublicToken(publicToken, instName, false);
              setStatusMsg(`Connected and synced ${instName}.`);
            }
            window.history.replaceState({}, "", "/stocks");
          },
        });
        handler.open();
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : "Failed to complete OAuth connection");
      } finally {
        setPlaidBusy(false);
      }
    };

    resumeOAuth();
  }, [exchangePlaidPublicToken, syncConnection]);

  const summary = useMemo(
    () => (state ? computePortfolioSummary(state) : null),
    [state]
  );

  const growthPoints = useMemo(() => {
    const startVal = summary?.totalValue ?? 0;
    return simulatePortfolioGrowth({
      startingBalance: startVal,
      monthlyContribution: monthlyContrib,
      annualReturnPct,
      years: yearsHorizon,
    });
  }, [summary, monthlyContrib, annualReturnPct, yearsHorizon]);

  const accountNames = useMemo(() => {
    if (!summary) return [];
    return Array.from(new Set(summary.holdings.map((h) => h.accountName))).sort();
  }, [summary]);

  const filteredHoldings = useMemo(() => {
    if (!summary) return [];
    const q = searchQuery.trim().toLowerCase();
    return summary.holdings.filter((h) => {
      if (accountFilter !== "All" && h.accountName !== accountFilter) return false;
      if (typeFilter !== "All" && h.securityType !== typeFilter) return false;
      if (selectedSlice) {
        if (allocMode === "ticker" && h.ticker !== selectedSlice && selectedSlice !== "Other Positions") {
          return false;
        }
        if (allocMode === "type") {
          const sliceLabel = summary.allocationByType.find((s) => s.category === selectedSlice);
          if (sliceLabel) {
            const typeMap: Record<string, SecurityType> = {
              "Stocks (Equities)": "equity",
              ETFs: "etf",
              "Mutual Funds": "mutual fund",
              "Cash & Sweep": "cash",
              Crypto: "cryptocurrency",
              "Bonds & Fixed Income": "fixed income",
              "Options & Derivatives": "derivative",
              "Other Holdings": "other",
            };
            const mapped = typeMap[selectedSlice];
            if (mapped && h.securityType !== mapped) return false;
          }
        }
      }
      if (q) {
        const hay = `${h.ticker} ${h.name} ${h.accountName} ${h.institution}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [summary, accountFilter, typeFilter, selectedSlice, allocMode, searchQuery]);

  if (!state || !summary) return null;

  const plaidConnections = state.connections.filter((c) => c.provider === "plaid");
  const brokeragePlaidConn =
    plaidConnections.find(
      (c) =>
        c.investmentsStatus === "consent_required" ||
        c.label.toLowerCase().includes("robinhood") ||
        c.label.toLowerCase().includes("fidelity") ||
        c.label.toLowerCase().includes("schwab") ||
        c.label.toLowerCase().includes("vanguard") ||
        c.label.toLowerCase().includes("etrade") ||
        c.label.toLowerCase().includes("webull")
    ) ?? plaidConnections[0];

  const handleSyncAll = async () => {
    if (plaidConnections.length === 0) {
      setStatusMsg("No Plaid connections found yet. Connect your brokerage or sync from Bank Connections.");
      return;
    }
    setStatusMsg(null);
    for (const c of plaidConnections) {
      await syncConnection("plaid", c.id);
    }
    setStatusMsg(`Synced ${plaidConnections.length} Plaid connection(s).`);
  };

  const launchPlaidUpdateOrConnect = async (connectionId?: number) => {
    setStatusMsg(null);
    setPlaidBusy(true);
    try {
      const payload = connectionId
        ? { action: "create_link_token", connectionId }
        : { action: "create_link_token", investmentsOnly: true };
      const res = await fetch("/api/connections/plaid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { linkToken?: string; error?: string };
      if (!res.ok || !json.linkToken) {
        throw new Error(json.error || "Could not create Plaid link token");
      }

      window.sessionStorage.setItem("plaid_stocks_link_token", json.linkToken);
      window.sessionStorage.setItem("plaid_stocks_mode", connectionId ? "update" : "connect");
      window.sessionStorage.setItem("plaid_stocks_conn_id", String(connectionId ?? ""));

      await loadPlaidScript();
      if (!window.Plaid) throw new Error("Plaid Link unavailable");

      const handler = window.Plaid.create({
        token: json.linkToken,
        onSuccess: async (publicToken, metadata) => {
          window.sessionStorage.removeItem("plaid_stocks_link_token");
          window.sessionStorage.removeItem("plaid_stocks_mode");
          window.sessionStorage.removeItem("plaid_stocks_conn_id");
          if (connectionId) {
            await syncConnection("plaid", connectionId);
            setStatusMsg("Authorized investment holdings access and synced portfolio.");
          } else {
            const instName = metadata?.institution?.name || "Brokerage";
            await exchangePlaidPublicToken(publicToken, instName, false);
            setStatusMsg(`Connected and synced ${instName}.`);
          }
        },
      });
      handler.open();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Plaid connection error");
    } finally {
      setPlaidBusy(false);
    }
  };

  const openAddModal = () => {
    setEditingId(null);
    setFormTicker("");
    setFormName("");
    setFormAccount(accountNames[0] || "Robinhood");
    setFormType("equity");
    setFormQty("");
    setFormPrice("");
    setFormCostBasis("");
    setModalOpen(true);
  };

  const openEditModal = (h: InvestmentHolding) => {
    setEditingId(h.id);
    setFormTicker(h.ticker);
    setFormName(h.name);
    setFormAccount(h.accountName);
    setFormType(h.securityType);
    setFormQty(String(h.quantity));
    setFormPrice(String(h.price));
    setFormCostBasis(h.costBasis !== null ? String(h.costBasis) : "");
    setModalOpen(true);
  };

  const handleSaveHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTicker.trim()) return;
    await saveHolding({
      ...(editingId ? { id: editingId } : {}),
      ticker: formTicker.trim().toUpperCase(),
      name: formName.trim() || formTicker.trim().toUpperCase(),
      accountName: formAccount.trim() || "Manual Brokerage",
      institution: formAccount.trim() || "Manual",
      securityType: formType,
      quantity: Number(formQty || 0),
      price: Number(formPrice || 0),
      costBasis: formCostBasis.trim() !== "" ? Number(formCostBasis) : null,
    });
    setModalOpen(false);
    setStatusMsg(`Saved ${formTicker.trim().toUpperCase()} position.`);
  };

  const activeAllocItems =
    allocMode === "type" ? summary.allocationByType : summary.allocationByTicker;
  const finalGrowth = growthPoints[growthPoints.length - 1];
  const gainPositive = (summary.totalGainLoss ?? 0) >= 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-[11px] font-medium tracking-[0.14em] text-[#8c857b] uppercase">
            Portfolio &amp; Investments
          </p>
          <h1 className="mt-1 font-serif text-2xl font-normal tracking-tight text-[#181613] sm:text-3xl">
            Stocks &amp; Holdings
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {brokeragePlaidConn &&
            (summary.needsHoldingsConsent ||
              (summary.holdingsCount === 0 && summary.unitemizedAccountValue > 0)) && (
              <button
                type="button"
                onClick={() => launchPlaidUpdateOrConnect(brokeragePlaidConn.id)}
                disabled={plaidBusy || saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#c97a2b] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#b26a22] disabled:opacity-50"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Authorize Holdings ({brokeragePlaidConn.label})
              </button>
            )}

          <button
            type="button"
            onClick={handleSyncAll}
            disabled={saving || plaidBusy}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4e1da] bg-white px-3.5 py-2 text-xs font-medium text-[#181613] transition hover:bg-[#f7f6f2] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${saving ? "animate-spin" : ""}`} />
            Sync Holdings
          </button>

          <button
            type="button"
            onClick={() => launchPlaidUpdateOrConnect()}
            disabled={plaidBusy || saving}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4e1da] bg-white px-3.5 py-2 text-xs font-medium text-[#181613] transition hover:bg-[#f7f6f2] disabled:opacity-50"
          >
            <Link2 className="h-3.5 w-3.5" />
            Connect Brokerage
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#14533c] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#0f3f2d]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Holding
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="flex items-center justify-between rounded-xl border border-[#14533c]/25 bg-[#eef5f1] px-4 py-2.5 text-xs text-[#14533c]">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="ml-3 rounded p-0.5 hover:bg-[#14533c]/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#e4e1da] bg-white p-5">
          <p className="text-xs font-medium text-[#8c857b]">Total Portfolio</p>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#181613] tabular-nums">
            {fmtCurrencyExact(summary.totalValue)}
          </p>
          <p className="mt-1.5 text-xs text-[#635d55] tabular-nums">
            {summary.holdingsCount} itemized position{summary.holdingsCount === 1 ? "" : "s"}
            {summary.unitemizedAccountValue > 0
              ? ` · ${fmtCurrency(summary.unitemizedAccountValue)} unitemized`
              : ""}
          </p>
        </div>

        <div className="rounded-2xl border border-[#e4e1da] bg-white p-5">
          <p className="text-xs font-medium text-[#8c857b]">Unrealized Gain / Loss</p>
          {summary.totalGainLoss !== null ? (
            <>
              <p
                className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                  gainPositive ? "text-[#14533c]" : "text-[#b8473c]"
                }`}
              >
                {gainPositive ? "+" : ""}
                {fmtCurrencyExact(summary.totalGainLoss)}
              </p>
              <p className="mt-1.5 font-mono text-xs text-[#635d55] tabular-nums">
                <span className={gainPositive ? "text-[#14533c]" : "text-[#b8473c]"}>
                  {gainPositive ? "+" : ""}
                  {summary.totalGainLossPct?.toFixed(2)}%
                </span>{" "}
                on {fmtCurrency(summary.costBasisCoverageValue)} basis
              </p>
            </>
          ) : (
            <>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#8c857b]">
                —
              </p>
              <p className="mt-1.5 text-xs text-[#635d55]">
                Add cost basis or authorize holdings
              </p>
            </>
          )}
        </div>

        <div className="rounded-2xl border border-[#e4e1da] bg-white p-5">
          <p className="text-xs font-medium text-[#8c857b]">Invested vs Brokerage Cash</p>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#181613] tabular-nums">
            {fmtCurrency(summary.investedValue)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#635d55] tabular-nums">
            {fmtCurrencyExact(summary.cashValue)} cash / sweep balance
          </p>
        </div>

        <div className="rounded-2xl border border-[#e4e1da] bg-white p-5">
          <p className="text-xs font-medium text-[#8c857b]">Asset Share &amp; Dividend Pace</p>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#181613] tabular-nums">
            {summary.shareOfAssetsPct.toFixed(1)}%
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#635d55] tabular-nums">
            of total assets ·{" "}
            {summary.estimatedAnnualDividends > 0
              ? `~${fmtCurrency(summary.estimatedAnnualDividends)}/yr div.`
              : "no dividends in 90d"}
          </p>
        </div>
      </div>

      {/* Portfolio Alerts */}
      {summary.alerts.length > 0 && (
        <div className="space-y-2.5">
          {summary.alerts.map((alert) => (
            <div
              key={alert.id}
              className={`flex flex-col justify-between gap-3 rounded-2xl border px-4 py-3 sm:flex-row sm:items-center ${
                alert.severity === "warning"
                  ? "border-[#c97a2b]/35 bg-[#fdf7ef]"
                  : "border-[#e4e1da] bg-white"
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    alert.severity === "warning" ? "text-[#c97a2b]" : "text-[#8c857b]"
                  }`}
                />
                <div>
                  <p className="text-xs font-semibold text-[#181613]">{alert.title}</p>
                  <p className="mt-0.5 text-xs text-[#635d55]">{alert.detail}</p>
                </div>
              </div>
              {alert.id === "consent-needed" && brokeragePlaidConn && (
                <button
                  type="button"
                  onClick={() => launchPlaidUpdateOrConnect(brokeragePlaidConn.id)}
                  disabled={plaidBusy || saving}
                  className="shrink-0 rounded-lg bg-[#14533c] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0f3f2d]"
                >
                  Authorize Now
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Charts Row */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-[#e4e1da] bg-white p-5 lg:col-span-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#181613]">Asset Allocation</h2>
              <p className="text-xs text-[#8c857b]">Click a slice to filter holdings</p>
            </div>
            <div className="inline-flex rounded-lg border border-[#e4e1da] bg-[#f7f6f2] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setAllocMode("type");
                  setSelectedSlice("");
                }}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  allocMode === "type"
                    ? "bg-white text-[#181613] shadow-xs"
                    : "text-[#635d55] hover:text-[#181613]"
                }`}
              >
                By Type
              </button>
              <button
                type="button"
                onClick={() => {
                  setAllocMode("ticker");
                  setSelectedSlice("");
                }}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  allocMode === "ticker"
                    ? "bg-white text-[#181613] shadow-xs"
                    : "text-[#635d55] hover:text-[#181613]"
                }`}
              >
                By Ticker
              </button>
            </div>
          </div>

          {activeAllocItems.length > 0 ? (
            <CategoryPieChart
              items={activeAllocItems}
              selectedCategory={selectedSlice}
              onSelectCategory={(cat) =>
                setSelectedSlice((prev) => (prev === cat ? "" : cat))
              }
              maxItems={8}
            />
          ) : (
            <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-[#e4e1da] text-xs text-[#8c857b]">
              Sync holdings or add a position to view allocation
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#e4e1da] bg-white p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#181613]">Top Holdings</h2>
              <p className="text-xs text-[#8c857b]">
                Position value, portfolio weight &amp; total return
              </p>
            </div>
            {selectedSlice && (
              <button
                type="button"
                onClick={() => setSelectedSlice("")}
                className="rounded-lg border border-[#e4e1da] px-2.5 py-1 text-[11px] font-medium text-[#635d55] hover:text-[#181613]"
              >
                Clear Filter ({selectedSlice})
              </button>
            )}
          </div>
          <HoldingsBarChart
            holdings={summary.holdings}
            selectedTicker={allocMode === "ticker" ? selectedSlice : undefined}
            onSelectTicker={(ticker) => {
              setAllocMode("ticker");
              setSelectedSlice((prev) => (prev === ticker ? "" : ticker));
            }}
          />
        </div>
      </div>

      {/* Holdings Table */}
      <div className="rounded-2xl border border-[#e4e1da] bg-white p-5">
        <div className="mb-4 flex flex-col justify-between gap-3 md:flex-row md:items-center">
          <div>
            <h2 className="text-sm font-semibold text-[#181613]">Holdings Breakdown</h2>
            <p className="text-xs text-[#8c857b]">
              Showing {filteredHoldings.length} of {summary.holdingsCount} position(s)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#8c857b]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ticker or name..."
                className="w-44 rounded-lg border border-[#e4e1da] bg-[#f7f6f2] py-1.5 pr-3 pl-8 text-xs text-[#181613] placeholder-[#8c857b] focus:border-[#14533c] focus:bg-white focus:outline-none"
              />
            </div>

            {accountNames.length > 1 && (
              <select
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
                className="rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-2.5 py-1.5 text-xs text-[#181613] focus:border-[#14533c] focus:outline-none"
              >
                <option value="All">All Accounts</option>
                {accountNames.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            )}

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-2.5 py-1.5 text-xs text-[#181613] focus:border-[#14533c] focus:outline-none"
            >
              <option value="All">All Asset Types</option>
              {SECURITY_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredHoldings.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#e4e1da] text-[11px] font-medium text-[#8c857b] uppercase">
                  <th className="py-2.5 pr-4">Symbol</th>
                  <th className="py-2.5 pr-4">Account</th>
                  <th className="py-2.5 pr-4">Type</th>
                  <th className="py-2.5 pr-4 text-right">Shares</th>
                  <th className="py-2.5 pr-4 text-right">Price</th>
                  <th className="py-2.5 pr-4 text-right">Market Value</th>
                  <th className="py-2.5 pr-4 text-right">Cost Basis</th>
                  <th className="py-2.5 pr-4 text-right">Gain / Loss</th>
                  <th className="py-2.5 pr-2 text-right">Weight</th>
                  <th className="py-2.5 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1efe9]">
                {filteredHoldings.map((h) => {
                  const pos = (h.gainLoss ?? 0) >= 0;
                  return (
                    <tr key={h.id} className="hover:bg-[#faf9f6]">
                      <td className="py-2.5 pr-4">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-[#f1efe9] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#181613]">
                            {h.ticker}
                          </span>
                          <span className="max-w-[200px] truncate font-medium text-[#181613]">
                            {h.name}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 text-[#635d55]">{h.accountName}</td>
                      <td className="py-2.5 pr-4 capitalize text-[#635d55]">
                        {h.securityType}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#181613]">
                        {h.quantity.toLocaleString("en-US", { maximumFractionDigits: 4 })}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#635d55]">
                        {fmtCurrencyExact(h.price)}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono font-semibold tabular-nums text-[#181613]">
                        {fmtCurrencyExact(h.value)}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#635d55]">
                        {h.costBasis !== null ? fmtCurrencyExact(h.costBasis) : "—"}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                        {h.gainLoss !== null ? (
                          <span className={pos ? "text-[#14533c]" : "text-[#b8473c]"}>
                            {pos ? "+" : ""}
                            {fmtCurrencyExact(h.gainLoss)} ({pos ? "+" : ""}
                            {h.gainLossPct?.toFixed(1)}%)
                          </span>
                        ) : (
                          <span className="text-[#8c857b]">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-2 text-right font-mono tabular-nums text-[#635d55]">
                        {h.weightPct.toFixed(1)}%
                      </td>
                      <td className="py-2.5 text-right">
                        {h.source === "manual" && (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(h)}
                              className="rounded p-1 text-[#8c857b] hover:bg-[#f1efe9] hover:text-[#181613]"
                              title="Edit position"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteHolding(h.id)}
                              className="rounded p-1 text-[#8c857b] hover:bg-[#fef2f2] hover:text-[#b8473c]"
                              title="Delete position"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[#e4e1da] px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#181613]">
              {summary.unitemizedAccountValue > 0
                ? `${fmtCurrency(summary.unitemizedAccountValue)} detected in brokerage accounts without ticker breakdown`
                : "No itemized holdings yet"}
            </p>
            <p className="mx-auto mt-1 max-w-lg text-xs text-[#635d55]">
              {brokeragePlaidConn
                ? `Your ${brokeragePlaidConn.label} account is linked, and authorizing Plaid's investments scope will pull every stock, ETF, crypto position, and cost basis automatically.`
                : "Connect Robinhood or another brokerage via Plaid, or add your positions manually to track allocation and growth."}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {brokeragePlaidConn && (
                <button
                  type="button"
                  onClick={() => launchPlaidUpdateOrConnect(brokeragePlaidConn.id)}
                  disabled={plaidBusy || saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#14533c] px-4 py-2 text-xs font-medium text-white hover:bg-[#0f3f2d]"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Authorize {brokeragePlaidConn.label} Holdings
                </button>
              )}
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4e1da] bg-white px-4 py-2 text-xs font-medium text-[#181613] hover:bg-[#f7f6f2]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Position Manually
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Row: Growth Simulator + Recent Activity */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-[#e4e1da] bg-white p-5 lg:col-span-7">
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
            <div>
              <h2 className="text-sm font-semibold text-[#181613]">
                Compounding Growth Simulator
              </h2>
              <p className="text-xs text-[#8c857b]">
                Starts from current portfolio ({fmtCurrency(summary.totalValue)})
              </p>
            </div>
            {finalGrowth && (
              <div className="flex items-center gap-4 text-right font-mono tabular-nums">
                <div>
                  <p className="text-[10px] text-[#8c857b] uppercase">
                    Year {yearsHorizon} Est.
                  </p>
                  <p className="text-base font-semibold text-[#14533c]">
                    {fmtCurrency(finalGrowth.projectedValue)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-[#8c857b] uppercase">Total Growth</p>
                  <p className="text-sm font-medium text-[#181613]">
                    +{fmtCurrency(finalGrowth.investmentGrowth)}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="mb-5 grid gap-4 rounded-xl border border-[#f1efe9] bg-[#faf9f6] p-3.5 sm:grid-cols-3">
            <label className="block">
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-[#635d55]">Monthly Add</span>
                <span className="font-mono font-semibold text-[#181613] tabular-nums">
                  {fmtCurrency(monthlyContrib)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={5000}
                step={50}
                value={monthlyContrib}
                onChange={(e) => setMonthlyContrib(Number(e.target.value))}
                className="w-full accent-[#14533c]"
              />
            </label>

            <label className="block">
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-[#635d55]">Annual Return</span>
                <span className="font-mono font-semibold text-[#181613] tabular-nums">
                  {annualReturnPct.toFixed(1)}%
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={15}
                step={0.5}
                value={annualReturnPct}
                onChange={(e) => setAnnualReturnPct(Number(e.target.value))}
                className="w-full accent-[#14533c]"
              />
            </label>

            <label className="block">
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-[#635d55]">Horizon</span>
                <span className="font-mono font-semibold text-[#181613] tabular-nums">
                  {yearsHorizon} yrs
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={35}
                step={1}
                value={yearsHorizon}
                onChange={(e) => setYearsHorizon(Number(e.target.value))}
                className="w-full accent-[#14533c]"
              />
            </label>
          </div>

          <PortfolioGrowthChart points={growthPoints} />
        </div>

        <div className="rounded-2xl border border-[#e4e1da] bg-white p-5 lg:col-span-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#181613]">
              Recent Investment Activity
            </h2>
            <p className="text-xs text-[#8c857b]">
              Trades, dividends &amp; transfers from synced brokerages
            </p>
          </div>

          {summary.recentActivity.length > 0 ? (
            <div className="max-h-[380px] divide-y divide-[#f1efe9] overflow-y-auto pr-1">
              {summary.recentActivity.slice(0, 25).map((tx) => (
                <div key={tx.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-[#f1efe9] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#181613]">
                        {tx.ticker}
                      </span>
                      <span className="rounded border border-[#e4e1da] px-1.5 py-0.5 text-[10px] capitalize text-[#635d55]">
                        {tx.type}
                      </span>
                      <span className="font-mono text-[11px] text-[#8c857b]">{tx.date}</span>
                    </div>
                    <p className="mt-1 truncate text-[#635d55]">{tx.name}</p>
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <p className="font-semibold text-[#181613]">
                      {fmtCurrencyExact(Math.abs(tx.amount))}
                    </p>
                    {tx.quantity !== 0 && (
                      <p className="text-[11px] text-[#8c857b]">
                        {tx.quantity.toLocaleString("en-US", { maximumFractionDigits: 4 })} sh
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-[#e4e1da] px-4 text-center text-xs text-[#8c857b]">
              No brokerage trades or dividends synced in the past 90 days.
            </div>
          )}
        </div>
      </div>

      {/* Manual Holding Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#e4e1da] bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-serif text-lg text-[#181613]">
                {editingId ? "Edit Holding" : "Add Holding"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-[#8c857b] hover:bg-[#f7f6f2] hover:text-[#181613]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveHolding} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block font-medium text-[#635d55]">Ticker *</span>
                  <input
                    required
                    value={formTicker}
                    onChange={(e) => setFormTicker(e.target.value.toUpperCase())}
                    placeholder="VOO"
                    className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 font-mono text-xs uppercase focus:border-[#14533c] focus:bg-white focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-[#635d55]">Asset Type</span>
                  <select
                    value={formType}
                    onChange={(e) => setFormType(e.target.value as SecurityType)}
                    className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 text-xs focus:border-[#14533c] focus:bg-white focus:outline-none"
                  >
                    {SECURITY_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block font-medium text-[#635d55]">Company / Fund Name</span>
                <input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Vanguard S&P 500 ETF"
                  className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 text-xs focus:border-[#14533c] focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block font-medium text-[#635d55]">Brokerage Account</span>
                <input
                  value={formAccount}
                  onChange={(e) => setFormAccount(e.target.value)}
                  placeholder="Robinhood"
                  className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 text-xs focus:border-[#14533c] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-3 gap-3">
                <label className="block">
                  <span className="mb-1 block font-medium text-[#635d55]">Shares *</span>
                  <input
                    required
                    type="number"
                    step="any"
                    min="0"
                    value={formQty}
                    onChange={(e) => setFormQty(e.target.value)}
                    placeholder="10"
                    className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 font-mono text-xs focus:border-[#14533c] focus:bg-white focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-[#635d55]">Price ($) *</span>
                  <input
                    required
                    type="number"
                    step="any"
                    min="0"
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    placeholder="520.00"
                    className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 font-mono text-xs focus:border-[#14533c] focus:bg-white focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-medium text-[#635d55]">Total Cost ($)</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={formCostBasis}
                    onChange={(e) => setFormCostBasis(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 font-mono text-xs focus:border-[#14533c] focus:bg-white focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-[#e4e1da] px-4 py-2 text-xs font-medium text-[#635d55] hover:bg-[#f7f6f2]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#14533c] px-4 py-2 text-xs font-medium text-white hover:bg-[#0f3f2d] disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save Holding"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
