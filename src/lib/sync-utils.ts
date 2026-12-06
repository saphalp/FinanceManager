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
