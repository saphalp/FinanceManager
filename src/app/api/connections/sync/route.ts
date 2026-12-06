import { NextRequest, NextResponse } from "next/server";
import { syncAllConnections } from "@/lib/bank-sync";
import { getSessionCookieName, isPasscodeLockEnabled, verifySessionToken } from "@/lib/auth";

export const maxDuration = 60;

async function isAuthorizedCronOrSession(req: NextRequest): Promise<boolean> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization")?.trim();
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return true;
  }
  if (!isPasscodeLockEnabled()) {
    // Allow local/self cron calls when no passcode lock is set
    return true;
  }
  const passcode = process.env.APP_PASSCODE?.trim() ?? "";
  const token = req.cookies.get(getSessionCookieName())?.value;
  return verifySessionToken(token, passcode);
}

export async function GET(req: NextRequest) {
  try {
    if (!(await isAuthorizedCronOrSession(req))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const result = await syncAllConnections({ force: true, minAgeMinutes: 0 });
    return NextResponse.json({
      ok: true,
      syncedCount: result.syncedCount,
      skippedCount: result.skippedCount,
      errors: result.errors,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Auto-sync failed" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      force?: boolean;
      minAgeMinutes?: number;
    };
    const result = await syncAllConnections({
      force: Boolean(body.force),
      minAgeMinutes:
        typeof body.minAgeMinutes === "number" ? body.minAgeMinutes : undefined,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Auto-sync failed" },
      { status: 500 }
    );
  }
}
