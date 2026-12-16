import type { BankAccount, CreditCard, Transaction } from "./types.ts";
import {
  inferCategoryFromMerchant,
  isBankCreditCardPaymentSignal,
  isCreditCardPaymentSignal,
  isPaymentCategory,
  isTransferCategory,
} from "./categories.ts";

export type FlowTransactionType = "expense" | "income" | "payment" | "transfer";

export interface OwnBankAccountRef {
  id?: number | null;
  name: string;
  institution?: string;
  last4?: string;
  accountType?: string;
}

export interface ClassifyFlowInput {
  merchant: string;
  category?: string;
  amount: number;
  direction: "inflow" | "outflow";
  isCardAccount: boolean;
  isInvestmentAccount?: boolean;
  pfcPrimary?: string;
  pfcDetailed?: string;
  ownAccounts?: OwnBankAccountRef[];
  currentAccountId?: number | null;
  currentAccountName?: string;
}

export interface ClassifyFlowResult {
  type: FlowTransactionType;
  category: string;
  reason: string;
}

const STRONG_INCOME_KEYWORDS = [
  "direct deposit",
  "dir dep",
  "payroll",
  "salary",
  "paycheck",
  "wage",
  "adp",
  "gusto",
  "paychex",
  "workday",
  "employer",
  "irs treas",
  "tax refund",
  "state refund",
  "interest payment",
  "interest earned",
  "interest credit",
  "apy interest",
  "savings interest",
  "dividend",
  "cashback reward",
  "cash back",
  "rebate",
];

const P2P_KEYWORDS = [
  "venmo",
  "zelle",
  "cash app",
  "cashapp",
  "square cash",
  "paypal",
  "apple cash",
  "western union",
];

const EXPLICIT_SELF_TRANSFER_PATTERNS: RegExp[] = [
  /\b(internal|online|internet|acct|account|funds|electronic|bank|self|external|web|mobile)\s+(transfer|xfer|trnsfr)\b/i,
  /\b(transfer|xfer|trnsfr)\s+(to|from)\s+(sav|savings|chk|checking|check|mma|money market|brokerage|invest|investment|acct|account|external|chase|ally|capital one|sofi|discover|bofa|bank of america|wells fargo|citi|us\s*bank|fidelity|schwab|vanguard|robinhood)\b/i,
  /\b(to|from)\s+(sav|savings|chk|checking|money market)\b/i,
  /\b(savings|checking|chk|sav)\s+(transfer|xfer|trnsfr)\b/i,
  /\bkeep the change\b/i,
  /\bround[- ]?up transfer\b/i,
  /\bauto[- ]?save\b/i,
  /\bach\s+(transfer|xfer|trnsfr)\b/i,
  /\bext(?:ernal)?\s+(transfer|xfer|trnsfr)\b/i,
  /\bbrokerage\s+(transfer|deposit|withdrawal)\b/i,
  /\b(robinhood|fidelity|schwab|vanguard|wealthfront|betterment|etrade)\s+(transfer|ach|deposit|withdrawal|funds)\b/i,
];

const PLAID_EXPLICIT_TRANSFER_DETAILED = new Set([
  "TRANSFER_IN_ACCOUNT_TRANSFER",
  "TRANSFER_OUT_ACCOUNT_TRANSFER",
  "TRANSFER_IN_SAVINGS",
  "TRANSFER_OUT_SAVINGS",
  "TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS",
  "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS",
]);

const TRANSFER_OR_BANK_SIGNAL_RE =
  /\b(transfer|xfer|trnsfr|ach|wire|ext|external|electronic|deposit|withdrawal|savings|checking|sav|chk|brokerage|funding|sweep|zelle|venmo|cash\s*app|cashapp|paypal|apple cash)\b/i;

const GENERIC_ACCOUNT_WORDS = new Set([
  "bank",
  "checking",
  "savings",
  "primary checking",
  "high-yield savings",
  "investment",
  "brokerage",
  "account",
  "card",
  "credit card",
]);

const GENERIC_CATEGORIES = new Set(["", "uncategorized", "other", "income", "transfer"]);

