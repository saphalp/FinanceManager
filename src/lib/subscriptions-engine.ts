import { detectRecurringCharges, type RecurringFlag } from "./recurring-engine.ts";
import type { CategorySpendItem } from "./spending-engine.ts";
import { normalizeMerchantKey } from "./spending-engine.ts";
import type { FinanceState } from "./types.ts";

export type SubscriptionGroup =
  | "Streaming & Media"
  | "Software & Cloud"
  | "Utilities & Wireless"
  | "Fitness & Health"
  | "Insurance"
  | "Housing & Essentials"
  | "Memberships & Other";

export const SUBSCRIPTION_GROUPS: SubscriptionGroup[] = [
  "Streaming & Media",
  "Software & Cloud",
  "Utilities & Wireless",
  "Fitness & Health",
  "Insurance",
  "Housing & Essentials",
  "Memberships & Other",
];

export interface BrandMeta {
  brandName: string;
  domain: string | null;
  group: SubscriptionGroup;
  monogramBg: string;
  monogramText: string;
  isPureSubscription: boolean;
}

export interface SubscriptionItem {
  id: string;
  manualId?: string;
  source: "detected" | "manual";
  merchantKey: string;
  displayName: string;
  rawMerchant: string;
  domain: string | null;
  monogramBg: string;
  monogramText: string;
  group: SubscriptionGroup;
  category: string;
  accountName: string;
  cadence: "weekly" | "monthly" | "annual";
  confidence: "verified" | "likely" | "manual";
  latestAmount: number;
  previousAmount: number | null;
  monthlyEquivalent: number;
  annualEquivalent: number;
  lastDate: string;
  nextExpectedDate: string;
  daysUntilNext: number;
  occurrences: number;
  priceIncrease: boolean;
  priceIncreaseAmount: number;
  priceIncreasePct: number | null;
  duplicateChargeFlag: boolean;
}

export interface SubscriptionsSummary {
  totalMonthly: number;
  totalAnnual: number;
  verifiedMonthly: number;
  likelyMonthly: number;
  dueNext14DaysAmount: number;
  dueNext14DaysCount: number;
  activeCount: number;
  verifiedCount: number;
  likelyCount: number;
  shareOfNetPayPct: number;
  items: SubscriptionItem[];
  byGroup: CategorySpendItem[];
  flags: RecurringFlag[];
}

interface BrandRule {
  keywords: string[];
  brandName: string;
  domain: string;
  group: SubscriptionGroup;
  isPureSubscription: boolean;
}

