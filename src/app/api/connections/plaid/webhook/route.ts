import { NextRequest, NextResponse } from "next/server";
import { syncPlaidByItemId } from "@/lib/bank-sync";

export const maxDuration = 60;

const SYNCABLE_TRANSACTION_CODES = new Set([
  "SYNC_UPDATES_AVAILABLE",
  "INITIAL_UPDATE",
  "HISTORICAL_UPDATE",
  "DEFAULT_UPDATE",
]);

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      webhook_type?: string;
      webhook_code?: string;
      item_id?: string;
    };

    const type = String(body.webhook_type ?? "").toUpperCase();
    const code = String(body.webhook_code ?? "").toUpperCase();
    const itemId = String(body.item_id ?? "");

    const shouldSync =
      itemId &&
      ((type === "TRANSACTIONS" && SYNCABLE_TRANSACTION_CODES.has(code)) ||
        (type === "HOLDINGS" && code === "DEFAULT_UPDATE"));

    if (shouldSync) {
      await syncPlaidByItemId(itemId);
    }

    return NextResponse.json({ received: true, synced: Boolean(shouldSync) });
  } catch {
    // Always return 200 to prevent Plaid retry storms on transient errors
    return NextResponse.json({ received: true, synced: false });
  }
}
