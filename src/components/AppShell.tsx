"use client";

import React, { useEffect, useState } from "react";
import Link from"next/link";
import { usePathname, useRouter } from"next/navigation";
import {
  LayoutDashboard,
  ArrowLeftRight,
  PieChart,
  CreditCard,
  Target,
  Database,
  Lock,
  Calendar,
  TrendingUp,
  RefreshCw,
  Repeat,
} from "lucide-react";
import { useFinance } from "./FinanceProvider";
import { FinanceChatWidget } from "./FinanceChatWidget";
import { fmtCurrency } from"@/lib/format";
import { formatRelativeSyncAge, getLatestSyncTimestamp } from "@/lib/sync-utils";
import { TimeRangePreset } from"@/lib/types";

const PRIMARY_NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/subscriptions", label: "Subscriptions", icon: Repeat },
  { href: "/stocks", label: "Stocks", icon: TrendingUp },
  { href: "/budgets", label: "Budgets", icon: PieChart },
  { href: "/debts", label: "Debts", icon: CreditCard },
  { href: "/goals", label: "Goals", icon: Target },
];

const SECONDARY_LINKS = [
  { href: "/connect", label: "Bank Connections" },
  { href: "/assets", label: "Accounts & Assets" },
  { href: "/income", label: "Paycheck & Taxes" },
];

