import { NextRequest, NextResponse } from "next/server";
import { contributeToGoal, deleteGoal, upsertGoal } from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (body.action === "contribute") {
      const state = await contributeToGoal(Number(body.id), Number(body.amount));
      return NextResponse.json(state);
    }
    const state = await upsertGoal(body);
    return NextResponse.json(state);
  } catch (err) {
    console.error("POST /api/goals error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save goal" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing goal id" }, { status: 400 });
    const state = await deleteGoal(Number(id));
    return NextResponse.json(state);
  } catch (err) {
    console.error("DELETE /api/goals error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete goal" },
      { status: 500 }
    );
  }
}
