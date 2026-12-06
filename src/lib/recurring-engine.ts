import type { Transaction } from "./types.ts";
import { EXCLUDED_RECURRING_CATEGORIES as IGNORED_RECURRING_CATEGORIES } from "./categories.ts";
import { normalizeMerchantKey } from "./spending-engine.ts";

export type RecurringCadence = "weekly" | "monthly" | "annual";

export interface RecurringItem {
  merchantKey: string;
  displayName: string;
  category: string;
  cadence: RecurringCadence;
  latestAmount: number;
  previousAmount: number | null;
  monthlyEquivalent: number;
  annualEquivalent: number;
  lastDate: string;
  nextExpectedDate: string;
  occurrences: number;
  priceIncrease: boolean;
  priceIncreaseAmount: number;
  priceIncreasePct: number | null;
  duplicateChargeFlag: boolean;
}

export interface RecurringFlag {
  id: string;
  kind: "price_increase" | "duplicate" | "trial";
  title: string;
  detail: string;
  merchantKey: string;
}

export interface RecurringSummary {
  totalMonthly: number;
  totalAnnual: number;
  items: RecurringItem[];
  flags: RecurringFlag[];
}

const RECURRING_CATEGORIES = new Set([
  "Streaming & Subscriptions",
  "Utilities, Phone & Internet",
  "Rent & Housing",
  "Health & Gym",
]);

const KNOWN_RECURRING_KEYWORDS = [
  "netflix",
  "hulu",
  "disney",
  "max",
  "hbo",
  "paramount",
  "peacock",
  "apple tv",
  "spotify",
  "apple music",
  "tidal",
  "pandora",
  "youtube",
  "icloud",
  "google one",
  "dropbox",
  "onedrive",
  "adobe",
  "microsoft",
  "openai",
  "chatgpt",
  "patreon",
  "substack",
  "audible",
  "planet fitness",
  "equinox",
  "orangetheory",
  "ymca",
  "la fitness",
  "lafitness",
  "anytime fitness",
  "crunch",
  "at&t",
  "verizon",
  "t-mobile",
  "tmobile",
  "mint mobile",
  "visible",
  "comcast",
  "xfinity",
  "spectrum",
  "cox",
  "entergy",
  "electric",
  "water",
  "sewer",
  "geico",
  "progressive",
  "state farm",
  "allstate",
  "usaa",
  "liberty mutual",
  "insurance",
  "rent",
  "apartment",
  "apartments",
  "lease",
  "mortgage",
  "hoa",
];

