"use client";

import React, { useMemo, useState } from "react";
import { Sparkles, Copy, Check } from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";
import {
  computeCardOptimizer,
  computeFinancialSummary,
  generateFreeLocalInsights,
  simulateDebtPayoff,
} from "@/lib/finance-engine";
import { fmtCurrency } from "@/lib/format";

export default function AdvisorPage() {
  const { state } = useFinance();
  const [copied, setCopied] = useState(false);

  const summary = useMemo(() => (state ? computeFinancialSummary(state) : null), [state]);
  const insights = useMemo(() => (state ? generateFreeLocalInsights(state) : []), [state]);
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
  const optimizer = useMemo(
    () => (state ? computeCardOptimizer(state.creditCards, state.budgets) : null),
    [state]
  );

  if (!state || !summary || !sim || !optimizer) return null;

  const contextPrompt = `You are my personal financial advisor. Here is my current snapshot (Louisiana, Single, 2026 taxes):
- Gross Salary: ${fmtCurrency(state.taxSettings.grossAnnual)}/yr
- Net Take-Home: ${fmtCurrency(state.paycheck.netMonthly)}/mo (${fmtCurrency(state.paycheck.netWeekly)}/wk)
- Liquid Cash: ${fmtCurrency(summary.liquidCash)} (${summary.runwayMonths.toFixed(1)} months runway against ${fmtCurrency(summary.essentialMonthlyBurn)}/mo essential burn)
- Monthly Living Budget: ${fmtCurrency(summary.monthlySpendingBudget)}/mo | Free Surplus after minimums: ${fmtCurrency(summary.monthlyFreeCashFlow)}/mo

Debts (Total ${fmtCurrency(summary.totalDebt)}):
- Credit Cards (${fmtCurrency(summary.totalCardsDebt)} across ${state.creditCards.length} cards, ${summary.overallUtilizationPct}% utilization):
${state.creditCards.map((c) => `  • ${c.name}: ${fmtCurrency(c.balance)} / ${fmtCurrency(c.creditLimit)} limit, ${c.apr}% APR, $${c.minPayment} min`).join("\n")}
- Auto Loan: ${fmtCurrency(summary.autoLoanDebt)} @ ${state.autoLoan.apr}% APR ($${state.autoLoan.monthlyPayment}/mo)
- Personal Debts (${fmtCurrency(summary.personalDebtTotal)}):
${state.personalDebts.map((p) => `  • ${p.personName}: ${fmtCurrency(p.balance)} (${p.dueNote})`).join("\n")}

Give me a concrete 90-day action plan balancing high-APR card payoff, clearing personal debts, and keeping a safe emergency buffer.`;

  const copyPrompt = async () => {
    await navigator.clipboard.writeText(contextPrompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          AI Financial Advisor & Architecture Recommendations
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Zero-credit local insights today, plus free/low-cost ways to plug in an AI chat agent and live bank feeds whenever you&apos;re ready.
        </p>
      </div>

      {/* Zero-cost Prompt Exporter */}
      <div className="rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50/70 to-white p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Sparkles className="h-5 w-5 text-blue-600" />
              Zero-Cost AI Bridge — Copy Your Live Financial Context
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Don&apos;t spend money on API credits yet. Copy this live snapshot from your database and paste it into any free AI chat UI (Gemini, ChatGPT, Claude).
            </p>
          </div>
          <button
            onClick={copyPrompt}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied Prompt!" : "Copy Financial Context"}
          </button>
        </div>

        <pre className="mt-4 max-h-56 overflow-auto rounded-xl border border-slate-200 bg-white p-4 font-mono text-xs leading-relaxed text-slate-700">
          {contextPrompt}
        </pre>
      </div>

      {/* Current Free Rules Audit */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs">
        <h2 className="text-base font-semibold text-slate-900">
          Automated Local Financial Audit (Runs Locally, $0 Cost)
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {insights.map((ins) => (
            <div key={ins.id} className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <p className="text-sm font-semibold text-slate-900">{ins.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{ins.detail}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
