import { NextRequest, NextResponse } from "next/server";
import { clearDummySampleData } from "@/lib/db";
import { disconnectAndDeleteConnection } from "@/lib/bank-sync";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (body.action === "clear_dummy") {
      const state = await clearDummySampleData();
      return NextResponse.json(state);
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    const deleteData = req.nextUrl.searchParams.get("deleteData") === "true";
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
    const state = await disconnectAndDeleteConnection(Number(id), deleteData);
    return NextResponse.json(state);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to remove connection" },
      { status: 500 }
    );
  }
}