export function isStrongIncomeSignal(
  merchant: string,
  pfcPrimary?: string,
  pfcDetailed?: string
): boolean {
  const p = (pfcPrimary ?? "").toUpperCase();
  const d = (pfcDetailed ?? "").toUpperCase();
  if (p === "INCOME" || d.startsWith("INCOME_")) return true;
  const m = merchant.toLowerCase();
  return STRONG_INCOME_KEYWORDS.some((kw) => m.includes(kw));
}

export function isP2PSignal(merchant: string): boolean {
  const m = merchant.toLowerCase();
  return P2P_KEYWORDS.some((kw) => m.includes(kw));
}

function mentionsAnotherOwnAccount(
  merchant: string,
  ownAccounts: OwnBankAccountRef[] | undefined,
  currentAccountId?: number | null,
  currentAccountName?: string
): boolean {
  if (!ownAccounts || ownAccounts.length === 0) return false;
  const mLower = merchant.toLowerCase();
  const hasChannelCue =
    /\b(transfer|xfer|trnsfr|ach|ext|external|electronic|p2p|funding|deposit|withdrawal|to|from)\b/i.test(
      merchant
    );
  if (!hasChannelCue) return false;

  const curNameLower = (currentAccountName ?? "").trim().toLowerCase();
  const curAccount = ownAccounts.find(
    (acct) =>
      (currentAccountId != null && acct.id != null && acct.id === currentAccountId) ||
      (curNameLower !== "" && acct.name.trim().toLowerCase() === curNameLower)
  );
  const curInstLower = (curAccount?.institution ?? "").trim().toLowerCase();

  for (const acct of ownAccounts) {
    const isSame =
      (currentAccountId != null && acct.id != null && acct.id === currentAccountId) ||
      (curNameLower !== "" && acct.name.trim().toLowerCase() === curNameLower);
    if (isSame) continue;

    const inst = (acct.institution ?? "").trim().toLowerCase();
    // Only treat institution mention as another-account reference when it's not the current bank's own name
    if (
      inst.length >= 4 &&
      inst !== curInstLower &&
      !GENERIC_ACCOUNT_WORDS.has(inst) &&
      mLower.includes(inst)
    ) {
      return true;
    }

    const acctName = acct.name.trim().toLowerCase();
    if (acctName.length >= 5 && !GENERIC_ACCOUNT_WORDS.has(acctName) && mLower.includes(acctName)) {
      return true;
    }

    const last4 = (acct.last4 ?? "").trim();
    if (/^\d{4}$/.test(last4) && last4 !== "0000" && mLower.includes(last4)) {
      return true;
    }
  }
  return false;
}

