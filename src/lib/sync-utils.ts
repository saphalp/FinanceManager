import type { ConnectionRecord } from "./types.ts";

export const AUTO_SYNC_INTERVAL_MINUTES = 30;

export function isConnectionStale(
  lastSyncedAt: string | null | undefined,
  minAgeMinutes = AUTO_SYNC_INTERVAL_MINUTES,
  nowMs = Date.now()
): boolean {
  if (minAgeMinutes <= 0) return true;
  if (!lastSyncedAt) return true;
  const parsed = Date.parse(lastSyncedAt);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed >= minAgeMinutes * 60_000;
}

export function hasStaleConnections(
  connections: ConnectionRecord[],
  minAgeMinutes = AUTO_SYNC_INTERVAL_MINUTES,
  nowMs = Date.now()
): boolean {
  return connections.some(
    (c) =>
      (c.provider === "plaid" || c.provider === "simplefin") &&
      isConnectionStale(c.lastSyncedAt, minAgeMinutes, nowMs)
  );
}

export function getLatestSyncTimestamp(connections: ConnectionRecord[]): string | null {
  let latestMs = -1;
  let latestIso: string | null = null;
  for (const c of connections) {
    if (!c.lastSyncedAt) continue;
    const ms = Date.parse(c.lastSyncedAt);
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms;
      latestIso = c.lastSyncedAt;
    }
  }
  return latestIso;
}

