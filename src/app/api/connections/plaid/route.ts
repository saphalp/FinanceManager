import { NextRequest, NextResponse } from "next/server";
import {
  createPlaidLinkToken,
  exchangeAndSyncPlaid,
  syncPlaidConnection,
} from "@/lib/bank-sync";
import { clearDummySampleData } from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (body.action === "create_link_token") {
      const linkToken = await createPlaidLinkToken();
      return NextResponse.json({ linkToken });
    }
    if (body.action === "exchange_public_token") {
      if (body.clearDummy) await clearDummySampleData();
      const state = await exchangeAndSyncPlaid(
        String(body.publicToken),
        String(body.institutionName ?? "Plaid Institution")
      );
      return NextResponse.json(state);
    }
    if (body.action === "sync") {
      const state = await syncPlaidConnection(Number(body.connectionId));
      return NextResponse.json(state);
    }
    return NextResponse.json({ error: "Invalid Plaid action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Plaid request failed" },
      { status: 500 }
    );
  }
}