const BRAND_RULES: BrandRule[] = [
  // Streaming & Media
  { keywords: ["netflix"], brandName: "Netflix", domain: "netflix.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["spotify"], brandName: "Spotify", domain: "spotify.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["hulu"], brandName: "Hulu", domain: "hulu.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["disney"], brandName: "Disney+", domain: "disneyplus.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["hbo", "max.com"], brandName: "Max (HBO)", domain: "max.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["paramount"], brandName: "Paramount+", domain: "paramountplus.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["peacock"], brandName: "Peacock", domain: "peacocktv.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["youtube"], brandName: "YouTube", domain: "youtube.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["apple tv", "apple music", "apple.com/bill", "itunes"], brandName: "Apple Services", domain: "apple.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["audible"], brandName: "Audible", domain: "audible.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["sirius"], brandName: "SiriusXM", domain: "siriusxm.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["pandora"], brandName: "Pandora", domain: "pandora.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["tidal"], brandName: "TIDAL", domain: "tidal.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["crunchyroll"], brandName: "Crunchyroll", domain: "crunchyroll.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["nyt", "nytimes", "new york times"], brandName: "NYTimes", domain: "nytimes.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["wsj", "wall street journal"], brandName: "WSJ", domain: "wsj.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["patreon"], brandName: "Patreon", domain: "patreon.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["substack"], brandName: "Substack", domain: "substack.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["playstation"], brandName: "PlayStation", domain: "playstation.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["xbox"], brandName: "Xbox Game Pass", domain: "xbox.com", group: "Streaming & Media", isPureSubscription: true },
  { keywords: ["nintendo"], brandName: "Nintendo Online", domain: "nintendo.com", group: "Streaming & Media", isPureSubscription: true },

  // Software & Cloud
  { keywords: ["openai", "chatgpt"], brandName: "ChatGPT / OpenAI", domain: "openai.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["claude", "anthropic"], brandName: "Claude", domain: "anthropic.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["icloud"], brandName: "iCloud+", domain: "apple.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["google one", "google storage", "google play"], brandName: "Google One", domain: "one.google.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["dropbox"], brandName: "Dropbox", domain: "dropbox.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["adobe"], brandName: "Adobe", domain: "adobe.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["microsoft", "onedrive", "office 365"], brandName: "Microsoft 365", domain: "microsoft.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["github"], brandName: "GitHub", domain: "github.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["notion"], brandName: "Notion", domain: "notion.so", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["figma"], brandName: "Figma", domain: "figma.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["canva"], brandName: "Canva", domain: "canva.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["cursor"], brandName: "Cursor", domain: "cursor.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["1password"], brandName: "1Password", domain: "1password.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["linkedin"], brandName: "LinkedIn", domain: "linkedin.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["zoom"], brandName: "Zoom", domain: "zoom.us", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["vercel"], brandName: "Vercel", domain: "vercel.com", group: "Software & Cloud", isPureSubscription: true },
  { keywords: ["aws", "amazon web"], brandName: "AWS", domain: "aws.amazon.com", group: "Software & Cloud", isPureSubscription: true },

  // Utilities & Wireless
  { keywords: ["at&t", "att "], brandName: "AT&T", domain: "att.com", group: "Utilities & Wireless", isPureSubscription: false },
  { keywords: ["verizon"], brandName: "Verizon", domain: "verizon.com", group: "Utilities & Wireless", isPureSubscription: false },
  { keywords: ["t-mobile", "tmobile"], brandName: "T-Mobile", domain: "t-mobile.com", group: "Utilities & Wireless", isPureSubscription: false },
  { keywords: ["mint mobile"], brandName: "Mint Mobile", domain: "mintmobile.com", group: "Utilities & Wireless", isPureSubscription: false },
  { keywords: ["visible"], brandName: "Visible", domain: "visible.com", group: "Utilities & Wireless", isPureSubscription: false },
  { keywords: ["xfinity", "comcast"], brandName: "Xfinity", domain: "xfinity.com", group: "Utilities & Wireless", isPureSubscription: false },
  { keywords: ["spectrum"], brandName: "Spectrum", domain: "spectrum.com", group: "Utilities & Wireless", isPureSubscription: false },
  { keywords: ["cox"], brandName: "Cox", domain: "cox.com", group: "Utilities & Wireless", isPureSubscription: false },
  { keywords: ["entergy"], brandName: "Entergy", domain: "entergy.com", group: "Utilities & Wireless", isPureSubscription: false },

  // Fitness & Health
  { keywords: ["planet fitness"], brandName: "Planet Fitness", domain: "planetfitness.com", group: "Fitness & Health", isPureSubscription: true },
  { keywords: ["equinox"], brandName: "Equinox", domain: "equinox.com", group: "Fitness & Health", isPureSubscription: true },
  { keywords: ["orangetheory"], brandName: "Orangetheory", domain: "orangetheory.com", group: "Fitness & Health", isPureSubscription: true },
  { keywords: ["la fitness", "lafitness"], brandName: "LA Fitness", domain: "lafitness.com", group: "Fitness & Health", isPureSubscription: true },
  { keywords: ["anytime fitness"], brandName: "Anytime Fitness", domain: "anytimefitness.com", group: "Fitness & Health", isPureSubscription: true },
  { keywords: ["crunch"], brandName: "Crunch Fitness", domain: "crunch.com", group: "Fitness & Health", isPureSubscription: true },
  { keywords: ["ymca"], brandName: "YMCA", domain: "ymca.org", group: "Fitness & Health", isPureSubscription: true },
  { keywords: ["peloton"], brandName: "Peloton", domain: "onepeloton.com", group: "Fitness & Health", isPureSubscription: true },
  { keywords: ["whoop"], brandName: "WHOOP", domain: "whoop.com", group: "Fitness & Health", isPureSubscription: true },
  { keywords: ["oura"], brandName: "Oura", domain: "ouraring.com", group: "Fitness & Health", isPureSubscription: true },

  // Insurance
  { keywords: ["geico"], brandName: "GEICO", domain: "geico.com", group: "Insurance", isPureSubscription: false },
  { keywords: ["progressive"], brandName: "Progressive", domain: "progressive.com", group: "Insurance", isPureSubscription: false },
  { keywords: ["state farm"], brandName: "State Farm", domain: "statefarm.com", group: "Insurance", isPureSubscription: false },
  { keywords: ["allstate"], brandName: "Allstate", domain: "allstate.com", group: "Insurance", isPureSubscription: false },
  { keywords: ["usaa"], brandName: "USAA", domain: "usaa.com", group: "Insurance", isPureSubscription: false },
  { keywords: ["liberty mutual"], brandName: "Liberty Mutual", domain: "libertymutual.com", group: "Insurance", isPureSubscription: false },
  { keywords: ["lemonade"], brandName: "Lemonade", domain: "lemonade.com", group: "Insurance", isPureSubscription: false },

  // Memberships & Delivery
  { keywords: ["amazon prime", "prime membership"], brandName: "Amazon Prime", domain: "amazon.com", group: "Memberships & Other", isPureSubscription: true },
  { keywords: ["costco"], brandName: "Costco", domain: "costco.com", group: "Memberships & Other", isPureSubscription: false },
  { keywords: ["sam's club", "sams club"], brandName: "Sam's Club", domain: "samsclub.com", group: "Memberships & Other", isPureSubscription: false },
  { keywords: ["dashpass", "doordash"], brandName: "DashPass", domain: "doordash.com", group: "Memberships & Other", isPureSubscription: true },
  { keywords: ["uber one", "uber pass"], brandName: "Uber One", domain: "uber.com", group: "Memberships & Other", isPureSubscription: true },
  { keywords: ["instacart"], brandName: "Instacart+", domain: "instacart.com", group: "Memberships & Other", isPureSubscription: true },
];

const MONOGRAM_STYLES = [
  { bg: "#eef5f1", text: "#14533c" },
  { bg: "#edf4fa", text: "#1f5c8a" },
  { bg: "#fbf3e9", text: "#a85f1a" },
  { bg: "#f7eeed", text: "#9e3328" },
  { bg: "#f3eef8", text: "#583d82" },
  { bg: "#ebf6f5", text: "#136e69" },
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

function hashTone(text: string): { bg: string; text: string } {
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (h * 31 + text.charCodeAt(i)) >>> 0;
  }
  return MONOGRAM_STYLES[h % MONOGRAM_STYLES.length];
}

function inferGroupFromCategory(category: string, lowerMerchant: string): SubscriptionGroup {
  if (lowerMerchant.includes("insurance")) return "Insurance";
  if (category === "Rent & Housing") return "Housing & Essentials";
  if (category === "Utilities, Phone & Internet") return "Utilities & Wireless";
  if (category === "Health & Gym") return "Fitness & Health";
  if (category === "Streaming & Subscriptions") return "Streaming & Media";
  return "Memberships & Other";
}

export function resolveSubscriptionBrand(
  merchant: string,
  category = "Other"
): BrandMeta {
  const lower = merchant.toLowerCase();
  const tone = hashTone(merchant);

  for (const rule of BRAND_RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      return {
        brandName: rule.brandName,
        domain: rule.domain,
        group: rule.group,
        monogramBg: tone.bg,
        monogramText: tone.text,
        isPureSubscription: rule.isPureSubscription,
      };
    }
  }

  // Fallback: detect embedded domain like "cursor.com" or "spotify.com"
  const domainMatch = lower.match(/\b([a-z0-9-]{2,}\.(?:com|io|ai|co|so|tv|app|org|net))\b/);
  return {
    brandName: merchant,
    domain: domainMatch ? domainMatch[1] : null,
    group: inferGroupFromCategory(category, lower),
    monogramBg: tone.bg,
    monogramText: tone.text,
    isPureSubscription: category === "Streaming & Subscriptions",
  };
}

export function computeSubscriptionsSummary(
  state: FinanceState,
  referenceDate: Date = new Date()
): SubscriptionsSummary {
  const refIso = isoDateLocal(referenceDate);
  const recurring = detectRecurringCharges(state.transactions, referenceDate);
  const hiddenKeys = new Set(state.hiddenSubscriptionKeys ?? []);
  const dismissedAlerts = new Set(state.dismissedAlertIds ?? []);

  // Build latest transaction metadata per merchantKey so we know which account was charged
  const txByKey = new Map<string, typeof state.transactions>();
  for (const tx of state.transactions) {
    if (tx.type !== "expense") continue;
    if (
      tx.category === "Debt Payment" ||
      tx.category === "Credit Card Payment" ||
      tx.category === "Auto Loan" ||
      tx.category === "Income"
    ) {
      continue;
    }
    const k = normalizeMerchantKey(tx.merchant);
    if (!k) continue;
    const list = txByKey.get(k) ?? [];
    list.push(tx);
    txByKey.set(k, list);
  }

  const items: SubscriptionItem[] = [];
  const seenKeys = new Set<string>();

  for (const r of recurring.items) {
    seenKeys.add(r.merchantKey);
    if (hiddenKeys.has(r.merchantKey)) continue;

    const matches = (txByKey.get(r.merchantKey) ?? []).sort((a, b) =>
      b.date.localeCompare(a.date)
    );
    const latestTx = matches[0];
    const brand = resolveSubscriptionBrand(r.displayName, r.category);

    // Advance stale nextExpectedDate forward to next upcoming billing cycle relative to today
    let nextDate = r.nextExpectedDate;
    const stepDays = r.cadence === "weekly" ? 7 : r.cadence === "annual" ? 365 : 30;
    let guard = 0;
    while (nextDate < refIso && guard < 12) {
      nextDate = addDaysIso(nextDate, stepDays);
      guard++;
    }

    items.push({
      id: `sub-${r.merchantKey}`,
      source: "detected",
      merchantKey: r.merchantKey,
      displayName: brand.brandName,
      rawMerchant: r.displayName,
      domain: brand.domain,
      monogramBg: brand.monogramBg,
      monogramText: brand.monogramText,
      group: brand.group,
      category: r.category,
      accountName: latestTx?.accountName ?? "Unknown",
      cadence: r.cadence,
      confidence: "verified",
      latestAmount: r.latestAmount,
      previousAmount: r.previousAmount,
      monthlyEquivalent: r.monthlyEquivalent,
      annualEquivalent: r.annualEquivalent,
      lastDate: r.lastDate,
      nextExpectedDate: nextDate,
      daysUntilNext: Math.max(0, daysBetween(refIso, nextDate)),
      occurrences: r.occurrences,
      priceIncrease: r.priceIncrease,
      priceIncreaseAmount: r.priceIncreaseAmount,
      priceIncreasePct: r.priceIncreasePct,
      duplicateChargeFlag: r.duplicateChargeFlag,
    });
  }

  // Also surface single-charge clear subscriptions from the last 45 days (e.g. newly connected accounts)
  for (const [merchantKey, rawList] of txByKey.entries()) {
    if (seenKeys.has(merchantKey) || hiddenKeys.has(merchantKey)) continue;
    if (rawList.length !== 1) continue;
    const tx = rawList[0];
    const daysAgo = daysBetween(tx.date, refIso);
    if (daysAgo < 0 || daysAgo > 45) continue;
    // Skip tiny trial holds (flagged separately in alerts)
    if (tx.amount <= 2.99) continue;

    const brand = resolveSubscriptionBrand(tx.merchant, tx.category);
    if (!brand.isPureSubscription) continue;

    let nextDate = addDaysIso(tx.date, 30);
    if (nextDate < refIso) {
      nextDate = addDaysIso(nextDate, 30);
    }
    const monthlyEq = round2(tx.amount);
    items.push({
      id: `sub-likely-${merchantKey}`,
      source: "detected",
      merchantKey,
      displayName: brand.brandName,
      rawMerchant: tx.merchant,
      domain: brand.domain,
      monogramBg: brand.monogramBg,
      monogramText: brand.monogramText,
      group: brand.group,
      category: tx.category,
      accountName: tx.accountName,
      cadence: "monthly",
      confidence: "likely",
      latestAmount: monthlyEq,
      previousAmount: null,
      monthlyEquivalent: monthlyEq,
      annualEquivalent: round2(monthlyEq * 12),
      lastDate: tx.date,
      nextExpectedDate: nextDate,
      daysUntilNext: Math.max(0, daysBetween(refIso, nextDate)),
      occurrences: 1,
      priceIncrease: false,
      priceIncreaseAmount: 0,
      priceIncreasePct: null,
      duplicateChargeFlag: false,
    });
  }

  // Merge user-added / manually edited subscriptions
  for (const m of state.manualSubscriptions ?? []) {
    const brand = resolveSubscriptionBrand(m.name);
    const cadence = m.cadence ?? "monthly";
    const monthlyEq =
      cadence === "weekly"
        ? round2((m.amount * 52) / 12)
        : cadence === "annual"
        ? round2(m.amount / 12)
        : round2(m.amount);
    const annualEq = round2(monthlyEq * 12);
    const nextDate = m.nextDate && /^\d{4}-\d{2}-\d{2}$/.test(m.nextDate)
      ? m.nextDate
      : addDaysIso(refIso, cadence === "weekly" ? 7 : cadence === "annual" ? 365 : 30);
    const groupVal = SUBSCRIPTION_GROUPS.includes(m.group as SubscriptionGroup)
      ? (m.group as SubscriptionGroup)
      : brand.group;
    const key = m.replacesMerchantKey || normalizeMerchantKey(m.name) || m.id;

    items.push({
      id: m.id,
      manualId: m.id,
      source: "manual",
      merchantKey: key,
      displayName: m.name,
      rawMerchant: m.name,
      domain: m.domain || brand.domain,
      monogramBg: brand.monogramBg,
      monogramText: brand.monogramText,
      group: groupVal,
      category: groupVal,
      accountName: m.accountName || "Manual",
      cadence,
      confidence: "manual",
      latestAmount: round2(m.amount),
      previousAmount: null,
      monthlyEquivalent: monthlyEq,
      annualEquivalent: annualEq,
      lastDate: refIso,
      nextExpectedDate: nextDate,
      daysUntilNext: Math.max(0, daysBetween(refIso, nextDate)),
      occurrences: 1,
      priceIncrease: false,
      priceIncreaseAmount: 0,
      priceIncreasePct: null,
      duplicateChargeFlag: false,
    });
  }

  items.sort((a, b) => b.monthlyEquivalent - a.monthlyEquivalent);

  const verifiedItems = items.filter(
    (i) => i.confidence === "verified" || i.confidence === "manual"
  );
  const likelyItems = items.filter((i) => i.confidence === "likely");

  const totalMonthly = round2(items.reduce((s, i) => s + i.monthlyEquivalent, 0));
  const totalAnnual = round2(totalMonthly * 12);
  const verifiedMonthly = round2(
    verifiedItems.reduce((s, i) => s + i.monthlyEquivalent, 0)
  );
  const likelyMonthly = round2(
    likelyItems.reduce((s, i) => s + i.monthlyEquivalent, 0)
  );

  const dueSoon = items.filter((i) => i.daysUntilNext <= 14);
  const dueNext14DaysAmount = round2(dueSoon.reduce((s, i) => s + i.latestAmount, 0));

  const groupMap = new Map<string, { amount: number; txCount: number }>();
  for (const item of items) {
    const cur = groupMap.get(item.group) ?? { amount: 0, txCount: 0 };
    cur.amount += item.monthlyEquivalent;
    cur.txCount += 1;
    groupMap.set(item.group, cur);
  }
  const byGroup: CategorySpendItem[] = Array.from(groupMap.entries())
    .map(([category, d]) => ({
      category,
      amount: round2(d.amount),
      sharePct: totalMonthly > 0 ? round2((d.amount / totalMonthly) * 100) : 0,
      txCount: d.txCount,
    }))
    .sort((a, b) => b.amount - a.amount);

  const netPay = state.paycheck.netMonthly > 0 ? state.paycheck.netMonthly : 0;
  const shareOfNetPayPct = netPay > 0 ? round2((totalMonthly / netPay) * 100) : 0;

  return {
    totalMonthly,
    totalAnnual,
    verifiedMonthly,
    likelyMonthly,
    dueNext14DaysAmount,
    dueNext14DaysCount: dueSoon.length,
    activeCount: items.length,
    verifiedCount: verifiedItems.length,
    likelyCount: likelyItems.length,
    shareOfNetPayPct,
    items,
    byGroup,
    flags: recurring.flags.filter(
      (f) => !hiddenKeys.has(f.merchantKey) && !dismissedAlerts.has(f.id)
    ),
  };
}
