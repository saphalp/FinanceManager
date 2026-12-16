import type { SpendCategory } from "./types.ts";

export interface CategoryDefinition {
  name: string;
  group: "spending" | "debt" | "income" | "transfer" | "other";
  defaultType: "expense" | "income" | "payment" | "transfer";
  rewardBucket: SpendCategory | null;
  defaultIsEssential: boolean;
  excludeFromRecurring: boolean;
  budgetable: boolean;
  aliases?: string[];
}

export const CATEGORY_DEFINITIONS: CategoryDefinition[] = [
  {
    name: "Rent & Housing",
    group: "spending",
    defaultType: "expense",
    rewardBucket: null,
    defaultIsEssential: true,
    excludeFromRecurring: false,
    budgetable: true,
    aliases: ["rent", "housing", "mortgage"],
  },
  {
    name: "Groceries & Household",
    group: "spending",
    defaultType: "expense",
    rewardBucket: "groceries",
    defaultIsEssential: true,
    excludeFromRecurring: false,
    budgetable: true,
    aliases: ["groceries", "supermarket", "household"],
  },
  {
    name: "Dining & Coffee",
    group: "spending",
    defaultType: "expense",
    rewardBucket: "dining",
    defaultIsEssential: false,
    excludeFromRecurring: false,
    budgetable: true,
    aliases: ["dining", "restaurants", "coffee"],
  },
  {
    name: "Gas & Auto Insurance",
    group: "spending",
    defaultType: "expense",
    rewardBucket: "gas",
    defaultIsEssential: true,
    excludeFromRecurring: false,
    budgetable: true,
    aliases: ["gas", "fuel", "auto insurance", "transportation"],
  },
  {
    name: "Utilities, Phone & Internet",
    group: "spending",
    defaultType: "expense",
    rewardBucket: "streaming",
    defaultIsEssential: true,
    excludeFromRecurring: false,
    budgetable: true,
    aliases: ["utilities", "phone", "internet"],
  },
  {
    name: "Streaming & Subscriptions",
    group: "spending",
    defaultType: "expense",
    rewardBucket: "streaming",
    defaultIsEssential: false,
    excludeFromRecurring: false,
    budgetable: true,
    aliases: ["streaming", "subscriptions"],
  },
  {
    name: "Shopping & Personal",
    group: "spending",
    defaultType: "expense",
    rewardBucket: "online",
    defaultIsEssential: false,
    excludeFromRecurring: false,
    budgetable: true,
    aliases: ["shopping", "personal", "online shopping"],
  },
  {
    name: "Health & Gym",
    group: "spending",
    defaultType: "expense",
    rewardBucket: "other",
    defaultIsEssential: true,
    excludeFromRecurring: false,
    budgetable: true,
    aliases: ["health", "medical", "gym", "fitness"],
  },
  {
    name: "Travel",
    group: "spending",
    defaultType: "expense",
    rewardBucket: "travel",
    defaultIsEssential: false,
    excludeFromRecurring: false,
    budgetable: true,
    aliases: ["travel", "flights", "hotels"],
  },
  {
    name: "Credit Card Payment",
    group: "debt",
    defaultType: "payment",
    rewardBucket: null,
    defaultIsEssential: true,
    excludeFromRecurring: true,
    budgetable: true,
    aliases: ["cc payment", "card payment", "credit card payoff"],
  },
  {
    name: "IOU Payment",
    group: "debt",
    defaultType: "payment",
    rewardBucket: null,
    defaultIsEssential: true,
    excludeFromRecurring: true,
    budgetable: true,
    aliases: ["iou", "personal debt payment", "loan repayment"],
  },
  {
    name: "Auto Loan",
    group: "debt",
    defaultType: "payment",
    rewardBucket: null,
    defaultIsEssential: true,
    excludeFromRecurring: true,
    budgetable: true,
    aliases: ["auto loan", "car payment"],
  },
  {
    name: "Income",
    group: "income",
    defaultType: "income",
    rewardBucket: null,
    defaultIsEssential: false,
    excludeFromRecurring: true,
    budgetable: false,
    aliases: ["payroll", "salary", "deposit"],
  },
  {
    name: "Transfer",
    group: "transfer",
    defaultType: "transfer",
    rewardBucket: null,
    defaultIsEssential: false,
    excludeFromRecurring: true,
    budgetable: false,
    aliases: [
      "internal transfer",
      "account transfer",
      "ach transfer",
      "savings transfer",
      "self transfer",
    ],
  },
  {
    name: "Uncategorized",
    group: "other",
    defaultType: "expense",
    rewardBucket: "other",
    defaultIsEssential: false,
    excludeFromRecurring: false,
    budgetable: false,
    aliases: ["other"],
  },
];

