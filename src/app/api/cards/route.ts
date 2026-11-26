import { NextRequest, NextResponse } from "next/server";
import { deleteCreditCard, upsertCreditCard } from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const state = await upsertCreditCard(body);
    return NextResponse.json(state);
  } catch (err) {
    console.error("POST /api/cards error:", err);
    return NextResponse.json({ error: "Failed to save credit card" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const idParam = req.nextUrl.searchParams.get("id");
    if (!idParam) {
      return NextResponse.json({ error: "Missing card id" }, { status: 400 });
    }
    const state = await deleteCreditCard(Number(idParam));
    return NextResponse.json(state);
  } catch (err) {
    console.error("DELETE /api/cards error:", err);
    return NextResponse.json({ error: "Failed to delete credit card" }, { status: 500 });
  }
}
