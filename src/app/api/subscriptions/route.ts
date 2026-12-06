import { NextRequest, NextResponse } from "next/server";
import {
  updateSubscriptionVisibility,
  upsertManualSubscription,
} from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const state = await upsertManualSubscription({
      id: body.id ? String(body.id) : undefined,
      name: String(body.name ?? ""),
      amount: Number(body.amount ?? 0),
      cadence: body.cadence,
      group: body.group ? String(body.group) : "Memberships & Other",
      accountName: body.accountName ? String(body.accountName) : "Manual",
      nextDate: body.nextDate ? String(body.nextDate) : null,
      domain: body.domain ? String(body.domain) : null,
      replacesMerchantKey: body.replacesMerchantKey
        ? String(body.replacesMerchantKey)
        : null,
    });
    return NextResponse.json(state);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save subscription" },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const state = await updateSubscriptionVisibility({
      restoreMerchantKey: body.restoreMerchantKey
        ? String(body.restoreMerchantKey)
        : undefined,
      restoreAll: Boolean(body.restoreAll),
      restoreAlertId: body.restoreAlertId
        ? String(body.restoreAlertId)
        : undefined,
      restoreAllAlerts: Boolean(body.restoreAllAlerts),
    });
    return NextResponse.json(state);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update subscriptions" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id") ?? undefined;
    const merchantKey = req.nextUrl.searchParams.get("merchantKey") ?? undefined;
    const alertId = req.nextUrl.searchParams.get("alertId") ?? undefined;
    if (!id && !merchantKey && !alertId) {
      return NextResponse.json(
        { error: "Provide id, merchantKey, or alertId" },
        { status: 400 }
      );
    }
    const state = await updateSubscriptionVisibility({
      id,
      merchantKey,
      dismissAlertId: alertId,
    });
    return NextResponse.json(state);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to remove item" },
      { status: 400 }
    );
  }
}
