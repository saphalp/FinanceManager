import type { CategoryRule, Transaction } from "./types.ts";
import {
  getEffectiveSplits,
  guessKeywordCategory,
  normalizeMerchantKey,
} from "./spending-engine.ts";

export interface CategoryPrediction {
  category: string;
  confidence: number;
  source: "rule" | "model" | "fallback" | "keyword";
  runnerUpCategory: string | null;
  matchedSignals: string[];
}

export interface TrainedCategoryModel {
  categories: string[];
  totalSamples: number;
  categoryWeightSums: Map<string, number>;
  categoryFeatureTotals: Map<string, number>;
  featureWeightsByCategory: Map<string, Map<string, number>>;
  vocabularySize: number;
  merchantTokensKnown: Set<string>;
}

const EXCLUDED_TRAINING_CATEGORIES = new Set([
  "",
  "Uncategorized",
  "Other",
  "Income",
  "Debt Payment",
  "Credit Card Payment",
  "Transfer",
]);

const LAPLACE_ALPHA = 0.5;

function amountTier(amount: number): string {
  if (amount < 15) return "micro";
  if (amount < 50) return "small";
  if (amount < 175) return "mid";
  if (amount < 600) return "large";
  return "jumbo";
}

export function extractTransactionFeatures(input: {
  merchant: string;
  amount: number;
  accountName?: string;
}): Array<{ key: string; weight: number; isMerchant: boolean }> {
  const norm = normalizeMerchantKey(input.merchant);
  const words = norm.split(" ").filter((w) => w.length >= 2);
  const seen = new Map<string, { weight: number; isMerchant: boolean }>();

  const add = (key: string, weight: number, isMerchant: boolean) => {
    const existing = seen.get(key);
    if (!existing || weight > existing.weight) {
      seen.set(key, { weight, isMerchant });
    }
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    add(`w:${w}`, 2.0, true);

    if (w.length >= 5) {
      add(`p4:${w.slice(0, 4)}`, 1.0, true);
    }

    if (w.length >= 4) {
      const limit = Math.min(w.length - 2, 8);
      for (let j = 0; j < limit; j++) {
        add(`c3:${w.slice(j, j + 3)}`, 0.55, true);
      }
    }

    if (i + 1 < words.length) {
      add(`bg:${w}_${words[i + 1]}`, 2.6, true);
    }
  }

  if (words.length === 0 && input.merchant.trim()) {
    add(`raw:${input.merchant.trim().toLowerCase()}`, 2.0, true);
  }

  const acct = input.accountName?.trim().toLowerCase();
  if (acct) {
    add(`acct:${acct}`, 0.9, false);
  }

  if (Number.isFinite(input.amount) && input.amount > 0) {
    add(`amt:${amountTier(input.amount)}`, 0.65, false);
  }

  return Array.from(seen.entries()).map(([key, v]) => ({
    key,
    weight: v.weight,
    isMerchant: v.isMerchant,
  }));
}

export function trainCategoryClassifier(
  transactions: Transaction[],
  rules: CategoryRule[] = []
): TrainedCategoryModel {
  const categoryWeightSums = new Map<string, number>();
  const categoryFeatureTotals = new Map<string, number>();
  const featureWeightsByCategory = new Map<string, Map<string, number>>();
  const vocabulary = new Set<string>();
  const merchantTokensKnown = new Set<string>();

  let totalSamples = 0;

  const addSample = (
    features: Array<{ key: string; weight: number; isMerchant: boolean }>,
    category: string,
    sampleWeight: number
  ) => {
    if (EXCLUDED_TRAINING_CATEGORIES.has(category)) return;
    totalSamples++;
    categoryWeightSums.set(category, (categoryWeightSums.get(category) ?? 0) + sampleWeight);

    let catMap = featureWeightsByCategory.get(category);
    if (!catMap) {
      catMap = new Map<string, number>();
      featureWeightsByCategory.set(category, catMap);
    }

    let featSum = categoryFeatureTotals.get(category) ?? 0;
    for (const f of features) {
      const w = f.weight * sampleWeight;
      catMap.set(f.key, (catMap.get(f.key) ?? 0) + w);
      featSum += w;
      vocabulary.add(f.key);
      if (f.isMerchant) merchantTokensKnown.add(f.key);
    }
    categoryFeatureTotals.set(category, featSum);
  };

  // Sort chronologically so more recent labeling decisions receive higher weight
  const expenses = transactions
    .filter((t) => t.type === "expense")
    .sort((a, b) => a.date.localeCompare(b.date));

  const n = Math.max(1, expenses.length);
  for (let idx = 0; idx < expenses.length; idx++) {
    const tx = expenses[idx];
    const recencyMultiplier = 0.85 + 0.65 * ((idx + 1) / n); // 0.85 .. 1.5
    const manualBoost =
      tx.notes !== "Synced" && tx.notes !== "CSV Import" ? 1.6 : 1.0;

    const features = extractTransactionFeatures({
      merchant: tx.merchant,
      amount: tx.amount,
      accountName: tx.accountName,
    });

    const splits = getEffectiveSplits(tx);
    const totalSplitAmt = splits.reduce((s, sp) => s + sp.amount, 0) || tx.amount || 1;
    for (const sp of splits) {
      const ratio = Math.max(0.1, sp.amount / totalSplitAmt);
      addSample(features, sp.category, recencyMultiplier * manualBoost * ratio);
    }
  }

  // Incorporate saved rules into the statistical prior so rules reinforce similar merchants too
  for (const rule of rules) {
    const features = extractTransactionFeatures({
      merchant: rule.merchantPattern,
      amount: 0,
    });
    addSample(features, rule.category, 3.0);
  }

  return {
    categories: Array.from(categoryWeightSums.keys()).sort(),
    totalSamples,
    categoryWeightSums,
    categoryFeatureTotals,
    featureWeightsByCategory,
    vocabularySize: Math.max(1, vocabulary.size),
    merchantTokensKnown,
  };
}