export function AppShell({
  children,
  lockEnabled = false,
}: {
  children: React.ReactNode;
  lockEnabled?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    state,
    saving,
    autoSyncing,
    error,
    todayIso,
    timeRange,
    setTimeRange,
    dateBounds,
    syncAllConnectionsNow,
  } = useFinance();
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setNowMs(Date.now()), 0);
    const interval = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => {
      clearTimeout(id);
      clearInterval(interval);
    };
  }, []);

  const latestSyncIso = state ? getLatestSyncTimestamp(state.connections) : null;

  const handleLock = async () => {
    await fetch("/api/auth", { method: "DELETE" });
    router.push("/login");
    router.refresh();
  };

  const setPreset = (preset: TimeRangePreset) => {
    setTimeRange({ ...timeRange, preset });
  };

  return (
    <div className="min-h-screen bg-[#f7f6f2] text-[#171614]">
      <div className="flex min-h-screen w-full">
        {/* Flush Left Sidebar with comfortable internal breathing room */}
        <aside className="hidden w-64 shrink-0 flex-col border-r border-[#e4e1da] bg-white px-4 py-6 lg:flex">
          <Link href="/" className="inline-block px-3">
            <span className="font-serif text-[22px] font-semibold leading-none tracking-[-0.02em] text-[#171614]">
              Pocket <span className="text-[#14533c]">Money</span>
            </span>
          </Link>

          <nav className="mt-7 flex-1 space-y-1">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] font-medium transition-colors ${
                    active
                      ? "bg-[#14533c] text-white"
                      : "text-stone-600 hover:bg-stone-100 hover:text-[#171614]"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${
                      active ? "text-white" : "text-stone-400"
                    }`}
                  />
                  {item.label}
                </Link>
              );
            })}

            <div className="pt-7">
              <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                Setup &amp; Accounts
              </p>
              <div className="space-y-1">
                {SECONDARY_LINKS.map((item) => {
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`block rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                        active
                          ? "bg-stone-100 text-[#171614]"
                          : "text-stone-500 hover:bg-stone-50 hover:text-[#171614]"
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          </nav>

          {state && (
            <div className="mt-6 rounded-lg border border-[#e4e1da] bg-[#f7f6f2] p-3.5 text-xs">
              <div className="flex items-center justify-between text-stone-500">
                <span>Monthly Net</span>
                <span className="font-mono font-semibold text-[#171614] tabular-nums">
                  {fmtCurrency(state.paycheck.netMonthly)}
                </span>
              </div>
              <div className="mt-2.5 flex items-center justify-between border-t border-[#e4e1da] pt-2.5 text-[11px] text-stone-500">
                <span className="flex items-center gap-1.5">
                  <Database className="h-3 w-3 text-[#14533c]" />
                  <span>{saving ? "Saving..." : "Synced"}</span>
                </span>
                {lockEnabled && (
                  <button
                    onClick={handleLock}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-stone-500 hover:bg-stone-200 hover:text-[#171614]"
                    title="Lock app"
                  >
                    <Lock className="h-3 w-3" /> Lock
                  </button>
                )}
              </div>
            </div>
          )}
        </aside>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile Navigation Header */}
          <header className="sticky top-0 z-30 border-b border-[#e4e1da] bg-white px-4 py-2.5 lg:hidden">
            <div className="flex items-center justify-between">
              <Link href="/" className="inline-block">
                <span className="font-serif text-xl font-semibold leading-none tracking-[-0.02em] text-[#171614]">
                  Pocket <span className="text-[#14533c]">Money</span>
                </span>
              </Link>
              {lockEnabled && (
                <button
                  onClick={handleLock}
                  className="rounded-md p-1.5 text-stone-500 hover:bg-stone-100"
                  aria-label="Lock"
                >
                  <Lock className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="mt-2 flex gap-1 overflow-x-auto pb-1">
              {PRIMARY_NAV.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                      active
                        ? "bg-[#14533c] text-white"
                        : "bg-stone-100 text-stone-600"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </header>

          {/* Global Time-Range Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4e1da] bg-white px-4 py-2 sm:px-6">
            <div className="flex flex-wrap items-center gap-1">
              <Calendar className="mr-1 h-3.5 w-3.5 text-stone-400" />
              {(
                [
                  ["this_month","This month"],
                  ["last_30_days","Last 30 days"],
                  ["ytd","YTD"],
                  ["custom","Custom"],
                ] as Array<[TimeRangePreset, string]>
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  onClick={() => setPreset(preset)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    timeRange.preset === preset
                      ? "bg-[#14533c] text-white"
                      : "text-stone-600 hover:bg-stone-100"
                  }`}
                >
                  {label}
                </button>
              ))}

              {timeRange.preset === "custom" && (
                <div className="ml-1 flex items-center gap-1.5 text-xs">
                  <input
                    type="date"
                    value={timeRange.customStart}
                    onChange={(e) =>
                      setTimeRange({ ...timeRange, customStart: e.target.value })
                    }
                    className="rounded-md border border-[#e4e1da] bg-[#f7f6f2] px-2 py-1 font-mono text-xs"
                  />
                  <span className="text-stone-400">to</span>
                  <input
                    type="date"
                    value={timeRange.customEnd}
                    onChange={(e) =>
                      setTimeRange({ ...timeRange, customEnd: e.target.value })
                    }
                    className="rounded-md border border-[#e4e1da] bg-[#f7f6f2] px-2 py-1 font-mono text-xs"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs text-stone-500">
              {state && state.connections.length > 0 && (
                <button
                  type="button"
                  onClick={() => syncAllConnectionsNow(true)}
                  disabled={autoSyncing || saving}
                  title="Auto-syncs every 30 minutes when open; click to sync all connections now"
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#e4e1da] bg-[#f7f6f2] px-2 py-1 text-[11px] font-medium text-[#4a4843] transition hover:bg-[#efede7] disabled:opacity-60"
                >
                  <RefreshCw className={`h-3 w-3 ${autoSyncing ? "animate-spin text-[#14533c]" : "text-stone-400"}`} />
                  <span>
                    {autoSyncing
                      ? "Syncing..."
                      : nowMs !== null
                      ? formatRelativeSyncAge(latestSyncIso, nowMs)
                      : "Synced"}
                  </span>
                </button>
              )}
              <span className="font-mono tabular-nums">
                {dateBounds.startDate} – {dateBounds.endDate}
              </span>
              <span className="hidden rounded border border-[#e4e1da] bg-[#f7f6f2] px-1.5 py-0.5 font-mono text-[11px] text-[#4a4843] tabular-nums sm:inline">
                Today {todayIso}
              </span>
              <div className="hidden items-center gap-2 sm:flex lg:hidden">
                {SECONDARY_LINKS.map((l) => (
                  <Link key={l.href} href={l.href} className="hover:underline">
                    {l.label}
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {error && (
            <div className="mx-4 mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 sm:mx-6">
              {error}
            </div>
          )}

          <main className="flex-1 p-4 sm:p-6">{children}</main>
        </div>
      </div>
      <FinanceChatWidget />
    </div>
  );
}
