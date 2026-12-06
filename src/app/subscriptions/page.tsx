"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";
import { MerchantLogo } from "@/components/MerchantLogo";
import { fmtCurrency, fmtCurrencyExact } from "@/lib/format";
import {
  computeSubscriptionsSummary,
  SUBSCRIPTION_GROUPS,
  SubscriptionGroup,
  SubscriptionItem,
} from "@/lib/subscriptions-engine";

type FilterTab = "all" | "verified" | "likely" | "due_soon" | "hikes";

export default function SubscriptionsPage() {
  const {
    state,
    loading,
    saving,
    refDate,
    saveSubscription,
    deleteSubscription,
    restoreSubscriptions,
    dismissAlert,
    restoreAlerts,
  } = useFinance();

  const [tab, setTab] = useState<FilterTab>("all");
  const [groupFilter, setGroupFilter] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState("");

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingManualId, setEditingManualId] = useState<string | null>(null);
  const [replacesMerchantKey, setReplacesMerchantKey] = useState<string | null>(null);
  const [formName, setFormName] = useState("");
  const [formAmount, setFormAmount] = useState("");
  const [formCadence, setFormCadence] = useState<"weekly" | "monthly" | "annual">("monthly");
  const [formGroup, setFormGroup] = useState<SubscriptionGroup>("Streaming & Media");
  const [formAccount, setFormAccount] = useState("");
  const [formNextDate, setFormNextDate] = useState("");
  const [formDomain, setFormDomain] = useState("");

  const summary = useMemo(
    () => (state ? computeSubscriptionsSummary(state, refDate) : null),
    [state, refDate]
  );

  const accountChoices = useMemo(() => {
    if (!state) return [];
    const names = [
      ...state.creditCards.map((c) => c.name),
      ...state.bankAccounts.map((a) => a.name),
    ].filter(Boolean);
    return Array.from(new Set(names));
  }, [state]);

  const filteredItems = useMemo(() => {
    if (!summary) return [];
    const q = searchQuery.trim().toLowerCase();
    return summary.items.filter((item) => {
      if (tab === "verified" && item.confidence !== "verified" && item.confidence !== "manual") {
        return false;
      }
      if (tab === "likely" && item.confidence !== "likely") return false;
      if (tab === "due_soon" && item.daysUntilNext > 14) return false;
      if (tab === "hikes" && !item.priceIncrease) return false;
      if (groupFilter !== "All" && item.group !== groupFilter) return false;
      if (q) {
        const hay = `${item.displayName} ${item.rawMerchant} ${item.category} ${item.group} ${item.accountName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [summary, tab, groupFilter, searchQuery]);

  if (loading || !state || !summary) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-2xl border border-[#e4e1da] bg-white" />
        <div className="h-64 animate-pulse rounded-2xl border border-[#e4e1da] bg-white" />
      </div>
    );
  }

  const priceHikesCount = summary.items.filter((i) => i.priceIncrease).length;
  const hiddenCount = state.hiddenSubscriptionKeys?.length ?? 0;
  const dismissedAlertCount = state.dismissedAlertIds?.length ?? 0;

  const openAddModal = () => {
    setEditingManualId(null);
    setReplacesMerchantKey(null);
    setFormName("");
    setFormAmount("");
    setFormCadence("monthly");
    setFormGroup("Streaming & Media");
    setFormAccount(accountChoices[0] ?? "Chase Freedom Flex");
    setFormNextDate("");
    setFormDomain("");
    setModalOpen(true);
  };

  const openEditModal = (item: SubscriptionItem) => {
    setEditingManualId(item.manualId ?? null);
    setReplacesMerchantKey(item.source === "detected" ? item.merchantKey : null);
    setFormName(item.displayName);
    setFormAmount(String(item.latestAmount));
    setFormCadence(item.cadence);
    setFormGroup(item.group);
    setFormAccount(item.accountName);
    setFormNextDate(item.nextExpectedDate);
    setFormDomain(item.domain ?? "");
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number.parseFloat(formAmount);
    if (!formName.trim() || Number.isNaN(amt) || amt < 0) return;

    await saveSubscription({
      ...(editingManualId ? { id: editingManualId } : {}),
      ...(replacesMerchantKey ? { replacesMerchantKey } : {}),
      name: formName.trim(),
      amount: amt,
      cadence: formCadence,
      group: formGroup,
      accountName: formAccount.trim() || "Manual",
      nextDate: formNextDate || null,
      domain: formDomain.trim() || null,
    });
    setModalOpen(false);
  };

  const handleRemove = async (item: SubscriptionItem) => {
    if (item.source === "manual" && item.manualId) {
      await deleteSubscription({ id: item.manualId });
    } else {
      await deleteSubscription({ merchantKey: item.merchantKey });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-[11px] font-medium tracking-[0.14em] text-[#8c857b] uppercase">
            Recurring &amp; Subscriptions
          </p>
          <h1 className="mt-1 font-serif text-2xl font-normal tracking-tight text-[#181613] sm:text-3xl">
            Where Your Subscriptions Go
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/transactions"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4e1da] bg-white px-3.5 py-2 text-xs font-medium text-[#181613] transition hover:bg-[#f7f6f2]"
          >
            Open Full Ledger
            <ArrowUpRight className="h-3.5 w-3.5 text-[#635d55]" />
          </Link>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#14533c] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#0f3f2d]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Subscription
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#e4e1da] bg-white p-5">
          <p className="text-xs font-medium text-[#8c857b]">Monthly Run Rate</p>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#181613] tabular-nums">
            {fmtCurrencyExact(summary.totalMonthly)}
          </p>
          <p className="mt-1.5 text-xs text-[#635d55] tabular-nums">
            {fmtCurrency(summary.verifiedMonthly)} confirmed · {fmtCurrency(summary.likelyMonthly)} recent
          </p>
        </div>

        <div className="rounded-2xl border border-[#e4e1da] bg-white p-5">
          <p className="text-xs font-medium text-[#8c857b]">Annual Commitment</p>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#181613] tabular-nums">
            {fmtCurrency(summary.totalAnnual)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-[#635d55] tabular-nums">
            {summary.shareOfNetPayPct > 0
              ? `${summary.shareOfNetPayPct.toFixed(1)}% of est. monthly net pay`
              : "12-month projected cost"}
          </p>
        </div>

        <div className="rounded-2xl border border-[#e4e1da] bg-white p-5">
          <p className="text-xs font-medium text-[#8c857b]">Due Next 14 Days</p>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#14533c] tabular-nums">
            {fmtCurrencyExact(summary.dueNext14DaysAmount)}
          </p>
          <p className="mt-1.5 text-xs text-[#635d55] tabular-nums">
            {summary.dueNext14DaysCount} upcoming charge{summary.dueNext14DaysCount === 1 ? "" : "s"}
          </p>
        </div>

        <div className="rounded-2xl border border-[#e4e1da] bg-white p-5">
          <p className="text-xs font-medium text-[#8c857b]">Active Services</p>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#181613] tabular-nums">
            {summary.activeCount}
          </p>
          <p className="mt-1.5 text-xs text-[#635d55] tabular-nums">
            {summary.verifiedCount} confirmed · {summary.flags.length} alert{summary.flags.length === 1 ? "" : "s"}
          </p>
        </div>
      </div>

      {/* Price Hikes, Overlaps & Trial Alerts */}
      {summary.flags.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {summary.flags.map((flag) => (
            <div
              key={flag.id}
              className="flex items-start justify-between gap-2 rounded-2xl border border-[#c97a2b]/35 bg-[#fdf7ef] p-4"
            >
              <Link
                href={`/transactions?merchant=${encodeURIComponent(flag.merchantKey)}`}
                className="flex min-w-0 flex-1 items-start gap-3 transition hover:opacity-80"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#c97a2b]" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#181613]">{flag.title}</p>
                  <p className="mt-0.5 text-xs text-[#635d55]">{flag.detail}</p>
                </div>
              </Link>
              <button
                type="button"
                disabled={saving}
                onClick={() => dismissAlert(flag.id)}
                className="shrink-0 rounded-lg p-1 text-[#8c857b] transition hover:bg-[#f7e7d2] hover:text-[#b8473c]"
                title="Delete alert"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Full Subscription Directory */}
      <div className="rounded-2xl border border-[#e4e1da] bg-white p-5">
        <div className="mb-4 flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", `All (${summary.activeCount})`],
                ["verified", `Confirmed (${summary.verifiedCount})`],
                ["likely", `Recent (${summary.likelyCount})`],
                ["due_soon", `Due <= 14d (${summary.dueNext14DaysCount})`],
                ["hikes", `Price Hikes (${priceHikesCount})`],
              ] as Array<[FilterTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  tab === key
                    ? "bg-[#14533c] text-white"
                    : "border border-[#e4e1da] bg-[#f7f6f2] text-[#635d55] hover:text-[#181613]"
                }`}
              >
                {label}
              </button>
            ))}

            {hiddenCount > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => restoreSubscriptions()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#e4e1da] px-2.5 py-1.5 text-xs font-medium text-[#635d55] hover:bg-[#f7f6f2] hover:text-[#181613]"
                title="Restore auto-detected subscriptions you removed"
              >
                <RotateCcw className="h-3 w-3" />
                Restore {hiddenCount} removed
              </button>
            )}
            {dismissedAlertCount > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => restoreAlerts()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#e4e1da] px-2.5 py-1.5 text-xs font-medium text-[#635d55] hover:bg-[#f7f6f2] hover:text-[#181613]"
                title="Restore deleted alerts"
              >
                <RotateCcw className="h-3 w-3" />
                Restore alerts
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-2.5 py-1.5 text-xs text-[#181613] focus:border-[#14533c] focus:outline-none"
            >
              <option value="All">All Groups</option>
              {SUBSCRIPTION_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#8c857b]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search service or card..."
                className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] py-1.5 pr-3 pl-8 text-xs text-[#181613] placeholder-[#8c857b] focus:border-[#14533c] focus:bg-white focus:outline-none sm:w-52"
              />
            </div>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#e4e1da] px-6 py-10 text-center text-xs text-[#8c857b]">
            No subscriptions match the current filters. Click <strong>Add Subscription</strong> above to track a service manually.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-xl border border-[#e4e1da] bg-[#faf9f6] p-4 transition hover:border-[#c9c3b8] hover:bg-white"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <MerchantLogo
                        name={item.displayName}
                        domain={item.domain}
                        monogramBg={item.monogramBg}
                        monogramText={item.monogramText}
                        size="lg"
                      />
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-[#181613]">
                          {item.displayName}
                        </h3>
                        <p className="truncate text-[11px] text-[#635d55]">
                          {item.group} · {item.accountName}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <p className="text-sm font-bold text-[#181613]">
                        {fmtCurrencyExact(item.monthlyEquivalent)}
                        <span className="text-[11px] font-normal text-[#8c857b]">/mo</span>
                      </p>
                      <p className="text-[11px] text-[#635d55]">
                        {fmtCurrency(item.annualEquivalent)}/yr
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                    {item.confidence === "verified" ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#14533c]/25 bg-[#eef5f1] px-2 py-0.5 font-medium text-[#14533c]">
                        <CheckCircle2 className="h-3 w-3" />
                        Verified ({item.occurrences}x · {item.cadence})
                      </span>
                    ) : item.confidence === "manual" ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#14533c]/25 bg-[#eef5f1] px-2 py-0.5 font-medium text-[#14533c]">
                        Custom · <span className="capitalize">{item.cadence}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#e4e1da] bg-white px-2 py-0.5 font-medium text-[#635d55]">
                        Likely subscription (1 charge)
                      </span>
                    )}

                    {item.priceIncrease && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#b8473c]/30 bg-[#fdf2f0] px-2 py-0.5 font-mono font-medium text-[#b8473c]">
                        <TrendingUp className="h-3 w-3" />
                        +{fmtCurrencyExact(item.priceIncreaseAmount)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-[#eceae4] pt-2.5 text-[11px] text-[#635d55]">
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <CalendarClock className="h-3 w-3 text-[#8c857b]" />
                    Next: {item.nextExpectedDate} ({item.daysUntilNext}d)
                  </span>
                  <div className="flex items-center gap-1.5">
                    {item.source === "detected" && (
                      <Link
                        href={`/transactions?merchant=${encodeURIComponent(item.merchantKey)}`}
                        className="mr-1 inline-flex items-center gap-0.5 font-medium text-[#14533c] hover:underline"
                      >
                        Charges <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      disabled={saving}
                      className="rounded p-1 text-[#8c857b] hover:bg-[#f1efe9] hover:text-[#181613]"
                      title="Edit subscription"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(item)}
                      disabled={saving}
                      className="rounded p-1 text-[#8c857b] hover:bg-[#fef2f2] hover:text-[#b8473c]"
                      title={
                        item.source === "manual"
                          ? "Delete subscription"
                          : "Remove from subscriptions"
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Subscription Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#e4e1da] bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-serif text-lg text-[#181613]">
                {editingManualId || replacesMerchantKey
                  ? "Edit Subscription"
                  : "Add Subscription"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-[#8c857b] hover:bg-[#f7f6f2] hover:text-[#181613]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5 text-xs">
              <label className="block">
                <span className="mb-1 block font-medium text-[#635d55]">
                  Service Name *
                </span>
                <input
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Netflix, ChatGPT Plus, Planet Fitness..."
                  className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 text-xs text-[#181613] focus:border-[#14533c] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block font-medium text-[#635d55]">
                    Amount ($) *
                  </span>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    placeholder="15.99"
                    className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 font-mono text-xs text-[#181613] focus:border-[#14533c] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block font-medium text-[#635d55]">Cadence</span>
                  <select
                    value={formCadence}
                    onChange={(e) =>
                      setFormCadence(
                        e.target.value as "weekly" | "monthly" | "annual"
                      )
                    }
                    className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 text-xs text-[#181613] focus:border-[#14533c] focus:bg-white focus:outline-none"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="annual">Annual</option>
                    <option value="weekly">Weekly</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block font-medium text-[#635d55]">Group</span>
                  <select
                    value={formGroup}
                    onChange={(e) =>
                      setFormGroup(e.target.value as SubscriptionGroup)
                    }
                    className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 text-xs text-[#181613] focus:border-[#14533c] focus:bg-white focus:outline-none"
                  >
                    {SUBSCRIPTION_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block font-medium text-[#635d55]">
                    Next Billing Date
                  </span>
                  <input
                    type="date"
                    value={formNextDate}
                    onChange={(e) => setFormNextDate(e.target.value)}
                    className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 font-mono text-xs text-[#181613] focus:border-[#14533c] focus:bg-white focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block font-medium text-[#635d55]">
                    Card / Account
                  </span>
                  <input
                    list="sub-accounts-list"
                    value={formAccount}
                    onChange={(e) => setFormAccount(e.target.value)}
                    placeholder="Chase Freedom Flex"
                    className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 text-xs text-[#181613] focus:border-[#14533c] focus:bg-white focus:outline-none"
                  />
                  <datalist id="sub-accounts-list">
                    {accountChoices.map((a) => (
                      <option key={a} value={a} />
                    ))}
                  </datalist>
                </label>

                <label className="block">
                  <span className="mb-1 block font-medium text-[#635d55]">
                    Website Domain (Logo)
                  </span>
                  <input
                    value={formDomain}
                    onChange={(e) => setFormDomain(e.target.value)}
                    placeholder="e.g. netflix.com"
                    className="w-full rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-2 font-mono text-xs text-[#181613] focus:border-[#14533c] focus:bg-white focus:outline-none"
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
                  {saving ? "Saving..." : "Save Subscription"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
