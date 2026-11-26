"use client";

import React, { useState } from "react";
import { Calculator, CheckCircle2 } from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";
import { calculateLouisianaSinglePaycheck } from "@/lib/tax";
import { fmtCurrency, fmtCurrencyExact } from "@/lib/format";

export default function IncomeTaxesPage() {
  const { state, patchFinance, saving } = useFinance();
  const [grossAnnual, setGrossAnnual] = useState<number | null>(null);
  const [k401Pct, setK401Pct] = useState<number | null>(null);
  const [hsaAnnual, setHsaAnnual] = useState<number | null>(null);
  const [healthMonthly, setHealthMonthly] = useState<number | null>(null);
  const [extraDebtBudget, setExtraDebtBudget] = useState<number | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  if (!state) return null;

  const draftSettings = {
    ...state.taxSettings,
    grossAnnual: grossAnnual ?? state.taxSettings.grossAnnual,
    preTax401kPct: k401Pct ?? state.taxSettings.preTax401kPct,
    preTaxHsaAnnual: hsaAnnual ?? state.taxSettings.preTaxHsaAnnual,
    preTaxHealthMonthly: healthMonthly ?? state.taxSettings.preTaxHealthMonthly,
    monthlyExtraDebtBudget: extraDebtBudget ?? state.taxSettings.monthlyExtraDebtBudget,
  };

  const preview = calculateLouisianaSinglePaycheck(draftSettings);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await patchFinance({ taxSettings: draftSettings });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Paycheck & Louisiana Tax Engine
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          2026 Federal + Louisiana Single-filer tax calculation with optional pre-tax payroll deductions.
        </p>
      </div>

      {/* Take-Home Cadence Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Annual Net Take-Home</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-600 tabular-nums">
            {fmtCurrencyExact(preview.netAnnual)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            From {fmtCurrency(preview.grossAnnual)} gross
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Monthly Take-Home</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {fmtCurrencyExact(preview.netMonthly)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Gross {fmtCurrencyExact(preview.grossMonthly)}/mo
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Biweekly Paycheck (26/yr)</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {fmtCurrencyExact(preview.netBiweekly)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Gross {fmtCurrencyExact(preview.grossBiweekly)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Weekly Take-Home (52/yr)</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {fmtCurrencyExact(preview.netWeekly)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Effective total tax: {preview.effectiveTaxRatePct}%
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Interactive Controls */}
        <form
          onSubmit={handleSave}
          className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs xl:col-span-5"
        >
          <div className="flex items-center gap-2">
            <Calculator className="h-5 w-5 text-blue-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Salary & Payroll Deductions
            </h2>
          </div>

          <label className="block text-xs font-medium text-slate-600">
            Annual Gross Salary ($)
            <input
              type="number"
              step="500"
              value={draftSettings.grossAnnual}
              onChange={(e) => setGrossAnnual(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
            />
          </label>

          <div>
            <div className="flex justify-between text-xs font-medium text-slate-600">
              <span>Traditional 401(k) Contribution</span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {draftSettings.preTax401kPct}% ({fmtCurrency(preview.preTax401kAnnual)}/yr)
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={23}
              step={1}
              value={draftSettings.preTax401kPct}
              onChange={(e) => setK401Pct(Number(e.target.value))}
              className="mt-2 w-full accent-blue-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-slate-600">
              Annual HSA ($)
              <input
                type="number"
                step="100"
                min={0}
                max={4300}
                value={draftSettings.preTaxHsaAnnual}
                onChange={(e) => setHsaAnnual(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Health/Dental ($/mo)
              <input
                type="number"
                step="10"
                min={0}
                value={draftSettings.preTaxHealthMonthly}
                onChange={(e) => setHealthMonthly(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
            </label>
          </div>

          <label className="block text-xs font-medium text-slate-600">
            Default Extra Monthly Debt Budget ($)
            <input
              type="number"
              step="50"
              min={0}
              value={draftSettings.monthlyExtraDebtBudget}
              onChange={(e) => setExtraDebtBudget(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
            />
          </label>

          <div className="flex items-center justify-between pt-2">
            {savedNotice ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
                <CheckCircle2 className="h-4 w-4" /> Saved to Supabase
              </span>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              {saving ? "Saving..." : "Apply to App"}
            </button>
          </div>
        </form>

        {/* Detailed Tax Breakdown */}
        <div className="space-y-5 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs xl:col-span-7">
          <h2 className="text-base font-semibold text-slate-900">
            Annual Tax & Deduction Waterfall
          </h2>

          <div className="divide-y divide-slate-100 text-sm">
            <div className="flex justify-between py-2">
              <span className="font-medium text-slate-800">Gross Annual Salary</span>
              <span className="font-bold text-slate-900 tabular-nums">
                {fmtCurrencyExact(preview.grossAnnual)}
              </span>
            </div>
            <div className="flex justify-between py-2 text-slate-600">
              <span>Pre-Tax Deductions (401k + HSA + Health)</span>
              <span className="tabular-nums">-{fmtCurrencyExact(preview.totalPreTaxAnnual)}</span>
            </div>
            <div className="flex justify-between py-2 text-slate-600">
              <span>
                Federal Income Tax (Taxable: {fmtCurrency(preview.federalTaxableIncome)} after{" "}
                {fmtCurrency(preview.federalStandardDeduction)} std. ded.)
              </span>
              <span className="font-medium text-rose-600 tabular-nums">
                -{fmtCurrencyExact(preview.federalTaxAnnual)}
              </span>
            </div>
            <div className="flex justify-between py-2 text-slate-600">
              <span>
                Louisiana State Tax (3.0% over {fmtCurrency(preview.laStandardDeduction)} std. ded.)
              </span>
              <span className="font-medium text-rose-600 tabular-nums">
                -{fmtCurrencyExact(preview.laTaxAnnual)}
              </span>
            </div>
            <div className="flex justify-between py-2 text-slate-600">
              <span>Social Security (6.2%) + Medicare (1.45%)</span>
              <span className="font-medium text-rose-600 tabular-nums">
                -{fmtCurrencyExact(preview.ficaAnnual)}
              </span>
            </div>
            <div className="flex justify-between pt-3 text-base font-bold text-slate-900">
              <span>Net Annual Take-Home</span>
              <span className="text-emerald-600 tabular-nums">
                {fmtCurrencyExact(preview.netAnnual)}
              </span>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              2026 Federal Bracket Breakdown (Single)
            </h3>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="pb-2 font-medium">Rate</th>
                  <th className="pb-2 font-medium">Taxable Bracket</th>
                  <th className="pb-2 text-right font-medium">Your Income in Bracket</th>
                  <th className="pb-2 text-right font-medium">Tax</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.federalBrackets
                  .filter((b) => b.taxableInBracket > 0 || b.rate <= 22)
                  .map((b, idx) => (
                    <tr key={idx}>
                      <td className="py-2 font-semibold text-slate-800">{b.rate}%</td>
                      <td className="py-2 text-slate-500">{b.rangeLabel}</td>
                      <td className="py-2 text-right text-slate-700 tabular-nums">
                        {fmtCurrencyExact(b.taxableInBracket)}
                      </td>
                      <td className="py-2 text-right font-medium text-slate-900 tabular-nums">
                        {fmtCurrencyExact(b.taxAmount)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
