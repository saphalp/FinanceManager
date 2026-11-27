import { NextResponse } from "next/server";
import { isDatabaseConfigured } from "@/lib/db";
import { isPasscodeLockEnabled } from "@/lib/auth";

export async function GET() {
  const databaseConfigured = isDatabaseConfigured();
  const plaidConfigured = Boolean(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET);
  const plaidEnv = process.env.PLAID_ENV || "sandbox";
  const plaidRedirectUriConfigured = Boolean(process.env.PLAID_REDIRECT_URI);
  const supabaseSecretConfigured = Boolean(
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  );
  const appLockEnabled = isPasscodeLockEnabled();

  return NextResponse.json({
    database: {
      engine: "Supabase Postgres",
      configured: databaseConfigured,
      supabaseSecretConfigured,
    },
    bankSync: {
      plaidConfigured,
      plaidEnv,
      plaidRedirectUriConfigured,
    },
    chat: {
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    },
    security: {
      appLockEnabled,
      readOnlyConnections: true,
      bankPasswordsStored: false,
      appLevelTokenEncryption: false,
      twoFactorAvailable: false,
      inactivityAutoLogout: false,
    },
  });
}