const OVERLAP_GROUPS: Array<{ label: string; keywords: string[] }> = [
  {
    label: "video streaming",
    keywords: ["netflix", "hulu", "disney", "max", "hbo", "paramount", "peacock", "apple tv"],
  },
  {
    label: "music streaming",
    keywords: ["spotify", "apple music", "tidal", "pandora", "youtube music"],
  },
  {
    label: "cloud storage",
    keywords: ["icloud", "google one", "dropbox", "onedrive"],
  },
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function isoDateLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function daysBetween(aIso: string, bIso: string): number {
  const a = new Date(`${aIso}T00:00:00`).getTime();
  const b = new Date(`${bIso}T00:00:00`).getTime();
  return Math.round((b - a) / (24 * 3600 * 1000));
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return isoDateLocal(d);
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function detectRecurringCharges(
  transactions: Transaction[],
  referenceDate: Date = new Date()
): RecurringSummary {
  const refIso = isoDateLocal(referenceDate);
  const byMerchant = new Map<string, Transaction[]>();

  for (const tx of transactions) {
    if (tx.type !== "expense") continue;
    if (IGNORED_RECURRING_CATEGORIES.has(tx.category)) continue;
    const key = normalizeMerchantKey(tx.merchant);
    if (!key) continue;
    const list = byMerchant.get(key) ?? [];
    list.push(tx);
    byMerchant.set(key, list);
  }

  const items: RecurringItem[] = [];
  const flags: RecurringFlag[] = [];

  for (const [merchantKey, rawList] of byMerchant.entries()) {
    const list = [...rawList].sort((a, b) => a.date.localeCompare(b.date));
    const latest = list[list.length - 1];

    // Check trial-about-to-convert (single recent trial/intro charge or explicit "trial" note/merchant)
    if (list.length === 1) {
      const daysAgo = daysBetween(latest.date, refIso);
      const looksLikeTrial =
        (latest.amount > 0 && latest.amount <= 2.99 && daysAgo >= 3 && daysAgo <= 30) ||
        ((latest.merchant.toLowerCase().includes("trial") ||
          latest.notes.toLowerCase().includes("trial")) &&
          daysAgo >= 0 &&
          daysAgo <= 30);
      if (looksLikeTrial) {
        flags.push({
          id: `trial-${merchantKey}`,
          kind: "trial",
          title: `Possible trial at ${latest.merchant}`,
          detail: `$${latest.amount.toFixed(2)} charged ${daysAgo}d ago (${latest.date}) — check before auto-renewal`,
          merchantKey,
        });
      }
      continue;
    }

    const intervals: number[] = [];
    for (let i = 1; i < list.length; i++) {
      const diff = daysBetween(list[i - 1].date, list[i].date);
      if (diff > 0) intervals.push(diff);
    }
    if (intervals.length === 0) continue;

    const medInterval = median(intervals);
    const amounts = list.map((t) => t.amount);
    const minAmount = Math.min(...amounts);
    const maxAmount = Math.max(...amounts);
    const medAmount = median(amounts);
    const isKnownRecurring =
      RECURRING_CATEGORIES.has(latest.category) ||
      KNOWN_RECURRING_KEYWORDS.some((kw) => merchantKey.includes(kw));

    const amountSpread = maxAmount - minAmount;
    const tightAmountMatch = amountSpread <= Math.max(1.5, medAmount * 0.08);
    const strictAmountMatch = amountSpread <= Math.max(1.0, medAmount * 0.03);
    const moderateAmountMatch =
      amountSpread <= Math.max(5.0, medAmount * 0.2) ||
      (isKnownRecurring && maxAmount <= minAmount * 1.65);

    let cadence: RecurringCadence | null = null;
    if (medInterval >= 5 && medInterval <= 9) {
      // Weekly recurring requires strict proof so regular weekly shopping/dining is never flagged
      if (isKnownRecurring && list.length >= 3 && moderateAmountMatch) {
        cadence = "weekly";
      } else if (
        list.length >= 4 &&
        intervals.every((d) => d >= 5 && d <= 9) &&
        strictAmountMatch
      ) {
        cadence = "weekly";
      }
    } else if (medInterval >= 24 && medInterval <= 36) {
      if (isKnownRecurring && moderateAmountMatch) {
        cadence = "monthly";
      } else if (list.length >= 3 && tightAmountMatch) {
        cadence = "monthly";
      } else if (
        list.length === 2 &&
        intervals[0] >= 27 &&
        intervals[0] <= 33 &&
        strictAmountMatch
      ) {
        cadence = "monthly";
      }
    } else if (medInterval >= 350 && medInterval <= 380) {
      if (isKnownRecurring || tightAmountMatch) {
        cadence = "annual";
      }
    } else if (
      isKnownRecurring &&
      intervals.some((d) => d >= 24 && d <= 36) &&
      moderateAmountMatch
    ) {
      // Handles monthly subscriptions that also had an accidental duplicate charge within 14 days
      cadence = "monthly";
    }

    if (!cadence) continue;

    const prev = list.length >= 2 ? list[list.length - 2] : null;
    const latestAmount = round2(latest.amount);
    const previousAmount = prev ? round2(prev.amount) : null;

    // Duplicate charge within <= 14 days for a monthly/annual subscription of same amount
    const minInterval = intervals.length > 0 ? Math.min(...intervals) : 999;
    const duplicateChargeFlag =
      cadence !== "weekly" &&
      prev !== null &&
      daysBetween(prev.date, latest.date) <= 14 &&
      Math.abs(latest.amount - prev.amount) <= 1.0 &&
      minInterval <= 14;

    if (duplicateChargeFlag && prev) {
      flags.push({
        id: `dup-charge-${merchantKey}`,
        kind: "duplicate",
        title: `Duplicate charge for ${latest.merchant}`,
        detail: `Charged $${latestAmount.toFixed(2)} on ${prev.date} and ${latest.date}`,
        merchantKey,
      });
    }

    // Price increase detection (>= 3% and >= $1 over prior charge)
    let priceIncrease = false;
    let priceIncreaseAmount = 0;
    let priceIncreasePct: number | null = null;
    if (
      previousAmount !== null &&
      previousAmount > 0 &&
      latestAmount - previousAmount >= 1 &&
      latestAmount / previousAmount >= 1.03
    ) {
      priceIncrease = true;
      priceIncreaseAmount = round2(latestAmount - previousAmount);
      priceIncreasePct = round2(((latestAmount - previousAmount) / previousAmount) * 100);
      flags.push({
        id: `inc-${merchantKey}`,
        kind: "price_increase",
        title: `Price increase at ${latest.merchant}`,
        detail: `Rose from $${previousAmount.toFixed(2)} to $${latestAmount.toFixed(2)} (+${priceIncreasePct.toFixed(0)}%)`,
        merchantKey,
      });
    }

    const monthlyEquivalent =
      cadence === "weekly"
        ? round2((latestAmount * 52) / 12)
        : cadence === "annual"
        ? round2(latestAmount / 12)
        : latestAmount;
    const annualEquivalent = round2(monthlyEquivalent * 12);

    const stepDays = cadence === "weekly" ? 7 : cadence === "annual" ? 365 : 30;
    const nextExpectedDate = addDaysIso(latest.date, stepDays);

    items.push({
      merchantKey,
      displayName: latest.merchant,
      category: latest.category,
      cadence,
      latestAmount,
      previousAmount,
      monthlyEquivalent,
      annualEquivalent,
      lastDate: latest.date,
      nextExpectedDate,
      occurrences: list.length,
      priceIncrease,
      priceIncreaseAmount,
      priceIncreasePct,
      duplicateChargeFlag,
    });
  }

  // Overlapping subscriptions in same service group (e.g. multiple video/music services)
  for (const group of OVERLAP_GROUPS) {
    const matches = items.filter((it) =>
      group.keywords.some((kw) => it.merchantKey.includes(kw))
    );
    if (matches.length >= 2) {
      flags.push({
        id: `overlap-${group.label}`,
        kind: "duplicate",
        title: `Multiple ${group.label} subscriptions`,
        detail: `${matches.map((m) => m.displayName).join(" + ")} (${round2(
          matches.reduce((s, m) => s + m.monthlyEquivalent, 0)
        ).toFixed(2)}/mo combined)`,
        merchantKey: matches[0].merchantKey,
      });
    }
  }

  items.sort((a, b) => b.monthlyEquivalent - a.monthlyEquivalent);
  const totalMonthly = round2(items.reduce((s, it) => s + it.monthlyEquivalent, 0));
  const totalAnnual = round2(totalMonthly * 12);

  return { totalMonthly, totalAnnual, items, flags };
}