export function formatRelativeSyncAge(
  isoTimestamp: string | null,
  nowMs = Date.now()
): string {
  if (!isoTimestamp) return "Never synced";
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return "Never synced";
  const diffMin = Math.max(0, Math.floor((nowMs - ms) / 60_000));
  if (diffMin < 1) return "Synced just now";
  if (diffMin < 60) return `Synced ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Synced ${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `Synced ${diffDays}d ago`;
}

export function isSyncedTransactionNote(notes: string | null | undefined): boolean {
  return notes === "Synced" || notes === "Synced (Pending)";
}

export interface PlaidSyncRawTransaction {
  transaction_id: string;
  account_id: string;
  date: string;
  name: string;
  merchant_name?: string | null;
  amount: number;
  pending?: boolean;
  pending_transaction_id?: string | null;
  personal_finance_category?: { primary?: string; detailed?: string } | null;
}

export interface PlaidSyncPage {
  added?: PlaidSyncRawTransaction[];
  modified?: PlaidSyncRawTransaction[];
  removed?: Array<{ transaction_id?: string | null }>;
  next_cursor?: string;
  has_more?: boolean;
}

export interface FoldedPlaidSyncResult {
  added: PlaidSyncRawTransaction[];
  modified: PlaidSyncRawTransaction[];
  removedTransactionIds: string[];
}

/**
 * Folds one or more paginated Plaid `/transactions/sync` responses into net
 * added, modified, and removed transaction sets, ensuring replaced pending
 * transactions (`removed` and `pending_transaction_id`) are cleaned up.
 */
export function foldPlaidSyncPages(pages: PlaidSyncPage[]): FoldedPlaidSyncResult {
  const addedMap = new Map<string, PlaidSyncRawTransaction>();
  const modifiedMap = new Map<string, PlaidSyncRawTransaction>();
  const removedSet = new Set<string>();

  for (const page of pages) {
    for (const t of page.added ?? []) {
      if (!t.transaction_id) continue;
      removedSet.delete(t.transaction_id);
      if (modifiedMap.has(t.transaction_id)) {
        modifiedMap.set(t.transaction_id, t);
      } else {
        addedMap.set(t.transaction_id, t);
      }
      if (t.pending_transaction_id) {
        removedSet.add(t.pending_transaction_id);
        addedMap.delete(t.pending_transaction_id);
        modifiedMap.delete(t.pending_transaction_id);
      }
    }

    for (const t of page.modified ?? []) {
      if (!t.transaction_id) continue;
      removedSet.delete(t.transaction_id);
      addedMap.delete(t.transaction_id);
      modifiedMap.set(t.transaction_id, t);
      if (t.pending_transaction_id) {
        removedSet.add(t.pending_transaction_id);
        addedMap.delete(t.pending_transaction_id);
        modifiedMap.delete(t.pending_transaction_id);
      }
    }

    for (const r of page.removed ?? []) {
      const id = r.transaction_id?.trim();
      if (!id) continue;
      removedSet.add(id);
      addedMap.delete(id);
      modifiedMap.delete(id);
    }
  }

  return {
    added: Array.from(addedMap.values()),
    modified: Array.from(modifiedMap.values()),
    removedTransactionIds: Array.from(removedSet),
  };
}

export function deduplicateByExternalId<T extends { externalId: string }>(items: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of items) {
    map.set(item.externalId, item);
  }
  return Array.from(map.values());
}

export interface PendingMatchCandidate {
  id: number;
  accountKey: string;
  type: string;
  amount: number;
  date: string;
  merchantNorm: string;
}

export interface PostedMatchCandidate {
  accountKey: string;
  type: string;
  amount: number;
  date: string;
  merchantNorm: string;
}

export function findSupersededPendingIds(
  postedTxs: PostedMatchCandidate[],
  pendingRows: PendingMatchCandidate[],
  maxDateDiffDays = 4
): number[] {
  const consumed = new Set<number>();
  const toDelete: number[] = [];

  for (const posted of postedTxs) {
    const postedMs = Date.parse(`${posted.date}T12:00:00Z`);
    if (!Number.isFinite(postedMs)) continue;

    for (const pending of pendingRows) {
      if (consumed.has(pending.id)) continue;
      if (pending.accountKey !== posted.accountKey) continue;
      if (pending.type !== posted.type) continue;
      if (Math.abs(pending.amount - posted.amount) >= 0.01) continue;

      const pendingMs = Date.parse(`${pending.date}T12:00:00Z`);
      if (!Number.isFinite(pendingMs)) continue;
      const diffDays = Math.abs(postedMs - pendingMs) / 86_400_000;
      if (diffDays > maxDateDiffDays) continue;

      const m1 = posted.merchantNorm;
      const m2 = pending.merchantNorm;
      const merchantMatches =
        m1 === m2 ||
        (m1.length >= 4 && m2.length >= 4 && (m1.includes(m2) || m2.includes(m1)));
      if (!merchantMatches) continue;

      consumed.add(pending.id);
      toDelete.push(pending.id);
      break;
    }
  }

  return toDelete;
}

export interface ManualPaymentTxCandidate {
  id: number;
  amount: number;
  date: string;
  merchant: string;
  notes?: string | null;
}

export interface SyncedPaymentTxCandidate {
  cardId?: number | null;
  cardName?: string | null;
  cardIssuer?: string | null;
  amount: number;
  date: string;
  merchant: string;
}

function normalizeWords(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !["payment", "to", "card", "credit", "thank", "you", "web", "ach", "epay", "autopay"].includes(w));
}

/**
 * Matches synced bank/card payment transactions against manual `"Payment to ..."` rows
 * created by `recordDebtPayment` (which have `external_id IS NULL`), returning the IDs
 * of manual placeholder rows that should be removed once the synced payment posts.
 */
export function findSupersededManualPaymentTxIds(
  syncedPayments: SyncedPaymentTxCandidate[],
  manualPaymentRows: ManualPaymentTxCandidate[],
  knownCards: Array<{ id: number; name: string; issuer?: string | null }> = [],
  maxLagDays = 7
): number[] {
  const cardById = new Map(knownCards.map((c) => [c.id, c]));
  const consumed = new Set<number>();
  const toDelete: number[] = [];

  for (const synced of syncedPayments) {
    const syncedMs = Date.parse(`${synced.date}T12:00:00Z`);
    if (!Number.isFinite(syncedMs)) continue;

    const linkedCard = synced.cardId != null ? cardById.get(synced.cardId) : undefined;
    const syncedTokens = new Set<string>([
      ...normalizeWords(synced.merchant),
      ...normalizeWords(synced.cardName ?? linkedCard?.name ?? ""),
      ...normalizeWords(synced.cardIssuer ?? linkedCard?.issuer ?? ""),
    ]);

    for (const manual of manualPaymentRows) {
      if (consumed.has(manual.id)) continue;
      if (Math.abs(manual.amount - synced.amount) > 0.02) continue;

      const manualMs = Date.parse(`${manual.date}T12:00:00Z`);
      if (!Number.isFinite(manualMs)) continue;
      const lagDays = (syncedMs - manualMs) / 86_400_000;
      if (lagDays < -1 || lagDays > maxLagDays) continue;

      const targetFromMerchant = manual.merchant.replace(/^payment\s+to\s+/i, "");
      const matchedKnownCard = knownCards.find((c) =>
        targetFromMerchant.toLowerCase().includes(c.name.toLowerCase()) ||
        c.name.toLowerCase().includes(targetFromMerchant.toLowerCase())
      );
      const manualTokens = new Set<string>([
        ...normalizeWords(targetFromMerchant),
        ...normalizeWords(matchedKnownCard?.name ?? ""),
        ...normalizeWords(matchedKnownCard?.issuer ?? ""),
      ]);

      const tokensOverlap = Array.from(manualTokens).some((t) => syncedTokens.has(t));
      const sameLinkedCard =
        matchedKnownCard != null &&
        synced.cardId != null &&
        matchedKnownCard.id === synced.cardId;

      if (sameLinkedCard || tokensOverlap || manualTokens.size === 0) {
        consumed.add(manual.id);
        toDelete.push(manual.id);
        break;
      }
    }
  }

  return toDelete;
}

/**
 * Prevents Plaid card sync from resetting `credit_cards.balance` upward during the
 * 1-5 day window between clicking "Log Payment" and when the payment actually settles,
 * without ever double-subtracting once Plaid already reflects the lower balance or synced tx.
 */
export function adjustSyncedCardBalanceForInFlightManualPayments(params: {
  incomingPlaidBalance: number;
  existingDbBalance: number;
  recentLogs: Array<{ amount: number; paidAt: string }>;
  syncedPaymentTxs: Array<{ amount: number; date: string }>;
  nowMs?: number;
  maxAgeDays?: number;
}): number {
  const {
    incomingPlaidBalance,
    existingDbBalance,
    recentLogs,
    syncedPaymentTxs,
    nowMs = Date.now(),
    maxAgeDays = 5,
  } = params;

  const remainingSyncedTxs = [...syncedPaymentTxs];
  let inFlightSum = 0;

  for (const log of recentLogs) {
    if (log.amount <= 0) continue;
    const paidMs = Date.parse(log.paidAt);
    if (!Number.isFinite(paidMs)) continue;
    const ageDays = (nowMs - paidMs) / 86_400_000;
    if (ageDays < -0.5 || ageDays > maxAgeDays) continue;

    const paidIso = log.paidAt.slice(0, 10);
    const paidDayMs = Date.parse(`${paidIso}T12:00:00Z`);
    const matchIdx = remainingSyncedTxs.findIndex((tx) => {
      if (Math.abs(tx.amount - log.amount) > 0.02) return false;
      const txMs = Date.parse(`${tx.date}T12:00:00Z`);
      if (!Number.isFinite(txMs) || !Number.isFinite(paidDayMs)) return false;
      const diffDays = (txMs - paidDayMs) / 86_400_000;
      return diffDays >= -1 && diffDays <= maxAgeDays + 2;
    });

    if (matchIdx >= 0) {
      remainingSyncedTxs.splice(matchIdx, 1);
      continue;
    }

    inFlightSum = Math.round((inFlightSum + log.amount) * 100) / 100;
  }

  if (
    inFlightSum > 0 &&
    incomingPlaidBalance >= existingDbBalance + inFlightSum - 0.02
  ) {
    return Math.max(0, Math.round((incomingPlaidBalance - inFlightSum) * 100) / 100);
  }
  return incomingPlaidBalance;
}