export const STANDARD_CATEGORIES: string[] = CATEGORY_DEFINITIONS.map((c) => c.name);

export const BUDGET_CATEGORIES: string[] = CATEGORY_DEFINITIONS.filter((c) => c.budgetable).map(
  (c) => c.name
);

export const PAYMENT_CATEGORIES = new Set<string>([
  "Credit Card Payment",
  "IOU Payment",
  "Auto Loan",
  "Debt Payment",
]);

export const EXCLUDED_RECURRING_CATEGORIES = new Set<string>([
  "Credit Card Payment",
  "IOU Payment",
  "Auto Loan",
  "Debt Payment",
  "Transfer",
  "Income",
]);

export const EXCLUDED_TRAINING_CATEGORIES = new Set<string>([
  "",
  "Uncategorized",
  "Other",
  "Income",
  "Credit Card Payment",
  "IOU Payment",
  "Auto Loan",
  "Debt Payment",
  "Transfer",
]);

export const SPEND_CATEGORY_LABELS: Record<SpendCategory, string> = {
  groceries: "Groceries & Household",
  dining: "Dining & Coffee",
  gas: "Gas & Auto Insurance",
  travel: "Travel",
  streaming: "Streaming & Subscriptions",
  online: "Shopping & Personal",
  other: "Health & Gym / Other",
};

const BY_LOWER_NAME = new Map<string, CategoryDefinition>(
  CATEGORY_DEFINITIONS.map((def) => [def.name.toLowerCase(), def])
);

export function getCategoryDefinition(category: string): CategoryDefinition | undefined {
  return BY_LOWER_NAME.get(category.trim().toLowerCase());
}

export const TRANSFER_CATEGORIES = new Set<string>([
  "Transfer",
  "Internal Transfer",
  "Account Transfer",
  "Self Transfer",
]);

export function isTransferCategory(category: string): boolean {
  const clean = category.trim().toLowerCase();
  if (!clean) return false;
  return (
    clean === "transfer" ||
    clean === "internal transfer" ||
    clean === "account transfer" ||
    clean === "self transfer"
  );
}

export function isPaymentCategory(category: string): boolean {
  const clean = category.trim();
  if (!clean) return false;
  if (PAYMENT_CATEGORIES.has(clean)) return true;
  const lower = clean.toLowerCase();
  return (
    lower === "credit card payment" ||
    lower === "iou payment" ||
    lower === "auto loan" ||
    lower === "debt payment"
  );
}

export function getCategoryDefaultType(
  category: string
): "expense" | "income" | "payment" | "transfer" {
  const def = getCategoryDefinition(category);
  if (def) return def.defaultType;
  if (isTransferCategory(category)) return "transfer";
  if (isPaymentCategory(category)) return "payment";
  if (category.trim().toLowerCase() === "income") return "income";
  return "expense";
}

export function getDefaultEssentialForCategory(category: string): boolean {
  const def = getCategoryDefinition(category);
  if (def) return def.defaultIsEssential;
  const c = category.toLowerCase();
  if (
    c.includes("rent") ||
    c.includes("housing") ||
    c.includes("mortgage") ||
    c.includes("grocer") ||
    c.includes("utilit") ||
    c.includes("insurance") ||
    c.includes("health") ||
    c.includes("medical") ||
    c.includes("payment") ||
    c.includes("loan")
  ) {
    return true;
  }
  return false;
}

/**
 * Single mapping from any transaction or budget category into a Cashback Optimizer
 * SpendCategory reward bucket (`null` = non-card-rewardable housing, debt payoff, or income).
 */
