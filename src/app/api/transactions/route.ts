import { NextRequest, NextResponse } from "next/server";
import { addTransaction, importTransactionsBulk } from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (Array.isArray(body.rows)) {
      const state = await importTransactionsBulk(body.rows);
      return NextResponse.json(state);
    }
    const state = await addTransaction({
      accountId: body.accountId ?? null,
      cardId: body.cardId ?? null,
      accountName: body.accountName ?? "Primary Checking",
      date: body.date ?? new Date().toISOString().slice(0, 10),
      merchant: body.merchant ?? "Transaction",
      category: body.category ?? "Other",
      amount: Math.abs(Number(body.amount ?? 0)),
      type: body.type ?? "expense",
      notes: body.notes ?? "",
    });
    return NextResponse.json(state);
  } catch (err) {
    console.error("POST /api/transactions error:", err);
    return NextResponse.json({ error: "Failed to record transaction" }, { status: 500 });
  }
}
