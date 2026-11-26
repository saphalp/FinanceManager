import { NextRequest, NextResponse } from "next/server";
import {
  createSessionToken,
  getSessionCookieName,
  isPasscodeLockEnabled,
} from "@/lib/auth";

export async function GET() {
  return NextResponse.json({ lockEnabled: isPasscodeLockEnabled() });
}

export async function POST(req: NextRequest) {
  const expected = process.env.APP_PASSCODE?.trim();
  if (!expected) {
    return NextResponse.json({ ok: true });
  }

  const body = (await req.json()) as { passcode?: string };
  const provided = String(body.passcode ?? "").trim();

  if (!provided || provided !== expected) {
    return NextResponse.json({ error: "Incorrect passcode" }, { status: 401 });
  }

  const token = await createSessionToken(expected);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(getSessionCookieName(), token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(getSessionCookieName());
  return res;
}
