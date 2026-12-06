import { NextRequest, NextResponse } from "next/server";
import { getSessionCookieName, verifySessionToken } from "./lib/auth";

export async function proxy(req: NextRequest) {
  const passcode = process.env.APP_PASSCODE?.trim();
  if (!passcode) return NextResponse.next();

  const { pathname } = req.nextUrl;
  const cronSecret = process.env.CRON_SECRET?.trim();
  const isAuthorizedCron =
    pathname === "/api/connections/sync" &&
    Boolean(cronSecret) &&
    req.headers.get("authorization")?.trim() === `Bearer ${cronSecret}`;

  if (
    pathname === "/login" ||
    pathname.startsWith("/api/auth") ||
    pathname === "/api/connections/plaid/webhook" ||
    isAuthorizedCron ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  const token = req.cookies.get(getSessionCookieName())?.value;
  const valid = await verifySessionToken(token, passcode);
  if (valid) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const loginUrl = new URL("/login", req.url);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
