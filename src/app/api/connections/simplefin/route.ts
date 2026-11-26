import { NextRequest, NextResponse } from "next/server";
import { claimAndSyncSimpleFin, syncSimpleFinConnection } from "@/lib/bank-sync";
import { clearDummySampleData } from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (body.clearDummy) {
      await clearDummySampleData();
    }
    if (body.setupToken) {
      const state = await claimAndSyncSimpleFin(String(body.setupToken));
      return NextResponse.json(state);
    }
    if (body.connectionId) {
      const state = await syncSimpleFinConnection(Number(body.connectionId));
      return NextResponse.json(state);
    }
    return NextResponse.json({ error: "Provide setupToken or connectionId" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "SimpleFIN sync failed" },
      { status: 500 }
    );
  }
}
