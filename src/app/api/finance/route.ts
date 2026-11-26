import { NextRequest, NextResponse } from "next/server";
import {
  deleteBudgetItem,
  getFinanceState,
  updateAutoLoan,
  updateTaxSettings,
  upsertBudgetItem,
} from "@/lib/db";

export async function GET() {
  try {
    const state = await getFinanceState();
    return NextResponse.json(state);
  } catch (err) {
    console.error("GET /api/finance error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load finance state" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    let state = await getFinanceState();

    if (body.taxSettings) {
      state = await updateTaxSettings(body.taxSettings);
    }
    if (body.autoLoan) {
      state = await updateAutoLoan(body.autoLoan);
    }
    if (body.budgetItem) {
      state = await upsertBudgetItem(body.budgetItem);
    }
    if (typeof body.deleteBudgetId === "number") {
      state = await deleteBudgetItem(body.deleteBudgetId);
    }

    return NextResponse.json(state);
  } catch (err) {
    console.error("PATCH /api/finance error:", err);
    return NextResponse.json({ error: "Failed to update finance settings" }, { status: 500 });
  }
}
