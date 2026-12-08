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