export function isExplicitSelfTransferSignal(opts: {
  merchant: string;
  pfcPrimary?: string;
  pfcDetailed?: string;
  ownAccounts?: OwnBankAccountRef[];
  currentAccountId?: number | null;
  currentAccountName?: string;
}): boolean {
  const { merchant, pfcPrimary, pfcDetailed } = opts;
  if (isStrongIncomeSignal(merchant, pfcPrimary, pfcDetailed)) return false;
  if (isBankCreditCardPaymentSignal(merchant, "", pfcDetailed || pfcPrimary)) return false;
  if (isP2PSignal(merchant)) return false;

  const d = (pfcDetailed ?? "").toUpperCase();
  if (d === "TRANSFER_OUT_WITHDRAWAL" || /\batm\b/i.test(merchant)) {
    return false;
  }
  if (PLAID_EXPLICIT_TRANSFER_DETAILED.has(d)) {
    return true;
  }

  if (EXPLICIT_SELF_TRANSFER_PATTERNS.some((re) => re.test(merchant))) {
    return true;
  }

  if (
    mentionsAnotherOwnAccount(
      merchant,
      opts.ownAccounts,
      opts.currentAccountId,
      opts.currentAccountName
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Classifies a single bank, card, or investment transaction into
 * `expense`, `income`, `payment`, or `transfer` before cross-account pairing.
 */
export function classifyTransactionFlow(input: ClassifyFlowInput): ClassifyFlowResult {
  const rawCategory = (input.category ?? "").trim();
  const desc = input.merchant.trim();
  const pfc = (input.pfcPrimary ?? "").toUpperCase();
  const pfcDet = (input.pfcDetailed ?? "").toUpperCase();

  if (isTransferCategory(rawCategory)) {
    return { type: "transfer", category: "Transfer", reason: "explicit_transfer_category" };
  }

  if (input.isCardAccount) {
    if (input.direction === "inflow") {
      // Never treat credit card inflows (payments or merchant refunds) as income
      const isCardPay = isCreditCardPaymentSignal(desc, rawCategory, pfc);
      return {
        type: "payment",
        category: isCardPay ? "Credit Card Payment" : rawCategory || "Uncategorized",
        reason: isCardPay ? "card_payment_inflow" : "card_refund_inflow",
      };
    }
    const guessed = rawCategory || inferCategoryFromMerchant(desc);
    return {
      type: "expense",
      category: guessed,
      reason: "card_purchase",
    };
  }

  // Non-card (checking / savings / investment / cash) account
  if (input.direction === "outflow") {
    if (
      isPaymentCategory(rawCategory) ||
      isBankCreditCardPaymentSignal(desc, rawCategory, pfcDet || pfc)
    ) {
      const cat = isPaymentCategory(rawCategory) ? rawCategory : "Credit Card Payment";
      return { type: "payment", category: cat, reason: "bank_debt_payment" };
    }
    if (
      pfcDet.includes("CAR_PAYMENT") ||
      /\bauto loan\b|\bcar loan\b/i.test(desc)
    ) {
      return { type: "payment", category: "Auto Loan", reason: "auto_loan_payment" };
    }
    if (/\biou\b|\bpayback\b|\bpaid back\b/i.test(desc)) {
      return { type: "payment", category: "IOU Payment", reason: "iou_payment" };
    }
  }

  if (input.direction === "inflow" && isStrongIncomeSignal(desc, pfc, pfcDet)) {
    return { type: "income", category: "Income", reason: "strong_income_signal" };
  }

  if (
    isExplicitSelfTransferSignal({
      merchant: desc,
      pfcPrimary: pfc,
      pfcDetailed: pfcDet,
      ownAccounts: input.ownAccounts,
      currentAccountId: input.currentAccountId,
      currentAccountName: input.currentAccountName,
    })
  ) {
    return { type: "transfer", category: "Transfer", reason: "self_transfer_signal" };
  }

  if (input.direction === "inflow") {
    const cat =
      rawCategory && rawCategory.toLowerCase() !== "uncategorized" && rawCategory.toLowerCase() !== "other"
        ? rawCategory
        : "Income";
    return { type: "income", category: cat, reason: "bank_inflow" };
  }

  const guessedOutCat =
    rawCategory && rawCategory.toLowerCase() !== "income"
      ? rawCategory
      : inferCategoryFromMerchant(desc);
  return {
    type: "expense",
    category: guessedOutCat || "Uncategorized",
    reason: "bank_outflow",
  };
}

function extractP2PCounterparty(merchant: string): string {
  const m = merchant.toLowerCase();
  const match = m.match(/\b(?:to|from)\s+([a-z][a-z0-9]{1,20})\b/);
  if (!match) return "";
  const token = match[1];
  if (
    [
      "bank",
      "checking",
      "savings",
      "acct",
      "account",
      "card",
      "self",
      "me",
      "my",
    ].includes(token)
  ) {
    return "";
  }
  return token;
}

function hasTransferOrBankSignal(
  tx: Transaction,
  ownAccounts: OwnBankAccountRef[],
  currentAccountId: number | null
): boolean {
  if (tx.type === "transfer" || isTransferCategory(tx.category)) return true;
  if (TRANSFER_OR_BANK_SIGNAL_RE.test(tx.merchant)) return true;
  return mentionsAnotherOwnAccount(tx.merchant, ownAccounts, currentAccountId, tx.accountName);
}

export interface TransferReconcileUpdate {
  id: number;
  type: "transfer";
  category: "Transfer";
}

export interface TransferPairMatch {
  outflowId: number;
  inflowId: number;
  amount: number;
  deltaDays: number;
  score: number;
}

export interface ReconcileTransfersResult {
  updates: TransferReconcileUpdate[];
  pairs: TransferPairMatch[];
  reconciledTransactions: Transaction[];
}

/**
 * Pairs matching outflow/inflow legs across distinct user-owned bank/investment
 * accounts (same amount within $0.01, inflow within -1..+5 days of outflow)
 * and promotes both legs to `type: "transfer"`, `category: "Transfer"`.
 */
export function reconcileInternalTransfers(
  transactions: Transaction[],
  bankAccounts: BankAccount[],
  creditCards: CreditCard[],
  options?: {
    minDeltaDays?: number;
    maxDeltaDays?: number;
    healSingleLegTransfers?: boolean;
    directionHints?: Map<number, "inflow" | "outflow">;
  }
): ReconcileTransfersResult {
  const minDeltaDays = options?.minDeltaDays ?? -1;
  const maxDeltaDays = options?.maxDeltaDays ?? 5;
  const healSingleLeg = options?.healSingleLegTransfers ?? true;
  const directionHints = options?.directionHints;

  const cardIdSet = new Set(creditCards.map((c) => c.id));
  const cardNameSet = new Set(creditCards.map((c) => c.name.trim().toLowerCase()));
  const bankById = new Map(bankAccounts.map((b) => [b.id, b] as const));
  const bankByLowerName = new Map(
    bankAccounts.map((b) => [b.name.trim().toLowerCase(), b] as const)
  );
  const ownAccounts: OwnBankAccountRef[] = bankAccounts.map((b) => ({
    id: b.id,
    name: b.name,
    institution: b.institution,
    last4: b.last4,
    accountType: b.accountType,
  }));

  const isCardTx = (tx: Transaction): boolean =>
    (tx.cardId != null && cardIdSet.has(tx.cardId)) ||
    cardNameSet.has(tx.accountName.trim().toLowerCase());

  const resolveBankKey = (tx: Transaction): { key: string; bankId: number | null } => {
    if (tx.accountId != null && bankById.has(tx.accountId)) {
      return { key: `bank:${tx.accountId}`, bankId: tx.accountId };
    }
    const matched = bankByLowerName.get(tx.accountName.trim().toLowerCase());
    if (matched) {
      return { key: `bank:${matched.id}`, bankId: matched.id };
    }
    if (tx.accountId != null) {
      return { key: `bank:${tx.accountId}`, bankId: tx.accountId };
    }
    return { key: `name:${tx.accountName.trim().toLowerCase()}`, bankId: null };
  };

  const working = transactions.map((tx) => ({ ...tx }));
  const updateMap = new Map<number, TransferReconcileUpdate>();

  type Candidate = {
    tx: Transaction;
    accountKey: string;
    bankId: number | null;
    ms: number;
    hasSignal: boolean;
    isGenericCat: boolean;
  };

  const outflows: Candidate[] = [];
  const inflows: Candidate[] = [];

  // Pass 1: Cross-account pairing (uses known direction of expense/income + explicit direction hints)
  for (const tx of working) {
    if (isCardTx(tx)) continue;
    if (tx.splits && tx.splits.length > 0) continue;
    if (tx.type === "payment" || isPaymentCategory(tx.category)) continue;

    const ms = Date.parse(`${tx.date}T12:00:00Z`);
    if (!Number.isFinite(ms)) continue;

    const { key: accountKey, bankId } = resolveBankKey(tx);
    const hasSignal = hasTransferOrBankSignal(tx, ownAccounts, bankId);
    const catLower = tx.category.trim().toLowerCase();
    const isGenericCat = GENERIC_CATEGORIES.has(catLower);
    const isUserFixedNonTransfer =
      tx.notes === "User categorized" && tx.type !== "transfer";
    if (isUserFixedNonTransfer) continue;

    const candidate: Candidate = {
      tx,
      accountKey,
      bankId,
      ms,
      hasSignal,
      isGenericCat,
    };

    const hint = directionHints?.get(tx.id);
    if (hint === "outflow" || (hint === undefined && tx.type === "expense")) {
      outflows.push(candidate);
    } else if (hint === "inflow" || (hint === undefined && tx.type === "income")) {
      if (!isStrongIncomeSignal(tx.merchant)) {
        inflows.push(candidate);
      }
    } else if (tx.type === "transfer") {
      const mLower = tx.merchant.toLowerCase();
      const hasInCue = /\bfrom\b|\bcredit\b|\bdeposit\b|\binflow\b/i.test(mLower);
      const hasOutCue = /\bto\b|\bdebit\b|\bwithdrawal\b|\boutflow\b/i.test(mLower);
      if (hasInCue && !hasOutCue) {
        inflows.push(candidate);
      } else if (hasOutCue && !hasInCue) {
        outflows.push(candidate);
      }
    }
  }

  const scoredPairs: Array<{
    out: Candidate;
    inn: Candidate;
    deltaDays: number;
    score: number;
  }> = [];

  for (const out of outflows) {
    for (const inn of inflows) {
      if (out.tx.id === inn.tx.id) continue;
      if (out.accountKey === inn.accountKey) continue;
      if (Math.abs(out.tx.amount - inn.tx.amount) > 0.01) continue;

      const deltaDays = (inn.ms - out.ms) / 86_400_000;
      if (deltaDays < minDeltaDays || deltaDays > maxDeltaDays) continue;

      // Reject known non-transfer merchant expense categories (unless explicitly a transfer/bank signal)
      if (!out.isGenericCat && !out.hasSignal) continue;
      if (!inn.isGenericCat && !inn.hasSignal) continue;

      // Reject conflicting distinct P2P recipients/senders (e.g. "Zelle to Jordan" vs "Zelle from Alex")
      if (isP2PSignal(out.tx.merchant) && isP2PSignal(inn.tx.merchant)) {
        const pOut = extractP2PCounterparty(out.tx.merchant);
        const pIn = extractP2PCounterparty(inn.tx.merchant);
        if (pOut && pIn && pOut !== pIn) continue;
      }

      const eitherAlreadyTransfer =
        out.tx.type === "transfer" || inn.tx.type === "transfer";
      const eitherHasSignal = out.hasSignal || inn.hasSignal;
      const bothGeneric = out.isGenericCat && inn.isGenericCat;
      if (!eitherAlreadyTransfer && !eitherHasSignal && !bothGeneric) continue;

      let score = 0;
      if (eitherAlreadyTransfer) score += 100;
      if (out.hasSignal) score += 50;
      if (inn.hasSignal) score += 50;
      if (deltaDays >= 0 && deltaDays <= 3) score += 30;
      score -= Math.abs(deltaDays) * 10;

      scoredPairs.push({ out, inn, deltaDays, score });
    }
  }

  scoredPairs.sort(
    (a, b) =>
      b.score - a.score ||
      Math.abs(a.deltaDays) - Math.abs(b.deltaDays) ||
      a.out.tx.id - b.out.tx.id
  );

  const usedIds = new Set<number>();
  const matchedPairs: TransferPairMatch[] = [];

  for (const p of scoredPairs) {
    if (usedIds.has(p.out.tx.id) || usedIds.has(p.inn.tx.id)) continue;
    usedIds.add(p.out.tx.id);
    usedIds.add(p.inn.tx.id);

    matchedPairs.push({
      outflowId: p.out.tx.id,
      inflowId: p.inn.tx.id,
      amount: p.out.tx.amount,
      deltaDays: p.deltaDays,
      score: p.score,
    });

    for (const leg of [p.out.tx, p.inn.tx]) {
      if (leg.notes === "User categorized") continue;
      if (leg.type !== "transfer" || leg.category !== "Transfer") {
        leg.type = "transfer";
        leg.category = "Transfer";
        updateMap.set(leg.id, { id: leg.id, type: "transfer", category: "Transfer" });
      }
    }
  }

  // Pass 2: Single-leg healing for unmatched explicit self-transfers
  if (healSingleLeg) {
    for (const tx of working) {
      if (tx.notes === "User categorized") continue;
      if (tx.splits && tx.splits.length > 0) continue;
      if (tx.type === "payment" || tx.type === "transfer") continue;
      if (isCardTx(tx)) continue;

      const { bankId } = resolveBankKey(tx);
      const direction =
        directionHints?.get(tx.id) ?? (tx.type === "income" ? "inflow" : "outflow");
      const classified = classifyTransactionFlow({
        merchant: tx.merchant,
        category: tx.category,
        amount: tx.amount,
        direction,
        isCardAccount: false,
        ownAccounts,
        currentAccountId: bankId,
        currentAccountName: tx.accountName,
      });

      if (classified.type === "transfer") {
        tx.type = "transfer";
        tx.category = "Transfer";
        updateMap.set(tx.id, { id: tx.id, type: "transfer", category: "Transfer" });
      }
    }
  }

  return {
    updates: Array.from(updateMap.values()),
    pairs: matchedPairs,
    reconciledTransactions: working,
  };
}
