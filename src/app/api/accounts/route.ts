import { NextRequest, NextResponse } from "next/server";
import { deleteBankAccount, upsertBankAccount } from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const state = await upsertBankAccount(body);
    return NextResponse.json(state);
  } catch (err) {
    console.error("POST /api/accounts error:", err);
    return NextResponse.json({ error: "Failed to save bank account" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const idParam = req.nextUrl.searchParams.get("id");
    if (!idParam) {
      return NextResponse.json({ error: "Missing account id" }, { status: 400 });
    }
    const state = await deleteBankAccount(Number(idParam));
    return NextResponse.json(state);
  } catch (err) {
    console.error("DELETE /api/accounts error:", err);
    return NextResponse.json({ error: "Failed to delete bank account" }, { status: 500 });
  }
}