export function categoryToRewardBucket(category: string): SpendCategory | null {
  const def = getCategoryDefinition(category);
  if (def) return def.rewardBucket;

  const c = category.toLowerCase();
  if (
    c.includes("rent") ||
    c.includes("housing") ||
    c.includes("mortgage") ||
    c.includes("debt payment") ||
    c.includes("credit card payment") ||
    c.includes("iou") ||
    c.includes("auto loan") ||
    c.includes("income") ||
    c.includes("transfer")
  ) {
    return null;
  }
  if (c.includes("grocer") || c.includes("supermarket")) return "groceries";
  if (c.includes("dining") || c.includes("coffee") || c.includes("restaurant")) return "dining";
  if (c.includes("gas") || c.includes("fuel") || c.includes("transit") || c.includes("uber"))
    return "gas";
  if (c.includes("travel") || c.includes("flight") || c.includes("hotel") || c.includes("airline"))
    return "travel";
  if (c.includes("streaming") || c.includes("entertainment") || c.includes("music") || c.includes("utilit"))
    return "streaming";
  if (c.includes("shopping") || c.includes("online") || c.includes("personal") || c.includes("amazon"))
    return "online";
  return "other";
}

/**
 * Normalize legacy or ambiguous category names ("Debt Payment", "Fees & Interest", "Other")
 * into canonical names when context clarifies what the transaction actually represents.
 */
export function normalizeLegacyCategory(
  category: string,
  opts?: {
    merchant?: string;
    isCardAccount?: boolean;
    txType?: "expense" | "income" | "payment" | "transfer";
  }
): string {
  const clean = category.trim();
  const lower = clean.toLowerCase();
  const merch = (opts?.merchant ?? "").toLowerCase();

  if (isTransferCategory(clean) || opts?.txType === "transfer") {
    return "Transfer";
  }

  if (lower === "debt payment") {
    if (
      merch.includes("iou") ||
      merch.includes("personal") ||
      merch.includes("repay") ||
      merch.includes("paid back")
    ) {
      return "IOU Payment";
    }
    if (merch.includes("auto loan") || merch.includes("car loan") || /\bauto\b/.test(merch)) {
      return "Auto Loan";
    }
    return "Credit Card Payment";
  }

  if (lower === "fees & interest") {
    if (
      opts?.txType === "payment" ||
      merch.includes("payment") ||
      merch.includes("autopay") ||
      merch.includes("thank you")
    ) {
      return "Credit Card Payment";
    }
    return "Uncategorized";
  }

  if (lower === "other" && (opts?.txType === "payment" || opts?.isCardAccount)) {
    if (opts?.txType === "payment") return "Credit Card Payment";
  }

  return clean || "Uncategorized";
}

/**
 * Single keyword-based category inference used by bank sync, CSV import, and classifier fallback.
 */
export function inferCategoryFromMerchant(merchant: string): string {
  const m = merchant.toLowerCase();
  if (
    m.includes("chase credit crd") ||
    m.includes("amex epayment") ||
    m.includes("capital one payment") ||
    m.includes("discover e-payment") ||
    m.includes("citi autopay") ||
    m.includes("card payment") ||
    m.includes("payment thank you")
  ) {
    return "Credit Card Payment";
  }
  if (
    m.includes("iou") ||
    m.includes("payback") ||
    m.includes("paid back")
  ) {
    return "IOU Payment";
  }
  if (
    m.includes("rouses") ||
    m.includes("walmart") ||
    m.includes("grocery") ||
    m.includes("whole foods") ||
    m.includes("trader joe") ||
    m.includes("aldi") ||
    m.includes("kroger") ||
    m.includes("publix") ||
    m.includes("costco") ||
    m.includes("heb")
  ) {
    return "Groceries & Household";
  }
  if (
    m.includes("shell") ||
    m.includes("exxon") ||
    m.includes("chevron") ||
    m.includes("fuel") ||
    m.includes("gas") ||
    m.includes("geico") ||
    m.includes("progressive") ||
    m.includes("state farm") ||
    m.includes("uber") ||
    m.includes("lyft")
  ) {
    return "Gas & Auto Insurance";
  }
  if (
    m.includes("coffee") ||
    m.includes("starbucks") ||
    m.includes("restaurant") ||
    m.includes("cafe") ||
    m.includes("bistro") ||
    m.includes("chipotle") ||
    m.includes("panera") ||
    m.includes("mcdonald") ||
    m.includes("chick-fil-a") ||
    m.includes("doordash") ||
    m.includes("ubereats")
  ) {
    return "Dining & Coffee";
  }
  if (
    m.includes("netflix") ||
    m.includes("spotify") ||
    m.includes("hulu") ||
    m.includes("apple.com/bill") ||
    m.includes("disney") ||
    m.includes("youtube") ||
    m.includes("openai") ||
    m.includes("chatgpt")
  ) {
    return "Streaming & Subscriptions";
  }
  if (
    m.includes("entergy") ||
    m.includes("at&t") ||
    m.includes("verizon") ||
    m.includes("t-mobile") ||
    m.includes("cox") ||
    m.includes("comcast") ||
    m.includes("water") ||
    m.includes("electric") ||
    m.includes("internet")
  ) {
    return "Utilities, Phone & Internet";
  }
  if (
    m.includes("planet fitness") ||
    m.includes("la fitness") ||
    m.includes("cvs") ||
    m.includes("walgreens") ||
    m.includes("pharmacy") ||
    m.includes("medical") ||
    m.includes("dental") ||
    m.includes("clinic")
  ) {
    return "Health & Gym";
  }
  if (
    m.includes("apartment") ||
    m.includes("rent") ||
    m.includes("mortgage") ||
    m.includes("property")
  ) {
    return "Rent & Housing";
  }
  if (
    m.includes("airline") ||
    m.includes("delta") ||
    m.includes("united") ||
    m.includes("american air") ||
    m.includes("southwest") ||
    m.includes("hotel") ||
    m.includes("marriott") ||
    m.includes("hilton") ||
    m.includes("airbnb")
  ) {
    return "Travel";
  }
  if (
    m.includes("amazon") ||
    m.includes("target") ||
    m.includes("best buy") ||
    m.includes("ebay") ||
    m.includes("etsy")
  ) {
    return "Shopping & Personal";
  }
  if (m.includes("auto loan") || m.includes("car loan")) {
    return "Auto Loan";
  }
  return "Uncategorized";
}

