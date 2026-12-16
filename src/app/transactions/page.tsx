"use client";

import React, { Suspense, useMemo, useState } from"react";
import Link from"next/link";
import { useSearchParams } from"next/navigation";
import {
  Search,
  Split,
  Tag,
  X,
  Plus,
  Trash2,
  Check,
  Upload,
  Download,
  Repeat,
  AlertCircle,
} from"lucide-react";
import { useFinance } from"@/components/FinanceProvider";
import {
  computeCategoryComparisons,
  computeSpendingBreakdown,
  computeTopMerchants,
  extractRulePattern,
  filterTransactions,
} from"@/lib/spending-engine";
import { detectRecurringCharges } from"@/lib/recurring-engine";
import { fmtCurrency, fmtCurrencyExact, transactionsToCsv } from"@/lib/format";
import { Transaction, TransactionSplit } from"@/lib/types";
import { CsvImportModal } from"@/components/CsvImportModal";
import { CategoryPieChart } from "@/components/Charts";
import {
  predictCategoryFromModel,
  trainCategoryClassifier,
} from "@/lib/category-model";

function TransactionsContent() {
  const searchParams = useSearchParams();
  const initialCategory = searchParams.get("category") ?? "all";
  const initialMerchant = searchParams.get("merchant") ?? "";
  const initialTypeParam = searchParams.get("type");
  const initialType:"all" | "expense" | "income" | "payment" | "transfer" =
    initialTypeParam === "expense" ||
    initialTypeParam === "income" ||
    initialTypeParam === "payment" ||
    initialTypeParam === "transfer"
      ? initialTypeParam
      : "all";
  const dateParam = searchParams.get("date");

  const {
    state,
    loading,
    saving,
    dateBounds,
    todayIso,
    refDate,
    recategorizeTransaction,
    splitTransaction,
    deleteCategoryRule,
    dismissAlert,
  } = useFinance();

  const [merchantQuery, setMerchantQuery] = useState(initialMerchant);
  const [accountFilter, setAccountFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState(initialCategory);
  const [typeFilter, setTypeFilter] = useState<"all" | "expense" | "income" | "payment" | "transfer">(
    initialType
  );
  const [dateFilter, setDateFilter] = useState(dateParam ?? "");
  const [minAmt, setMinAmt] = useState("");
  const [maxAmt, setMaxAmt] = useState("");

  const [editingRuleTx, setEditingRuleTx] = useState<Transaction | null>(null);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [rulePattern, setRulePattern] = useState("");
  const [modelSuggestion, setModelSuggestion] = useState<{
    category: string;
    confidence: number;
    signals: string[];
  } | null>(null);

  const [splittingTx, setSplittingTx] = useState<Transaction | null>(null);
  const [splitRows, setSplitRows] = useState<TransactionSplit[]>([]);
  const [showRulesDrawer, setShowRulesDrawer] = useState(false);
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [viewMode, setViewMode] = useState<"ledger" | "recurring">("ledger");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const allCategories = useMemo(() => {
    if (!state) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const b of state.budgets) {
      const cat = b.category.trim();
      if (cat && !seen.has(cat)) {
        seen.add(cat);
        list.push(cat);
      }
    }
    return list;
  }, [state]);

  const allAccounts = useMemo(() => {
    if (!state) return [];
    const set = new Set<string>();
    for (const a of state.bankAccounts) set.add(a.name);
    for (const c of state.creditCards) set.add(c.name);
    for (const t of state.transactions) set.add(t.accountName);
    return Array.from(set).sort();
  }, [state]);

  const breakdown = useMemo(() => {
    if (!state) return { totalSpent: 0, items: [] };
    return computeSpendingBreakdown(state.transactions, dateBounds, allCategories);
  }, [state, dateBounds, allCategories]);

  const topMerchants = useMemo(() => {
    if (!state) return [];
    return computeTopMerchants(state.transactions, dateBounds, 8);
  }, [state, dateBounds]);

  const comparisons = useMemo(() => {
    if (!state) return [];
    return computeCategoryComparisons(state.transactions, refDate, {
      includePayments: true,
      allowedCategories: allCategories,
    });
  }, [state, refDate, allCategories]);

  const recurring = useMemo(() => {
    if (!state) return { totalMonthly: 0, totalAnnual: 0, items: [], flags: [] };
    const raw = detectRecurringCharges(state.transactions, refDate);
    const dismissed = new Set(state.dismissedAlertIds ?? []);
    return {
      ...raw,
      flags: raw.flags.filter((f) => !dismissed.has(f.id)),
    };
  }, [state, refDate]);

  const classifier = useMemo(() => {
    if (!state) return null;
    return trainCategoryClassifier(state.transactions, state.categoryRules);
  }, [state]);

  const filtered = useMemo(() => {
    if (!state) return [];
    const parsedMin = minAmt.trim() !== "" ? Number.parseFloat(minAmt) : null;
    const parsedMax = maxAmt.trim() !== "" ? Number.parseFloat(maxAmt) : null;
    const matchedCard =
      accountFilter !== "all"
        ? state.creditCards.find((c) => c.name === accountFilter) ?? null
        : null;
    const matchedBank =
      accountFilter !== "all"
        ? state.bankAccounts.find((b) => b.name === accountFilter) ?? null
        : null;
    return filterTransactions(state.transactions, {
      startDate: dateFilter || dateBounds.startDate,
      endDate: dateFilter || dateBounds.endDate,
      accountName: accountFilter,
      cardId: matchedCard?.id ?? null,
      accountId: matchedBank?.id ?? null,
      category: categoryFilter,
      type: typeFilter,
      minAmount: Number.isNaN(parsedMin) ? null : parsedMin,
      maxAmount: Number.isNaN(parsedMax) ? null : parsedMax,
      merchantQuery,
    });
  }, [
    state,
    dateBounds,
    dateFilter,
    accountFilter,
    categoryFilter,
    typeFilter,
    minAmt,
    maxAmt,
    merchantQuery,
  ]);

  if (loading || !state) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
        <div className="h-64 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
      </div>
    );
  }

  const uncategorizedCount = state.transactions.filter(
    (t) =>
      t.type === "expense" &&
      t.date >= dateBounds.startDate &&
      t.date <= dateBounds.endDate &&
      (t.category === "Uncategorized" || t.category === "Other")
  ).length;

  const hasActiveFilter =
    accountFilter !== "all" ||
    categoryFilter !== "all" ||
    typeFilter !== "all" ||
    dateFilter !== "" ||
    minAmt !== "" ||
    maxAmt !== "" ||
    merchantQuery.trim() !== "";

  const clearFilters = () => {
    setAccountFilter("all");
    setCategoryFilter("all");
    setTypeFilter("all");
    setDateFilter("");
    setMinAmt("");
    setMaxAmt("");
    setMerchantQuery("");
    setPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStartIdx = (safePage - 1) * pageSize;
  const paginated = filtered.slice(pageStartIdx, pageStartIdx + pageSize);

  const openRecategorize = (tx: Transaction) => {
    setEditingRuleTx(tx);
    setRulePattern(extractRulePattern(tx.merchant));
    const pred = classifier
      ? predictCategoryFromModel(classifier, {
          merchant: tx.merchant,
          amount: tx.amount,
          accountName: tx.accountName,
        })
      : null;

    const isUncat = !allCategories.includes(tx.category) && tx.category !== "Transfer" && tx.category !== "Income";
    if (pred && pred.hasMerchantMatch && pred.confidence >= 0.35 && allCategories.includes(pred.category)) {
      setModelSuggestion({
        category: pred.category,
        confidence: pred.confidence,
        signals: pred.matchedSignals,
      });
      setSelectedCategory(isUncat ? pred.category : tx.category);
    } else {
      setModelSuggestion(null);
      setSelectedCategory(
        allCategories.includes(tx.category) || tx.category === "Transfer" || tx.category === "Income"
          ? tx.category
          : (allCategories[0] ?? "Transfer")
      );
    }
  };

  const handleRecategorize = async (saveRule: boolean) => {
    if (!editingRuleTx || !selectedCategory) return;
    await recategorizeTransaction(
      editingRuleTx.id,
      selectedCategory,
      saveRule ? rulePattern : null
    );
    setEditingRuleTx(null);
  };

  const openSplitModal = (tx: Transaction) => {
    setSplittingTx(tx);
    if (tx.splits && tx.splits.length >= 2) {
      setSplitRows(tx.splits.map((s) => ({ ...s })));
    } else {
      const half = Math.round((tx.amount / 2) * 100) / 100;
      const rest = Math.round((tx.amount - half) * 100) / 100;
      const firstCat = allCategories.includes(tx.category)
        ? tx.category
        : (allCategories[0] ?? "");
      const secondCat =
        allCategories.find((c) => c !== firstCat) ?? firstCat;
      setSplitRows([
        { category: firstCat, amount: half },
        { category: secondCat, amount: rest },
      ]);
    }
  };

  const splitSum = splitRows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0);
  const splitRemaining = splittingTx
    ? Math.round((splittingTx.amount - splitSum) * 100) / 100
    : 0;

  const handleSaveSplit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!splittingTx || Math.abs(splitRemaining) > 0.02) return;
    await splitTransaction(splittingTx.id, splitRows);
    setSplittingTx(null);
  };


  const handleExportCsv = () => {
    const csv = transactionsToCsv(filtered);
    const blob = new Blob([csv], { type:"text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `transactions-${todayIso}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header + Key Number */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[#6d6a64]">
            Spending — {dateBounds.label}
          </p>
          <div className="mt-1 flex flex-wrap items-baseline gap-3">
            <h1 className="text-3xl font-bold tracking-tight text-[#171614] tabular-nums">
              {fmtCurrencyExact(breakdown.totalSpent)}
            </h1>
            <span className="text-xs text-[#6d6a64] tabular-nums">
              across {breakdown.items.reduce((s, i) => s + i.txCount, 0)} expense entries
            </span>
            {uncategorizedCount > 0 && (
              <button
                onClick={() => {
                  setCategoryFilter("Uncategorized");
                  setTypeFilter("expense");
                }}
                className="rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 hover:bg-red-100"
              >
                {uncategorizedCount} uncategorized
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[#e4e1da] bg-white p-0.5 text-xs">
            <button
              onClick={() => setViewMode("ledger")}
              className={`rounded-md px-2.5 py-1 font-medium ${
                viewMode === "ledger"
                  ? "bg-[#14533c] text-white"
                  : "text-[#5b5853]"
              }`}
            >
              Spending &amp; Ledger
            </button>
            <button
              onClick={() => setViewMode("recurring")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                viewMode === "recurring"
                  ? "bg-[#14533c] text-white"
                  : "text-[#5b5853]"
              }`}
            >
              <Repeat className="h-3 w-3" />
              Recurring ({recurring.items.length})
            </button>
          </div>

          <button
            onClick={() => setShowRulesDrawer((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e4e1da] bg-white px-3 py-1.5 text-xs font-medium text-[#4a4843] hover:bg-[#faf9f6]"
          >
            <Tag className="h-3.5 w-3.5" />
            Rules ({state.categoryRules.length})
          </button>
          <button
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e4e1da] bg-white px-3 py-1.5 text-xs font-medium text-[#4a4843] hover:bg-[#faf9f6] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            onClick={() => setShowCsvModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e4e1da] bg-white px-3 py-1.5 text-xs font-medium text-[#4a4843] hover:bg-[#faf9f6]"
          >
            <Upload className="h-3.5 w-3.5" />
            Import CSV
          </button>
        </div>
      </div>

      {/* Saved Rules Drawer */}
      {showRulesDrawer && (
        <div className="rounded-xl border border-[#e4e1da] bg-white p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#171614]">
              Saved Auto-Categorization Rules
            </h2>
            <button
              onClick={() => setShowRulesDrawer(false)}
              className="rounded p-1 text-[#8f8c85] hover:bg-[#f2efe8]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {state.categoryRules.length === 0 ? (
            <p className="mt-2 text-xs text-[#6d6a64]">
              No saved rules yet. Click any transaction&apos;s category below and choose &ldquo;Always mark as...&rdquo; to create a rule.
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {state.categoryRules.map((rule) => (
                <div
                  key={rule.id}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-2.5 py-1 text-xs"
                >
                  <span className="font-mono text-[#4a4843]">
                    {rule.merchantPattern}
                  </span>
                  <span className="text-[#8f8c85]">→</span>
                  <span className="font-medium text-[#171614]">
                    {rule.category}
                  </span>
                  <button
                    onClick={() => deleteCategoryRule(rule.id)}
                    className="text-[#8f8c85] hover:text-red-600"
                    title="Delete rule"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {classifier && (
            <p className="mt-3 border-t border-[#eeebe4] pt-2.5 text-[11px] text-[#6d6a64]">
              Categorization model trained on{" "}
              <span className="font-mono font-semibold text-[#171614] tabular-nums">
                {classifier.totalSamples}
              </span>{" "}
              labeled transactions across{" "}
              <span className="font-mono font-semibold text-[#171614] tabular-nums">
                {classifier.categories.length}
              </span>{" "}
              categories — updates automatically each time you categorize.
            </p>
          )}
        </div>
      )}

      {viewMode === "recurring" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6d6a64]">
                  Detected Recurring &amp; Subscriptions
                </p>
                <div className="mt-1 flex flex-wrap items-baseline gap-3">
                  <span className="font-mono text-2xl font-bold text-[#171614] tabular-nums">
                    {fmtCurrencyExact(recurring.totalMonthly)}/mo
                  </span>
                  <span className="font-mono text-sm text-[#6d6a64] tabular-nums">
                    {fmtCurrency(recurring.totalAnnual)}/yr
                  </span>
                </div>
              </div>
              <span className="text-xs text-[#6d6a64] tabular-nums">
                {recurring.flags.length} flag{recurring.flags.length === 1 ? "" : "s"} detected
              </span>
            </div>

            {recurring.flags.length > 0 && (
              <div className="mt-4 space-y-2 border-t border-[#eeebe4] pt-4">
                {recurring.flags.map((flag) => (
                  <div
                    key={flag.id}
                    className="flex w-full items-start justify-between gap-2.5 rounded-lg border border-red-200 bg-red-50/70 p-3 text-left text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setMerchantQuery(flag.merchantKey);
                        setViewMode("ledger");
                      }}
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left hover:opacity-80"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                      <div className="min-w-0">
                        <p className="font-semibold text-red-900">{flag.title}</p>
                        <p className="text-red-700">{flag.detail}</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => dismissAlert(flag.id)}
                      className="shrink-0 rounded p-1 text-red-500 hover:bg-red-100 hover:text-red-800"
                      title="Delete alert"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
            {recurring.items.length === 0 ? (
              <p className="text-sm text-[#6d6a64]">
                No recurring charges detected yet. Sync at least 2 months of bank/card transactions to auto-detect bills and subscriptions.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e4e1da] text-[#6d6a64]">
                    <tr>
                      <th className="pb-2 font-medium">Merchant</th>
                      <th className="pb-2 font-medium">Cadence</th>
                      <th className="pb-2 font-medium">Last Charge</th>
                      <th className="pb-2 font-medium">Next Est.</th>
                      <th className="pb-2 text-right font-medium">Monthly</th>
                      <th className="pb-2 text-right font-medium">Annual</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eeebe4]">
                    {recurring.items.map((it) => (
                      <tr
                        key={it.merchantKey}
                        onClick={() => {
                          setMerchantQuery(it.merchantKey);
                          setViewMode("ledger");
                        }}
                        className="cursor-pointer hover:bg-[#f7f6f2]"
                      >
                        <td className="py-2.5 pr-2">
                          <span className="font-medium text-[#171614]">
                            {it.displayName}
                          </span>
                          {it.priceIncrease && (
                            <span className="ml-2 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-red-700">
                              +{it.priceIncreasePct?.toFixed(0)}%
                            </span>
                          )}
                          <p className="text-[11px] text-[#8f8c85]">{it.category}</p>
                        </td>
                        <td className="py-2.5 capitalize text-[#5b5853]">
                          {it.cadence}
                        </td>
                        <td className="py-2.5 font-mono text-[#6d6a64] tabular-nums">
                          {it.lastDate}
                        </td>
                        <td className="py-2.5 font-mono text-[#6d6a64] tabular-nums">
                          {it.nextExpectedDate}
                        </td>
                        <td className="py-2.5 text-right font-mono font-semibold tabular-nums">
                          {fmtCurrencyExact(it.monthlyEquivalent)}
                        </td>
                        <td className="py-2.5 text-right font-mono text-[#6d6a64] tabular-nums">
                          {fmtCurrency(it.annualEquivalent)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {viewMode === "ledger" && (
        <>
      {/* Primary Chart: Clickable Category Breakdown */}
      <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#171614]">
              Spending by Category
            </h2>
            <p className="text-xs text-[#6d6a64]">
              Click any slice or category to filter transactions below.
            </p>
          </div>
          {categoryFilter !== "all" && (
            <button
              onClick={() => setCategoryFilter("all")}
              className="text-xs font-medium text-[#14533c] underline hover:text-[#114431]"
            >
              Show all categories
            </button>
          )}
        </div>

        {breakdown.items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#dedad1] p-6 text-center text-xs text-[#6d6a64]">
            No expenses in {dateBounds.label}.{""}
            <Link href="/connect" className="font-medium text-[#14533c] underline">
              Connect a bank account
            </Link>{""}
            or adjust the time range above.
          </div>
        ) : (
          <CategoryPieChart
            items={breakdown.items}
            selectedCategory={categoryFilter === "all" ? undefined : categoryFilter}
            onSelectCategory={(cat) => {
              setCategoryFilter(categoryFilter === cat ? "all" : cat);
              setPage(1);
            }}
          />
        )}
      </div>

      {/* Top Merchants + MoM / 3-Month Avg Comparison */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Top Merchants */}
        <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-5">
          <h2 className="text-sm font-semibold text-[#171614]">
            Top Merchants ({dateBounds.label})
          </h2>
          {topMerchants.length === 0 ? (
            <p className="mt-3 text-xs text-[#6d6a64]">
              No merchant spend in this period.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e4e1da] text-[#6d6a64]">
                  <tr>
                    <th className="pb-2 font-medium">Merchant</th>
                    <th className="pb-2 text-right font-medium">Tx</th>
                    <th className="pb-2 text-right font-medium">Spent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eeebe4]">
                  {topMerchants.map((m) => (
                    <tr
                      key={m.merchantKey}
                      onClick={() => {
                        setMerchantQuery(m.merchantKey);
                        setPage(1);
                      }}
                      className="cursor-pointer hover:bg-[#f7f6f2]"
                    >
                      <td className="py-2 pr-2">
                        <p className="font-medium text-[#171614]">
                          {m.displayName}
                        </p>
                        <p className="text-[11px] text-[#8f8c85]">{m.primaryCategory}</p>
                      </td>
                      <td className="py-2 text-right font-mono text-[#6d6a64] tabular-nums">
                        {m.txCount}
                      </td>
                      <td className="py-2 text-right font-mono font-semibold text-[#171614] tabular-nums">
                        {fmtCurrencyExact(m.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Month-over-Month & 3-Month Avg Comparison */}
        <div className="rounded-xl border border-[#e4e1da] bg-white p-5 xl:col-span-7">
          <h2 className="text-sm font-semibold text-[#171614]">
            Category Comparison (This Month vs. Last Month &amp; 3-Mo Avg)
          </h2>
          {comparisons.length === 0 ? (
            <p className="mt-3 text-xs text-[#6d6a64]">
              Comparison appears once expense transactions exist across current or recent months.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e4e1da] text-[#6d6a64]">
                  <tr>
                    <th className="pb-2 font-medium">Category</th>
                    <th className="pb-2 text-right font-medium">This Mo</th>
                    <th className="pb-2 text-right font-medium">Last Mo</th>
                    <th className="pb-2 text-right font-medium">3-Mo Avg</th>
                    <th className="pb-2 text-right font-medium">vs 3-Mo Avg</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eeebe4]">
                  {comparisons.map((c) => {
                    const overAvg = c.vsThreeMonthAvgPct !== null && c.vsThreeMonthAvgPct > 15;
                    const underAvg = c.vsThreeMonthAvgPct !== null && c.vsThreeMonthAvgPct < -5;
                    return (
                      <tr
                        key={c.category}
                        onClick={() => {
                          setCategoryFilter(c.category);
                          setPage(1);
                        }}
                        className="cursor-pointer hover:bg-[#f7f6f2]"
                      >
                        <td className="py-2 font-medium text-[#171614]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{c.category}</span>
                            {c.isPayment && (
                              <span className="rounded border border-[#14533c]/30 bg-[#eef5f1] px-1.5 py-0.5 text-[10px] font-medium text-[#14533c]">
                                Payment
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 text-right font-mono font-semibold tabular-nums">
                          {fmtCurrency(c.currentMonth)}
                        </td>
                        <td className="py-2 text-right font-mono text-[#6d6a64] tabular-nums">
                          {fmtCurrency(c.lastMonth)}
                        </td>
                        <td className="py-2 text-right font-mono text-[#6d6a64] tabular-nums">
                          {fmtCurrency(c.threeMonthAvg)}
                        </td>
                        <td
                          className={`py-2 text-right font-mono font-medium tabular-nums ${
                            overAvg
                              ? "text-red-700"
                              : underAvg
                              ? "text-emerald-700"
                              : "text-[#6d6a64]"
                          }`}
                        >
                          {c.vsThreeMonthAvgPct === null
                            ? "—"
                            : `${c.vsThreeMonthAvgPct > 0 ? "+" : ""}${c.vsThreeMonthAvgPct.toFixed(0)}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Filters + Transactions Table */}
      <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8f8c85]" />
            <input
              type="text"
              placeholder="Search merchant, category, notes..."
              value={merchantQuery}
              onChange={(e) => {
                setMerchantQuery(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#dedad1] bg-[#faf9f6] py-1.5 pl-8 pr-3 text-xs focus:border-[#14533c] focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={accountFilter}
            onChange={(e) => {
              setAccountFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[#dedad1] bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">All accounts</option>
            {allAccounts.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[#dedad1] bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">All categories</option>
            {allCategories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as "all" | "expense" | "income" | "payment" | "transfer");
              setPage(1);
            }}
            className="rounded-lg border border-[#dedad1] bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="all">All types</option>
            <option value="expense">Expenses</option>
            <option value="income">Income</option>
            <option value="payment">Payments</option>
            <option value="transfer">Transfers</option>
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="number"
              placeholder="Min $"
              value={minAmt}
              onChange={(e) => {
                setMinAmt(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#dedad1] bg-[#faf9f6] px-2 py-1.5 font-mono text-xs tabular-nums"
            />
            <input
              type="number"
              placeholder="Max $"
              value={maxAmt}
              onChange={(e) => {
                setMaxAmt(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-[#dedad1] bg-[#faf9f6] px-2 py-1.5 font-mono text-xs tabular-nums"
            />
          </div>
        </div>

        {hasActiveFilter && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#eeebe4] pt-2.5 text-xs">
            <span className="text-[#6d6a64]">
              Showing {filtered.length} matching transaction{filtered.length === 1 ? "" : "s"}
            </span>
            <button
              onClick={clearFilters}
              className="font-medium text-[#4a4843] underline hover:text-[#171614]"
            >
              Clear filters
            </button>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="mt-5 rounded-lg border border-dashed border-[#e4e1da] p-8 text-center text-sm text-[#6d6a64]">
            {hasActiveFilter ? (
              <>
                No transactions match your filters.{" "}
                <button
                  onClick={clearFilters}
                  className="font-medium text-[#171614] underline"
                >
                  Clear filters
                </button>
              </>
            ) : (
              <>
                No transactions in {dateBounds.label}.{" "}
                <Link
                  href="/connect"
                  className="font-medium text-[#171614] underline"
                >
                  Connect an account
                </Link>{" "}
                or import a CSV statement.
              </>
            )}
          </div>
        ) : (
          <>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e4e1da] text-xs text-[#6d6a64]">
                <tr>
                  <th className="pb-2.5 font-medium">Date</th>
                  <th className="pb-2.5 font-medium">Merchant</th>
                  <th className="pb-2.5 font-medium">Account</th>
                  <th className="pb-2.5 font-medium">Category</th>
                  <th className="pb-2.5 text-right font-medium">Amount</th>
                  <th className="pb-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eeebe4]">
                {paginated.map((tx) => {
                  const isUncat =
                    tx.type === "expense" &&
                    (tx.category === "Uncategorized" || tx.category === "Other");
                  const hasSplits = Boolean(tx.splits && tx.splits.length > 1);
                  return (
                    <tr key={tx.id} className="hover:bg-[#faf9f6]">
                      <td className="py-2.5 pr-3 font-mono text-xs text-[#6d6a64] tabular-nums">
                        {tx.date}
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-[#171614]">
                          {tx.merchant}
                        </p>
                        {hasSplits && tx.splits && (
                          <p className="text-[11px] text-[#6d6a64]">
                            Split:{" "}
                            {tx.splits
                              .map((s) => `${s.category} (${fmtCurrencyExact(s.amount)})`)
                              .join(" • ")}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-[#6d6a64]">
                        {tx.accountName}
                      </td>
                      <td className="py-2.5 pr-3">
                        <button
                          onClick={() => openRecategorize(tx)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${
                            isUncat
                              ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                              : tx.type === "transfer"
                              ? "border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200"
                              : "border-[#e4e1da] bg-[#faf9f6] text-[#4a4843] hover:bg-[#f2efe8]"
                          }`}
                          title="Click to recategorize or save rule"
                        >
                          {hasSplits ? "Split" : tx.category}
                        </button>
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono font-semibold tabular-nums ${
                          tx.type === "income"
                            ? "text-emerald-600"
                            : tx.type === "transfer"
                            ? "text-slate-500"
                            : "text-[#171614]"
                        }`}
                      >
                        {tx.type === "income" ? "+" : tx.type === "transfer" ? "↔ " : "-"}
                        {fmtCurrencyExact(tx.amount)}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        {tx.type === "expense" && (
                          <button
                            onClick={() => openSplitModal(tx)}
                            className="inline-flex items-center gap-1 rounded border border-[#e4e1da] px-2 py-1 text-[11px] font-medium text-[#5b5853] hover:bg-[#f2efe8]"
                            title="Split across categories"
                          >
                            <Split className="h-3 w-3" />
                            Split
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#eeebe4] pt-3 text-xs text-[#6d6a64]">
            <div className="flex items-center gap-3">
              <span className="font-mono tabular-nums">
                Showing {pageStartIdx + 1}–{Math.min(pageStartIdx + pageSize, filtered.length)} of{" "}
                {filtered.length}
              </span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                aria-label="Rows per page"
                className="rounded-md border border-[#dedad1] bg-white px-2 py-1 text-xs text-[#171614]"
              >
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage(1)}
                className="rounded-md border border-[#e4e1da] px-2 py-1 font-medium text-[#4a4843] hover:bg-[#faf9f6] disabled:opacity-40"
              >
                First
              </button>
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-md border border-[#e4e1da] px-2.5 py-1 font-medium text-[#4a4843] hover:bg-[#faf9f6] disabled:opacity-40"
              >
                Prev
              </button>
              <span className="px-2 font-mono tabular-nums text-[#171614]">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-md border border-[#e4e1da] px-2.5 py-1 font-medium text-[#4a4843] hover:bg-[#faf9f6] disabled:opacity-40"
              >
                Next
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage(totalPages)}
                className="rounded-md border border-[#e4e1da] px-2 py-1 font-medium text-[#4a4843] hover:bg-[#faf9f6] disabled:opacity-40"
              >
                Last
              </button>
            </div>
          </div>
          </>
        )}
      </div>
        </>
      )}

      {/* Recategorize + Save Rule Modal */}
      {editingRuleTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#e4e1da] bg-white p-5 shadow-lg">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#171614]">
                  Categorize Transaction
                </h3>
                <p className="mt-0.5 text-xs text-[#6d6a64]">
                  {editingRuleTx.merchant} • {fmtCurrencyExact(editingRuleTx.amount)}
                </p>
              </div>
              <button
                onClick={() => setEditingRuleTx(null)}
                className="rounded p-1 text-[#8f8c85] hover:bg-[#f7f6f2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {modelSuggestion && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-3 py-2 text-xs">
                  <span className="text-[#5b5853]">
                    Suggested from history:{" "}
                    <strong className="text-[#14533c]">{modelSuggestion.category}</strong>{" "}
                    <span className="font-mono text-[11px] text-[#8f8c85]">
                      ({Math.round(modelSuggestion.confidence * 100)}%)
                    </span>
                  </span>
                  {selectedCategory !== modelSuggestion.category && (
                    <button
                      type="button"
                      onClick={() => setSelectedCategory(modelSuggestion.category)}
                      className="shrink-0 font-medium text-[#14533c] underline"
                    >
                      Use
                    </button>
                  )}
                </div>
              )}

              <label className="block text-xs font-medium text-[#5b5853]">
                Category
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#dedad1] bg-white px-3 py-2 text-sm"
                >
                  {allCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  {!allCategories.includes("Transfer") && (
                    <option value="Transfer">Transfer (Internal Move)</option>
                  )}
                  {!allCategories.includes("Income") && (
                    <option value="Income">Income</option>
                  )}
                </select>
              </label>

              <label className="block text-xs font-medium text-[#5b5853]">
                Merchant Rule Keyword (optional)
                <input
                  type="text"
                  value={rulePattern}
                  onChange={(e) => setRulePattern(e.target.value)}
                  placeholder="e.g. shell"
                  className="mt-1 w-full rounded-lg border border-[#dedad1] bg-[#faf9f6] px-3 py-2 font-mono text-xs"
                />
              </label>
            </div>

            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                disabled={saving || !rulePattern.trim()}
                onClick={() => handleRecategorize(true)}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#14533c] px-3 py-2 text-xs font-medium text-white hover:bg-[#114431] disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" />
                Always mark &ldquo;{rulePattern}&rdquo; as {selectedCategory}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleRecategorize(false)}
                className="w-full rounded-lg border border-[#dedad1] px-3 py-2 text-xs font-medium text-[#4a4843] hover:bg-[#f7f6f2]"
              >
                Update this transaction only
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Split Transaction Modal */}
      {splittingTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSaveSplit}
            className="w-full max-w-md rounded-xl border border-[#e4e1da] bg-white p-5 shadow-lg"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#171614]">
                  Split Transaction
                </h3>
                <p className="mt-0.5 text-xs text-[#6d6a64]">
                  {splittingTx.merchant} • Total {fmtCurrencyExact(splittingTx.amount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSplittingTx(null)}
                className="rounded p-1 text-[#8f8c85] hover:bg-[#f7f6f2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              {splitRows.map((row, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={row.category}
                    onChange={(e) => {
                      const next = [...splitRows];
                      next[idx] = { ...row, category: e.target.value };
                      setSplitRows(next);
                    }}
                    className="flex-1 rounded-lg border border-[#dedad1] bg-white px-2.5 py-1.5 text-xs"
                  >
                    {allCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={row.amount}
                    onChange={(e) => {
                      const next = [...splitRows];
                      next[idx] = { ...row, amount: Number(e.target.value) };
                      setSplitRows(next);
                    }}
                    className="w-24 rounded-lg border border-[#dedad1] bg-[#faf9f6] px-2.5 py-1.5 text-right font-mono text-xs tabular-nums"
                  />
                  {splitRows.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setSplitRows(splitRows.filter((_, i) => i !== idx))}
                      className="text-[#8f8c85] hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}

              <button
                type="button"
                onClick={() =>
                  setSplitRows([
                    ...splitRows,
                    { category: allCategories[0] ?? "", amount: Math.max(0, splitRemaining) },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#14533c] hover:text-[#114431]"
              >
                <Plus className="h-3.5 w-3.5" /> Add split line
              </button>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[#eeebe4] pt-3 text-xs">
              <span>Remaining to allocate:</span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  Math.abs(splitRemaining) <= 0.02
                    ? "text-emerald-700"
                    : "text-red-700"
                }`}
              >
                {fmtCurrencyExact(splitRemaining)}
              </span>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSplittingTx(null)}
                className="rounded-lg border border-[#dedad1] px-3 py-1.5 text-xs font-medium text-[#5b5853]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || Math.abs(splitRemaining) > 0.02}
                className="rounded-lg bg-[#14533c] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
              >
                Save Split
              </button>
            </div>
          </form>
        </div>
      )}

      <CsvImportModal
        open={showCsvModal}
        onClose={() => setShowCsvModal(false)}
        targetLabel={state.bankAccounts[0]?.name ?? "Primary Checking"}
        accountId={state.bankAccounts[0]?.id ?? null}
      />
    </div>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-28 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
          <div className="h-64 animate-pulse rounded-xl border border-[#e4e1da] bg-white" />
        </div>
      }
    >
      <TransactionsContent />
    </Suspense>
  );
}
