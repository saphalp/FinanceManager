import { NextRequest, NextResponse } from "next/server";
import { deletePersonalDebt, recordDebtPayment, upsertPersonalDebt } from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (body.action === "record_payment") {
      const state = await recordDebtPayment(
        body.targetType,
        Number(body.targetId),
        Number(body.amount),
        String(body.note ?? "")
      );
      return NextResponse.json(state);
    }
    const state = await upsertPersonalDebt(body);
    return NextResponse.json(state);
  } catch (err) {
    console.error("POST /api/debts error:", err);
    return NextResponse.json({ error: "Failed to update debt" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const idParam = req.nextUrl.searchParams.get("id");
    if (!idParam) {
      return NextResponse.json({ error: "Missing personal debt id" }, { status: 400 });
    }
    const state = await deletePersonalDebt(Number(idParam));
    return NextResponse.json(state);
  } catch (err) {
    console.error("DELETE /api/debts error:", err);
    return NextResponse.json({ error: "Failed to delete personal debt" }, { status: 500 });
  }
}