const BUDGET_SYNONYM_GROUPS: Array<{ hints: string[]; categoryTokens: string[] }> = [
  {
    hints: ["grocer", "supermarket", "walmart", "rouses", "whole foods", "trader", "aldi", "kroger", "publix", "costco", "heb"],
    categoryTokens: ["grocer", "food", "market", "household", "pantry"],
  },
  {
    hints: ["dining", "coffee", "starbucks", "restaurant", "cafe", "bistro", "chipotle", "doordash", "ubereats", "food"],
    categoryTokens: ["dining", "coffee", "restaurant", "food", "eat", "takeout"],
  },
  {
    hints: ["gas", "fuel", "shell", "exxon", "chevron", "auto insurance", "geico", "progressive", "state farm", "uber", "lyft"],
    categoryTokens: ["gas", "fuel", "transport", "insurance", "car", "auto"],
  },
  {
    hints: ["credit card payment", "card payment", "autopay", "thank you", "epayment", "credit crd"],
    categoryTokens: ["credit card", "card payment", "cc"],
  },
  {
    hints: ["iou", "payback", "paid back", "personal debt", "venmo", "zelle"],
    categoryTokens: ["iou", "personal", "friend", "owe"],
  },
  {
    hints: ["auto loan", "car loan"],
    categoryTokens: ["auto loan", "car loan", "vehicle"],
  },
  {
    hints: ["rent", "housing", "apartment", "mortgage", "property"],
    categoryTokens: ["rent", "housing", "home", "mortgage", "apartment"],
  },
  {
    hints: ["utilities", "entergy", "at&t", "verizon", "t-mobile", "cox", "comcast", "water", "electric", "phone", "internet"],
    categoryTokens: ["util", "phone", "internet", "electric", "water", "bill"],
  },
  {
    hints: ["streaming", "subscription", "netflix", "spotify", "hulu", "disney", "youtube", "openai", "chatgpt", "apple.com/bill"],
    categoryTokens: ["stream", "sub", "media", "software", "entertain"],
  },
  {
    hints: ["shopping", "personal", "amazon", "target", "best buy", "ebay", "etsy", "retail"],
    categoryTokens: ["shop", "personal", "online", "clothes", "retail"],
  },
  {
    hints: ["health", "gym", "fitness", "cvs", "walgreens", "pharmacy", "medical", "dental", "clinic"],
    categoryTokens: ["health", "gym", "fitness", "medical", "wellness"],
  },
  {
    hints: ["travel", "airline", "delta", "united", "southwest", "hotel", "marriott", "hilton", "airbnb", "flight"],
    categoryTokens: ["travel", "flight", "hotel", "vacation", "trip"],
  },
];

/**
 * Maps any candidate category or merchant signal onto the user's budget categories
 * when there is a clear exact or semantic match. Never guesses a payment category
 * for regular expenses, and never randomly falls back to the last budget item.
 */
