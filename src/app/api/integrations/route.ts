import { NextResponse } from "next/server";
import { isDatabaseConfigured } from "@/lib/db";

export async function GET() {
  const databaseConfigured = isDatabaseConfigured();
  const plaidConfigured = Boolean(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET);
  const plaidEnv = process.env.PLAID_ENV || "sandbox";
  const plaidRedirectUriConfigured = Boolean(process.env.PLAID_REDIRECT_URI);

  return NextResponse.json({
    database: {
      engine: "Supabase Postgres",
      configured: databaseConfigured,
    },
    bankSync: {
      plaidConfigured,
      plaidEnv,
      plaidRedirectUriConfigured,
    },
  });
}
