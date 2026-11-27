import { NextRequest, NextResponse } from "next/server";
import {
  addTransaction,
  deleteCategoryRule,
  importTransactionsBulk,
  recategorizeTransaction,
  splitTransaction,
} from "@/lib/db";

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
      category: body.category ?? "Uncategorized",
      amount: Math.abs(Number(body.amount ?? 0)),
      type: body.type ?? "expense",
      notes: body.notes ?? "",
    });
    return NextResponse.json(state);
  } catch (err) {
    console.error("POST /api/transactions error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to record transaction" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    if (body.action === "recategorize") {
      const state = await recategorizeTransaction(
        Number(body.transactionId),
        String(body.category),
        body.alwaysRulePattern ? String(body.alwaysRulePattern) : null
      );
      return NextResponse.json(state);
    }
    if (body.action === "split") {
      const state = await splitTransaction(Number(body.transactionId), body.splits ?? []);
      return NextResponse.json(state);
    }
    if (body.action === "delete_rule") {
      const state = await deleteCategoryRule(Number(body.ruleId));
      return NextResponse.json(state);
    }
    return NextResponse.json({ error: "Unknown transaction action" }, { status: 400 });
  } catch (err) {
    console.error("PATCH /api/transactions error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update transaction" },
      { status: 500 }
    );
  }
}
