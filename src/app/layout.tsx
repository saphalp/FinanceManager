import type { Metadata } from"next";
import { cookies } from"next/headers";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { GeistSerif } from "geist/font/serif";
import "./globals.css";
import { getFinanceState, isDatabaseConfigured } from "@/lib/db";
import { getSessionCookieName, isPasscodeLockEnabled, verifySessionToken } from "@/lib/auth";
import { FinanceProvider } from "@/components/FinanceProvider";
import { AppShell } from "@/components/AppShell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pocket Money — Personal Spending, Cashflow & Debt Tracker",
  description:
    "Personal finance workspace for spending visibility, budgets, cashflow, debt payoff, and connected accounts.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  if (isPasscodeLockEnabled()) {
    const cookieStore = await cookies();
    const token = cookieStore.get(getSessionCookieName())?.value;
    const passcode = process.env.APP_PASSCODE?.trim() ?? "";
    const unlocked = await verifySessionToken(token, passcode);
    if (!unlocked) {
      return (
        <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} ${GeistSerif.variable}`}>
          <body className="font-sans">{children}</body>
        </html>
      );
    }
  }

  if (!isDatabaseConfigured()) {
    return (
      <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} ${GeistSerif.variable}`}>
        <body className="flex min-h-screen items-center justify-center bg-[#f7f6f2] p-6 font-sans">
          <div className="w-full max-w-lg rounded-xl border border-[#e4e1da] bg-white p-6">
            <h1 className="text-lg font-bold text-[#171614]">Connect Supabase</h1>
            <p className="mt-2 text-sm text-[#5b5853]">
              Add{""}
              <code className="rounded bg-[#f2efe8] px-1.5 py-0.5 font-mono text-xs">
                NEXT_PUBLIC_SUPABASE_URL
              </code>{""}
              and{""}
              <code className="rounded bg-[#f2efe8] px-1.5 py-0.5 font-mono text-xs">
                NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
              </code>{""}
              (or{""}
              <code className="rounded bg-[#f2efe8] px-1.5 py-0.5 font-mono text-xs">
                SUPABASE_SECRET_KEY
              </code>
              ) in{""}
              <code className="rounded bg-[#f2efe8] px-1.5 py-0.5 font-mono text-xs">.env.local</code>{""}
              (or Vercel Environment Variables), then run{""}
              <code className="rounded bg-[#f2efe8] px-1.5 py-0.5 font-mono text-xs">
                supabase/schema.sql
              </code>{""}
              once in Supabase SQL Editor.
            </p>
          </div>
        </body>
      </html>
    );
  }

  let initialState;
  try {
    initialState = await getFinanceState();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database connection failed";
    return (
      <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} ${GeistSerif.variable}`}>
        <body className="flex min-h-screen items-center justify-center bg-[#f7f6f2] p-6 font-sans">
          <div className="w-full max-w-lg rounded-2xl border border-rose-200 bg-white p-6 shadow-sm">
            <h1 className="text-lg font-bold text-[#171614]">Supabase Connection Error</h1>
            <p className="mt-2 text-sm text-rose-700">{msg}</p>
            <p className="mt-3 text-xs text-[#6d6a64]">
              Verify your Supabase URL/key in <code className="font-mono">.env.local</code> and ensure you ran{""}
              <code className="font-mono">supabase/schema.sql</code> in the Supabase SQL Editor.
            </p>
          </div>
        </body>
      </html>
    );
  }

  const todayNow = new Date();
  const initialDateIso = `${todayNow.getFullYear()}-${String(todayNow.getMonth() + 1).padStart(2, "0")}-${String(todayNow.getDate()).padStart(2, "0")}`;

  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} ${GeistSerif.variable}`}>
      <body className="font-sans">
        <FinanceProvider initialState={initialState} initialDateIso={initialDateIso}>
          <AppShell lockEnabled={isPasscodeLockEnabled()}>{children}</AppShell>
        </FinanceProvider>
      </body>
    </html>
  );
}
