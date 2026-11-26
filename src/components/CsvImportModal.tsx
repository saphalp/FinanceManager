"use client";

import React, { useState } from "react";
import { Upload, X, CheckCircle2, FileSpreadsheet } from "lucide-react";
import { parseCsvTransactions, fmtCurrencyExact } from "@/lib/format";
import { useFinance } from "./FinanceProvider";

export function CsvImportModal({
  open,
  onClose,
  targetLabel,
  cardId = null,
  accountId = null,
}: {
  open: boolean;
  onClose: () => void;
  targetLabel: string;
  cardId?: number | null;
  accountId?: number | null;
}) {
  const { importTransactions, saving } = useFinance();
  const [csvText, setCsvText] = useState("");
  const [doneCount, setDoneCount] = useState<number | null>(null);

  if (!open) return null;

  const parsed = csvText.trim()
    ? parseCsvTransactions(csvText, targetLabel, { cardId, accountId })
    : [];

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setDoneCount(null);
  };

  const loadSample = () => {
    setCsvText(
      [
        "Date,Description,Category,Amount",
        "2026-11-24,Rouses Market Baton Rouge,Groceries & Household,94.20",
        "2026-11-23,Shell Oil 1234,Gas & Auto Insurance,38.50",
        "2026-11-22,Chimes Restaurant,Dining & Coffee,46.80",
        "2026-11-20,Amazon Marketplace,Shopping & Personal,63.15",
      ].join("\n")
    );
    setDoneCount(null);
  };

  const handleImport = async () => {
    if (parsed.length === 0) return;
    await importTransactions(parsed);
    setDoneCount(parsed.length);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">
              Import Statement CSV — {targetLabel}
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Works with Chase, Amex, Capital One, Discover, or standard bank CSV exports (Date, Description, Category, Amount).
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
            <Upload className="h-4 w-4 text-blue-600" />
            Choose CSV File
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleFile} />
          </label>
          <button
            type="button"
            onClick={loadSample}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Load Sample CSV
          </button>
        </div>

        <textarea
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value);
            setDoneCount(null);
          }}
          rows={6}
          placeholder={"Date,Description,Category,Amount\n2026-11-24,Rouses Market,Groceries & Household,94.20"}
          className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
        />

        {parsed.length > 0 && (
          <div className="mt-3 max-h-44 overflow-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Merchant</th>
                  <th className="px-3 py-2 font-medium">Category</th>
                  <th className="px-3 py-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsed.slice(0, 12).map((row, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-1.5 text-slate-500 tabular-nums">{row.date}</td>
                    <td className="px-3 py-1.5 font-medium text-slate-800">{row.merchant}</td>
                    <td className="px-3 py-1.5 text-slate-500">{row.category}</td>
                    <td className="px-3 py-1.5 text-right font-medium text-slate-900 tabular-nums">
                      {fmtCurrencyExact(row.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {doneCount !== null && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Imported {doneCount} transactions into your Supabase ledger.
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Close
          </button>
          <button
            onClick={handleImport}
            disabled={parsed.length === 0 || saving}
            className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
          >
            {saving ? "Importing..." : `Import ${parsed.length} Row${parsed.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </div>
  );
}
