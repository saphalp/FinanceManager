"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  CreditCard,
  TrendingDown,
  Landmark,
  Calculator,
  Sparkles,
  Database,
  Link2,
  Lock,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useFinance } from "./FinanceProvider";
import { fmtCurrency } from "@/lib/format";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/cards", label: "Credit Cards", icon: CreditCard },
  { href: "/debts", label: "Debts & People", icon: TrendingDown },
  { href: "/assets", label: "Assets & Cash", icon: Landmark },
  { href: "/connect", label: "Connect Accounts", icon: Link2 },
  { href: "/income", label: "Paycheck & Taxes", icon: Calculator },
  { href: "/advisor", label: "AI Advisor", icon: Sparkles, badge: "Free" },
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
  const { state, saving, error } = useFinance();

  const handleLock = async () => {
    await fetch("/api/auth", { method: "DELETE" });
    router.push("/login");
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-[#f6f7f9] text-slate-900">
      <div className="mx-auto flex min-h-screen max-w-[1440px]">
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200/80 bg-white px-4 py-6 lg:flex">
          <div className="px-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-sm font-bold text-white shadow-xs">
                FM
              </div>
              <div>
                <p className="text-sm font-bold tracking-tight text-slate-900">FinanceManager</p>
                <p className="text-[11px] font-medium text-slate-400">Personal • Supabase DB</p>
              </div>
            </div>
          </div>

          <nav className="mt-7 flex-1 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-slate-900 text-white shadow-xs"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`h-4 w-4 ${active ? "text-white" : "text-slate-400"}`} />
                    {item.label}
                  </span>
                  {item.badge && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        active ? "bg-white/20 text-white" : "bg-blue-50 text-blue-700"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {state && (
            <div className="mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs">
              <div className="flex items-center justify-between text-slate-500">
                <span>LA Single Take-Home</span>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                  {state.taxSettings.stateCode}
                </span>
              </div>
              <p className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                {fmtCurrency(state.paycheck.netMonthly)}
                <span className="text-xs font-normal text-slate-500"> /mo</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                {fmtCurrency(state.paycheck.netWeekly)}/wk • {fmtCurrency(state.paycheck.netBiweekly)} biweekly
              </p>
              <div className="mt-2.5 flex items-center justify-between border-t border-slate-200 pt-2 text-[11px] text-slate-500">
                <span className="flex items-center gap-1.5">
                  <Database className="h-3.5 w-3.5 text-emerald-600" />
                  <span>{saving ? "Saving..." : "Synced to Supabase"}</span>
                </span>
                {lockEnabled && (
                  <button
                    onClick={handleLock}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                    title="Lock app"
                  >
                    <Lock className="h-3 w-3" /> Lock
                  </button>
                )}
              </div>
            </div>
          )}
        </aside>

        {/* Main Content Area */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile Header */}
          <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur-md lg:hidden">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white">
                  FM
                </div>
                <span className="text-sm font-bold text-slate-900">FinanceManager</span>
              </div>
              {state && (
                <span className="text-xs font-semibold text-slate-700 tabular-nums">
                  {fmtCurrency(state.paycheck.netMonthly)}/mo net
                </span>
              )}
            </div>
            <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1">
              {NAV_ITEMS.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                      active
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </header>

          {error && (
            <div className="mx-6 mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}

          <main className="flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
        </div>
      </div>
    </div>
  );
}
