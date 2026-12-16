import { inferCategoryFromMerchant } from "./categories.ts";
import { isExplicitSelfTransferSignal } from "./cashflow-separation.ts";

export function fmtCurrency(value: number, decimals = 0): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return value < 0 ? `-$${formatted}` : `$${formatted}`;
}

export function fmtCurrencyExact(value: number): string {
  return fmtCurrency(value, 2);
}

export function fmtPct(value: number, decimals = 1): string {
  return `${value.toFixed(decimals)}%`;
}

export function parseCsvTransactions(
  csvText: string,
  defaultAccountName: string,
  opts?: { cardId?: number | null; accountId?: number | null }
): Array<{
  date: string;
  merchant: string;
  category: string;
  amount: number;
  type: "expense" | "income" | "payment" | "transfer";
  accountName: string;
  cardId?: number | null;
  accountId?: number | null;
}> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitCsvLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = headers.findIndex((h) => h.includes("date"));
  const descIdx = headers.findIndex(
    (h) => h.includes("description") || h.includes("merchant") || h.includes("name") || h.includes("memo")
  );
  const catIdx = headers.findIndex((h) => h.includes("category"));
  const amtIdx = headers.findIndex((h) => h.includes("amount") || h.includes("debit"));

  const results: Array<{
    date: string;
    merchant: string;
    category: string;
    amount: number;
    type: "expense" | "income" | "payment" | "transfer";
    accountName: string;
    cardId?: number | null;
    accountId?: number | null;
  }> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 2) continue;

    const rawDate = dateIdx >= 0 ? (cols[dateIdx] ?? "") : new Date().toISOString().slice(0, 10);
    const parsedDate = normalizeDate(rawDate);
    const merchant = (descIdx >= 0 ? cols[descIdx] : cols[1]) || "Imported Transaction";
    let category = (catIdx >= 0 ? (cols[catIdx] ?? "") : "") || guessCategory(merchant);
    const rawAmtStr = (amtIdx >= 0 ? (cols[amtIdx] ?? "") : (cols[cols.length - 1] ?? "")).replace(/[$,\s]/g, "");
    const amtNum = Number.parseFloat(rawAmtStr);
    if (Number.isNaN(amtNum) || amtNum === 0) continue;

    const lowerMerch = merchant.toLowerCase();
    let type: "expense" | "income" | "payment" | "transfer" = "expense";
    if (lowerMerch.includes("payroll") || lowerMerch.includes("direct deposit") || lowerMerch.includes("salary")) {
      type = "income";
    } else if (lowerMerch.includes("payment") && lowerMerch.includes("thank you")) {
      type = "payment";
    } else if (
      category.trim().toLowerCase() === "transfer" ||
      (!opts?.cardId && isExplicitSelfTransferSignal({ merchant }))
    ) {
      type = "transfer";
      category = "Transfer";
    }

    results.push({
      date: parsedDate,
      merchant,
      category,
      amount: Math.abs(amtNum),
      type,
      accountName: defaultAccountName,
      cardId: opts?.cardId ?? null,
      accountId: opts?.accountId ?? null,
    });
  }
  return results;
}

export function localIsoDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function normalizeDate(raw: string): string {
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const usMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (usMatch) {
    const mm = usMatch[1].padStart(2, "0");
    const dd = usMatch[2].padStart(2, "0");
    const yyyy = usMatch[3].length === 2 ? `20${usMatch[3]}` : usMatch[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  return localIsoDate();
}

function guessCategory(merchant: string): string {
  return inferCategoryFromMerchant(merchant);
}

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function transactionsToCsv(
  transactions: Array<{
    date: string;
    merchant: string;
    accountName: string;
    category: string;
    type: string;
    amount: number;
    notes: string;
    splits?: Array<{ category: string; amount: number }> | null;
  }>
): string {
  const header = ["Date", "Merchant", "Account", "Category", "Type", "Amount", "Splits", "Notes"].join(
    ","
  );
  const rows = transactions.map((t) => {
    const splitsText =
      t.splits && t.splits.length > 0
        ? t.splits.map((s) => `${s.category}:${s.amount.toFixed(2)}`).join("; ")
        : "";
    return [
      escapeCsvCell(t.date),
      escapeCsvCell(t.merchant),
      escapeCsvCell(t.accountName),
      escapeCsvCell(t.category),
      escapeCsvCell(t.type),
      escapeCsvCell(t.amount.toFixed(2)),
      escapeCsvCell(splitsText),
      escapeCsvCell(t.notes),
    ].join(",");
  });
  return [header, ...rows].join("\n");
}
