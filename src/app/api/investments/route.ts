import { NextRequest, NextResponse } from "next/server";
import { deleteManualHolding, upsertManualHolding } from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const state = await upsertManualHolding({
      id: body.id ? String(body.id) : undefined,
      ticker: String(body.ticker ?? ""),
      name: body.name ? String(body.name) : undefined,
      accountName: body.accountName ? String(body.accountName) : undefined,
      institution: body.institution ? String(body.institution) : undefined,
      securityType: body.securityType ? String(body.securityType) : undefined,
      quantity: Number(body.quantity ?? 0),
      price: Number(body.price ?? 0),
      costBasis:
        body.costBasis !== undefined && body.costBasis !== null && body.costBasis !== ""
          ? Number(body.costBasis)
          : null,
    });
    return NextResponse.json(state);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save holding" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing holding id" }, { status: 400 });
    }
    const state = await deleteManualHolding(id);
    return NextResponse.json(state);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete holding" },
      { status: 400 }
    );
  }
}