export function matchToUserBudgetCategory(
  candidateCategory: string,
  budgetCategories: string[],
  merchant = "",
  options?: { allowPaymentCategories?: boolean; unmappedFallback?: string }
): string {
  const fallback = options?.unmappedFallback ?? (candidateCategory.trim() || "Uncategorized");
  if (budgetCategories.length === 0) return fallback;

  const trimmed = candidateCategory.trim();
  if (isTransferCategory(trimmed)) return "Transfer";
  const candidates = options?.allowPaymentCategories
    ? budgetCategories
    : budgetCategories.filter((b) => !isPaymentCategory(b));
  if (candidates.length === 0) return fallback;

  const exact = candidates.find(
    (b) => b.trim().toLowerCase() === trimmed.toLowerCase()
  );
  if (exact) return exact;

  const combined = `${trimmed} ${merchant}`.toLowerCase();
  let bestBudget = "";
  let bestScore = 0;

  for (const budget of candidates) {
    const bLower = budget.toLowerCase();
    let score = 0;

    // Direct word overlap between budget name and candidate/merchant
    for (const token of bLower.split(/[^a-z0-9]+/).filter((w) => w.length >= 3)) {
      if (combined.includes(token)) score += 3;
    }

    // Synonym group match
    for (const grp of BUDGET_SYNONYM_GROUPS) {
      const textHits = grp.hints.some((h) => combined.includes(h));
      const budgetHits = grp.categoryTokens.some((t) => bLower.includes(t));
      if (textHits && budgetHits) score += 4;
    }

    if (score > bestScore) {
      bestScore = score;
      bestBudget = budget;
    }
  }

  return bestScore > 0 ? bestBudget : fallback;
}

const CARD_PAYMENT_DESC_KEYWORDS = [
  "payment",
  "thank you",
  "autopay",
  "epayment",
  "e-payment",
  "pymt",
  "pmt",
  "billpay",
  "bill pay",
  "credit crd",
  "card pay",
  "online transfer",
  "ach transfer",
  "web_pmt",
];

const STRICT_BANK_CARD_PAYMENT_KEYWORDS = [
  "credit crd",
  "credit card",
  "card payment",
  "card autopay",
  "chase credit",
  "amex epayment",
  "amex e-payment",
  "capital one mobile pymt",
  "capital one crd",
  "discover e-payment",
  "citi card",
  "citi autopay",
  "cardmember",
  "bank of america crd",
  "barclaycard",
];

export function isCreditCardPaymentSignal(
  merchant: string,
  category?: string,
  pfcPrimary?: string
): boolean {
  const catLower = (category ?? "").trim().toLowerCase();
  if (catLower === "credit card payment" || catLower === "debt payment") {
    return true;
  }
  const pfc = (pfcPrimary ?? "").toUpperCase();
  if (pfc.includes("LOAN_PAYMENTS") || pfc.includes("TRANSFER")) {
    return true;
  }
  const m = merchant.toLowerCase();
  return CARD_PAYMENT_DESC_KEYWORDS.some((kw) => m.includes(kw));
}

/**
 * Strict credit-card payment detector for bank checking/savings accounts.
 * Never classifies generic bank transfers, P2P, rent, or utility payments
 * as "Credit Card Payment".
 */
export function isBankCreditCardPaymentSignal(
  merchant: string,
  category?: string,
  pfcCode?: string
): boolean {
  const catLower = (category ?? "").trim().toLowerCase();
  if (catLower === "credit card payment") return true;

  const pfc = (pfcCode ?? "").toUpperCase();
  if (pfc.includes("CREDIT_CARD_PAYMENT")) return true;

  const m = merchant.toLowerCase();
  return STRICT_BANK_CARD_PAYMENT_KEYWORDS.some((kw) => m.includes(kw));
}

/**
 * Prevents pulling credit-card-side payment credits when syncing both bank
 * and credit card connections (only the bank-side payment outflow is kept).
 */
export function shouldSkipSyncedCardPayment(opts: {
  isCardAccount: boolean;
  isInflow: boolean;
  merchant: string;
  category?: string;
  pfcPrimary?: string;
}): boolean {
  if (!opts.isCardAccount || !opts.isInflow) return false;
  if (isCreditCardPaymentSignal(opts.merchant, opts.category, opts.pfcPrimary)) {
    return true;
  }
  const cat = (opts.category ?? "").trim().toLowerCase();
  return cat === "income" || cat === "other" || cat === "uncategorized";
}