export function predictCategoryFromModel(
  model: TrainedCategoryModel,
  input: { merchant: string; amount: number; accountName?: string }
): {
  category: string;
  confidence: number;
  runnerUpCategory: string | null;
  matchedSignals: string[];
  hasMerchantMatch: boolean;
} | null {
  if (model.categories.length === 0 || model.totalSamples < 2) {
    return null;
  }

  const features = extractTransactionFeatures(input);
  const merchantSignals = features.filter(
    (f) => f.isMerchant && model.merchantTokensKnown.has(f.key)
  );
  const hasMerchantMatch = merchantSignals.length > 0;

  if (!hasMerchantMatch && features.length === 0) {
    return null;
  }

  const totalCategoryWeight = Array.from(model.categoryWeightSums.values()).reduce(
    (s, v) => s + v,
    0
  );
  if (totalCategoryWeight <= 0) return null;

  const scores: Array<{ category: string; logScore: number }> = [];
  for (const category of model.categories) {
    const catPrior = (model.categoryWeightSums.get(category) ?? 0) / totalCategoryWeight;
    let logScore = Math.log(Math.max(1e-9, catPrior));
    const catFeatureMap = model.featureWeightsByCategory.get(category);
    const denom =
      (model.categoryFeatureTotals.get(category) ?? 0) +
      LAPLACE_ALPHA * model.vocabularySize;

    for (const f of features) {
      const count = catFeatureMap?.get(f.key) ?? 0;
      const likelihood = (count + LAPLACE_ALPHA) / denom;
      logScore += f.weight * Math.log(likelihood);
    }
    scores.push({ category, logScore });
  }

  scores.sort((a, b) => b.logScore - a.logScore);
  const maxLog = scores[0].logScore;
  const exps = scores.map((s) => ({
    category: s.category,
    val: Math.exp(Math.max(-50, s.logScore - maxLog)),
  }));
  const expSum = exps.reduce((s, e) => s + e.val, 0) || 1;

  const best = exps[0];
  const runnerUp = exps[1] ?? null;
  const confidence = Math.round((best.val / expSum) * 1000) / 1000;

  return {
    category: best.category,
    confidence,
    runnerUpCategory: runnerUp ? runnerUp.category : null,
    matchedSignals: merchantSignals
      .filter((m) => m.key.startsWith("w:") || m.key.startsWith("bg:"))
      .map((m) => m.key.replace(/^(w:|bg:)/, "").replace(/_/g, " "))
      .slice(0, 4),
    hasMerchantMatch,
  };
}

export function classifyExpenseTransaction(
  input: {
    merchant: string;
    amount: number;
    accountName?: string;
    fallbackCategory?: string;
  },
  rules: CategoryRule[],
  model: TrainedCategoryModel
): CategoryPrediction {
  const normMerchant = normalizeMerchantKey(input.merchant);
  const rawLower = input.merchant.toLowerCase();

  // 1. Exact saved user rules always win
  const sortedRules = [...rules].sort(
    (a, b) => b.merchantPattern.length - a.merchantPattern.length
  );
  for (const rule of sortedRules) {
    const pattern = rule.merchantPattern.toLowerCase().trim();
    if (!pattern) continue;
    if (normMerchant.includes(pattern) || rawLower.includes(pattern)) {
      return {
        category: rule.category,
        confidence: 1,
        source: "rule",
        runnerUpCategory: null,
        matchedSignals: [pattern],
      };
    }
  }

  // 2. Learned statistical classifier from user's transaction history
  const ml = predictCategoryFromModel(model, input);
  const fb = (input.fallbackCategory ?? "").trim();
  const hasExplicitFallback =
    Boolean(fb) && fb !== "Other" && fb !== "Uncategorized";

  if (ml && ml.hasMerchantMatch) {
    const threshold = hasExplicitFallback ? 0.65 : 0.52;
    if (ml.confidence >= threshold) {
      return {
        category: ml.category,
        confidence: ml.confidence,
        source: "model",
        runnerUpCategory: ml.runnerUpCategory,
        matchedSignals: ml.matchedSignals,
      };
    }
  }

  // 3. Explicit non-Other fallback (e.g. bank/CSV category)
  if (hasExplicitFallback) {
    return {
      category: fb,
      confidence: 0.5,
      source: "fallback",
      runnerUpCategory: ml?.category ?? null,
      matchedSignals: [],
    };
  }

  // 4. Static keyword guesser fallback
  const kw = guessKeywordCategory(input.merchant);
  return {
    category: kw,
    confidence: kw === "Uncategorized" ? 0 : 0.45,
    source: "keyword",
    runnerUpCategory: ml?.category ?? null,
    matchedSignals: [],
  };
}
