import type {
  FinanceState,
  InvestmentHolding,
  InvestmentTransaction,
  SecurityType,
} from "./types.ts";
import type { CategorySpendItem } from "./spending-engine.ts";
import { computeFinancialSummary } from "./finance-engine.ts";

export interface EnrichedHolding extends InvestmentHolding {
  weightPct: number;
  avgCostPerShare: number | null;
  gainLoss: number | null;
  gainLossPct: number | null;
}

export interface PortfolioAlert {
  id: string;
  severity: "warning" | "neutral";
  title: string;
  detail: string;
}

export interface PortfolioSummary {
  totalValue: number;
  itemizedValue: number;
  unitemizedAccountValue: number;
  totalCostBasis: number;
  costBasisCoverageValue: number;
  totalGainLoss: number | null;
  totalGainLossPct: number | null;
  investedValue: number;
  cashValue: number;
  shareOfAssetsPct: number;
  estimatedAnnualDividends: number;
  holdingsCount: number;
  holdings: EnrichedHolding[];
  allocationByType: CategorySpendItem[];
  allocationByTicker: CategorySpendItem[];
  recentActivity: InvestmentTransaction[];
  alerts: PortfolioAlert[];
  needsHoldingsConsent: boolean;
}

export interface PortfolioGrowthPoint {
  year: number;
  label: string;
  projectedValue: number;
  totalContributed: number;
  investmentGrowth: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const SECURITY_TYPE_LABELS: Record<SecurityType, string> = {
  equity: "Stocks (Equities)",
  etf: "ETFs",
  "mutual fund": "Mutual Funds",
  cash: "Cash & Sweep",
  cryptocurrency: "Crypto",
  "fixed income": "Bonds & Fixed Income",
  derivative: "Options & Derivatives",
  other: "Other Holdings",
};

export function normalizeSecurityType(raw?: string | null): SecurityType {
  const s = (raw ?? "").trim().toLowerCase();
  if (s === "equity" || s === "stock") return "equity";
  if (s === "etf") return "etf";
  if (s === "mutual fund" || s === "mutual_fund") return "mutual fund";
  if (s === "cash") return "cash";
  if (s === "cryptocurrency" || s === "crypto") return "cryptocurrency";
  if (s === "fixed income" || s === "fixed_income" || s === "bond") return "fixed income";
  if (s === "derivative" || s === "option") return "derivative";
  return "other";
}

export function computePortfolioSummary(state: FinanceState): PortfolioSummary {
  const holdingsRaw = state.investmentHoldings ?? [];
  const activityRaw = state.investmentTransactions ?? [];
  const investmentAccounts = state.bankAccounts.filter(
    (a) => a.accountType === "investment"
  );

  // Check investment accounts that have balance reported without itemized holdings yet
  const itemizedByAccount = new Map<string, number>();
  for (const h of holdingsRaw) {
    itemizedByAccount.set(
      h.accountName.toLowerCase(),
      (itemizedByAccount.get(h.accountName.toLowerCase()) ?? 0) + h.value
    );
  }

  let unitemizedAccountValue = 0;
  for (const acc of investmentAccounts) {
    const itemized = itemizedByAccount.get(acc.name.toLowerCase()) ?? 0;
    if (itemized <= 0 && acc.balance > 0) {
      unitemizedAccountValue += acc.balance;
    }
  }
  unitemizedAccountValue = round2(unitemizedAccountValue);

  const itemizedValue = round2(holdingsRaw.reduce((s, h) => s + h.value, 0));
  const totalValue = round2(itemizedValue + unitemizedAccountValue);

  let totalCostBasis = 0;
  let costBasisCoverageValue = 0;
  let cashValue = 0;

  for (const h of holdingsRaw) {
    if (h.costBasis !== null && h.costBasis > 0) {
      totalCostBasis += h.costBasis;
      costBasisCoverageValue += h.value;
    }
    if (h.securityType === "cash") {
      cashValue += h.value;
    }
  }
  totalCostBasis = round2(totalCostBasis);
  costBasisCoverageValue = round2(costBasisCoverageValue);
  cashValue = round2(cashValue);
  const investedValue = round2(Math.max(0, totalValue - cashValue));

  const totalGainLoss =
    costBasisCoverageValue > 0 ? round2(costBasisCoverageValue - totalCostBasis) : null;
  const totalGainLossPct =
    totalGainLoss !== null && totalCostBasis > 0
      ? round2((totalGainLoss / totalCostBasis) * 100)
      : null;

  const finSummary = computeFinancialSummary(state);
  const shareOfAssetsPct =
    finSummary.totalAssets > 0
      ? round2((totalValue / finSummary.totalAssets) * 100)
      : 0;

  const holdings: EnrichedHolding[] = [...holdingsRaw]
    .sort((a, b) => b.value - a.value)
    .map((h) => {
      const weightPct = totalValue > 0 ? round2((h.value / totalValue) * 100) : 0;
      const avgCostPerShare =
        h.costBasis !== null && h.quantity > 0 ? round2(h.costBasis / h.quantity) : null;
      const gainLoss =
        h.costBasis !== null && h.costBasis > 0 ? round2(h.value - h.costBasis) : null;
      const gainLossPct =
        gainLoss !== null && h.costBasis && h.costBasis > 0
          ? round2((gainLoss / h.costBasis) * 100)
          : null;
      return {
        ...h,
        weightPct,
        avgCostPerShare,
        gainLoss,
        gainLossPct,
      };
    });

  // Allocation by Security Type
  const byTypeMap = new Map<string, { amount: number; count: number }>();
  for (const h of holdings) {
    const label = SECURITY_TYPE_LABELS[h.securityType] ?? "Other Holdings";
    const cur = byTypeMap.get(label) ?? { amount: 0, count: 0 };
    cur.amount += h.value;
    cur.count += 1;
    byTypeMap.set(label, cur);
  }
  if (unitemizedAccountValue > 0) {
    const cur = byTypeMap.get("Unitemized Brokerage Balance") ?? { amount: 0, count: 0 };
    cur.amount += unitemizedAccountValue;
    cur.count += investmentAccounts.length;
    byTypeMap.set("Unitemized Brokerage Balance", cur);
  }

  const allocationByType: CategorySpendItem[] = Array.from(byTypeMap.entries())
    .map(([category, d]) => ({
      category,
      amount: round2(d.amount),
      sharePct: totalValue > 0 ? round2((d.amount / totalValue) * 100) : 0,
      txCount: d.count,
    }))
    .sort((a, b) => b.amount - a.amount);

  // Allocation by Ticker
  const byTickerMap = new Map<string, { amount: number; count: number }>();
  for (const h of holdings) {
    const key = h.ticker || h.name;
    const cur = byTickerMap.get(key) ?? { amount: 0, count: 0 };
    cur.amount += h.value;
    cur.count += 1;
    byTickerMap.set(key, cur);
  }
  const allocationByTicker: CategorySpendItem[] = Array.from(byTickerMap.entries())
    .map(([category, d]) => ({
      category,
      amount: round2(d.amount),
      sharePct: totalValue > 0 ? round2((d.amount / totalValue) * 100) : 0,
      txCount: d.count,
    }))
    .sort((a, b) => b.amount - a.amount);

  // Dividends estimate from synced investment transactions (90d window annualized)
  const dividendSum = activityRaw
    .filter((t) => t.type.toLowerCase().includes("dividend"))
    .reduce((s, t) => s + Math.abs(t.amount), 0);
  const estimatedAnnualDividends = round2(dividendSum * 4);

  const needsHoldingsConsent = state.connections.some(
    (c) => c.provider === "plaid" && c.investmentsStatus === "consent_required"
  );

  // Portfolio concentration & diversification checks
  const alerts: PortfolioAlert[] = [];
  if (needsHoldingsConsent) {
    alerts.push({
      id: "consent-needed",
      severity: "warning",
      title: "Brokerage holdings authorization needed",
      detail:
        "Click Authorize Holdings above to grant read-only access to individual stock positions on your connected brokerage.",
    });
  } else if (unitemizedAccountValue > 0 && holdings.length === 0) {
    alerts.push({
      id: "unitemized",
      severity: "neutral",
      title: "Investment account balance synced without position breakdown",
      detail:
        "Click Sync Holdings or Authorize Holdings above to import individual tickers, or add positions manually.",
    });
  }

  for (const h of holdings) {
    if (
      h.securityType !== "etf" &&
      h.securityType !== "mutual fund" &&
      h.securityType !== "cash" &&
      h.weightPct >= 20
    ) {
      alerts.push({
        id: `conc-${h.id}`,
        severity: "warning",
        title: `${h.ticker} is ${h.weightPct.toFixed(0)}% of your portfolio`,
        detail: "Single-stock positions above 20% carry higher concentration risk.",
      });
    }
  }

  if (totalValue > 0 && cashValue / totalValue > 0.25) {
    alerts.push({
      id: "cash-drag",
      severity: "neutral",
      title: `${((cashValue / totalValue) * 100).toFixed(0)}% brokerage cash (${cashValue.toLocaleString("en-US", { style: "currency", currency: "USD" })})`,
      detail: "Uninvested brokerage cash is sitting outside market positions.",
    });
  }

  const recentActivity = [...activityRaw].sort((a, b) => b.date.localeCompare(a.date));

  return {
    totalValue,
    itemizedValue,
    unitemizedAccountValue,
    totalCostBasis,
    costBasisCoverageValue,
    totalGainLoss,
    totalGainLossPct,
    investedValue,
    cashValue,
    shareOfAssetsPct,
    estimatedAnnualDividends,
    holdingsCount: holdings.length,
    holdings,
    allocationByType,
    allocationByTicker,
    recentActivity,
    alerts,
    needsHoldingsConsent,
  };
}

export function simulatePortfolioGrowth({
  startingBalance,
  monthlyContribution,
  annualReturnPct,
  years,
}: {
  startingBalance: number;
  monthlyContribution: number;
  annualReturnPct: number;
  years: number;
}): PortfolioGrowthPoint[] {
  const safeYears = Math.max(1, Math.min(40, Math.round(years)));
  const monthlyRate = Math.max(0, annualReturnPct) / 100 / 12;

  let value = Math.max(0, startingBalance);
  let contributed = Math.max(0, startingBalance);

  const points: PortfolioGrowthPoint[] = [
    {
      year: 0,
      label: "Now",
      projectedValue: round2(value),
      totalContributed: round2(contributed),
      investmentGrowth: 0,
    },
  ];

  for (let yr = 1; yr <= safeYears; yr++) {
    for (let m = 0; m < 12; m++) {
      value = value * (1 + monthlyRate) + Math.max(0, monthlyContribution);
      contributed += Math.max(0, monthlyContribution);
    }
    points.push({
      year: yr,
      label: `Yr ${yr}`,
      projectedValue: round2(value),
      totalContributed: round2(contributed),
      investmentGrowth: round2(Math.max(0, value - contributed)),
    });
  }

  return points;
}
