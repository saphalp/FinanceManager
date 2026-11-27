import {
  applySyncedData,
  deleteConnection,
  getConnectionsWithSecrets,
  saveConnection,
  SyncedAutoLoanInput,
  SyncedBankInput,
  SyncedCardInput,
  SyncedTxInput,
  updateConnectionCredentials,
} from "./db";
import { AccountType, FinanceState, InvestmentHolding, InvestmentTransaction } from "./types";
import { guessKeywordCategory } from "./spending-engine";
import { normalizeSecurityType } from "./investments-engine";

function mapPlaidCategory(primary?: string, fallbackName?: string): string {
  if (primary) {
    const p = primary.toUpperCase();
    if (p.includes("FOOD_AND_DRINK")) {
      return fallbackName?.toLowerCase().includes("grocer") ||
        fallbackName?.toLowerCase().includes("market")
        ? "Groceries & Household"
        : "Dining & Coffee";
    }
    if (p.includes("TRANSPORTATION")) return "Gas & Auto Insurance";
    if (p.includes("RENT_AND_UTILITIES")) return "Utilities, Phone & Internet";
    if (p.includes("ENTERTAINMENT")) return "Streaming & Subscriptions";
    if (p.includes("GENERAL_MERCHANDISE")) return "Shopping & Personal";
    if (p.includes("MEDICAL")) return "Health & Gym";
  }
  return guessKeywordCategory(fallbackName ?? "");
}

function isCreditCardName(name: string): boolean {
  const n = name.toLowerCase();
  return (
    n.includes("card") ||
    n.includes("visa") ||
    n.includes("mastercard") ||
    n.includes("amex") ||
    n.includes("sapphire") ||
    n.includes("freedom") ||
    n.includes("quicksilver") ||
    n.includes("savor") ||
    n.includes("venture") ||
    n.includes("discover") ||
    n.includes("blue cash") ||
    n.includes("credit")
  );
}

export async function claimAndSyncSimpleFin(setupToken: string): Promise<FinanceState> {
  const trimmed = setupToken.trim();
  const claimUrl = Buffer.from(trimmed, "base64").toString("utf-8");
  if (!claimUrl.startsWith("https://")) {
    throw new Error("Invalid SimpleFIN Setup Token. Paste the full base64 token from SimpleFIN Bridge.");
  }

  const claimRes = await fetch(claimUrl, { method: "POST" });
  if (!claimRes.ok) {
    const errText = await claimRes.text();
    throw new Error(`SimpleFIN claim failed (${claimRes.status}): ${errText || "Token may already be claimed"}`);
  }

  const accessUrl = (await claimRes.text()).trim();
  if (!accessUrl.startsWith("https://")) {
    throw new Error("SimpleFIN did not return a valid access URL.");
  }

  const connId = await saveConnection("simplefin", "SimpleFIN Bridge", { accessUrl });
  return syncSimpleFinConnection(connId);
}

export async function syncSimpleFinConnection(connectionId: number): Promise<FinanceState> {
  const conns = await getConnectionsWithSecrets(connectionId);
  const conn = conns[0];
  if (!conn || conn.provider !== "simplefin") {
    throw new Error("SimpleFIN connection not found.");
  }

  const rawAccessUrl = String(conn.credentials.accessUrl ?? "");
  const parsed = new URL(rawAccessUrl);
  const authHeader =
    "Basic " + Buffer.from(`${decodeURIComponent(parsed.username)}:${decodeURIComponent(parsed.password)}`).toString("base64");
  parsed.username = "";
  parsed.password = "";
  const baseUrl = parsed.toString().replace(/\/$/, "");

  const thirtyDaysAgo = Math.floor(Date.now() / 1000) - 30 * 24 * 3600;
  const res = await fetch(`${baseUrl}/accounts?start-date=${thirtyDaysAgo}`, {
    headers: { Authorization: authHeader },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`SimpleFIN sync error (${res.status}): ${text}`);
  }

  const payload = (await res.json()) as {
    errors?: string[];
    accounts?: Array<{
      id: string;
      name: string;
      balance: string;
      "available-balance"?: string;
      org?: { name?: string; domain?: string };
      transactions?: Array<{
        id: string;
        posted: number;
        amount: string;
        description: string;
        pending?: boolean;
      }>;
    }>;
  };

  const banks: SyncedBankInput[] = [];
  const cards: SyncedCardInput[] = [];
  const txs: SyncedTxInput[] = [];

  for (const acct of payload.accounts ?? []) {
    const bal = Number.parseFloat(acct.balance) || 0;
    const inst = acct.org?.name || "Bank";
    const lower = acct.name.toLowerCase();
    const extId = `sf:${acct.id}`;
    const last4Match = acct.name.match(/(\d{4})\b/);
    const last4 = last4Match ? last4Match[1] : "0000";

    if (isCreditCardName(acct.name) || bal < 0) {
      cards.push({
        externalId: extId,
        name: acct.name,
        issuer: inst,
        last4,
        balance: Math.abs(bal),
        creditLimit: 5000,
        provider: "simplefin",
      });
    } else {
      let accountType: AccountType = "checking";
      let isLiquid = true;
      if (lower.includes("saving") || lower.includes("hysa")) {
        accountType = "savings";
      } else if (
        lower.includes("401k") ||
        lower.includes("ira") ||
        lower.includes("brokerage") ||
        lower.includes("invest")
      ) {
        accountType = "investment";
        isLiquid = false;
      }

      banks.push({
        externalId: extId,
        name: acct.name,
        institution: inst,
        accountType,
        last4,
        balance: bal,
        isLiquid,
        provider: "simplefin",
      });
    }

    for (const t of acct.transactions ?? []) {
      const amt = Number.parseFloat(t.amount) || 0;
      if (amt === 0) continue;
      const dateStr = new Date(t.posted * 1000).toISOString().slice(0, 10);
      txs.push({
        externalId: `sf-tx:${t.id}`,
        accountName: acct.name,
        date: dateStr,
        merchant: t.description,
        category: guessKeywordCategory(t.description),
        amount: Math.abs(amt),
        type: amt > 0 ? "income" : "expense",
      });
    }
  }

  return applySyncedData(connectionId, banks, cards, txs);
}

function getPlaidBase(): { baseUrl: string; clientId: string; secret: string } {
  const clientId = process.env.PLAID_CLIENT_ID || "";
  const secret = process.env.PLAID_SECRET || "";
  const env = (process.env.PLAID_ENV || "sandbox").toLowerCase();
  if (!clientId || !secret) {
    throw new Error("Missing PLAID_CLIENT_ID or PLAID_SECRET in .env.local");
  }
  const baseUrl =
    env === "production"
      ? "https://production.plaid.com"
      : env === "development"
      ? "https://development.plaid.com"
      : "https://sandbox.plaid.com";
  return { baseUrl, clientId, secret };
}

export async function createPlaidLinkToken(options?: {
  accessToken?: string;
  investmentsOnly?: boolean;
}): Promise<string> {
  const { baseUrl, clientId, secret } = getPlaidBase();
  const redirectUri = process.env.PLAID_REDIRECT_URI?.trim();
  const payload: Record<string, unknown> = {
    client_id: clientId,
    secret,
    user: { client_user_id: "local-finance-user" },
    client_name: "Pocket Money",
    country_codes: ["US"],
    language: "en",
    ...(redirectUri ? { redirect_uri: redirectUri } : {}),
  };

  if (options?.accessToken) {
    // Plaid Link Update Mode: omit `products` and request additional consented products
    payload.access_token = options.accessToken;
    payload.additional_consented_products = ["investments"];
  } else if (options?.investmentsOnly) {
    payload.products = ["investments"];
    payload.optional_products = ["transactions"];
  } else {
    payload.products = ["transactions"];
    payload.optional_products = ["liabilities", "investments"];
  }

  const res = await fetch(`${baseUrl}/link/token/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { link_token?: string; error_message?: string };
  if (!res.ok || !data.link_token) {
    throw new Error(data.error_message || "Failed to create Plaid link token");
  }
  return data.link_token;
}

export async function exchangeAndSyncPlaid(
  publicToken: string,
  institutionName: string
): Promise<FinanceState> {
  const { baseUrl, clientId, secret } = getPlaidBase();
  const res = await fetch(`${baseUrl}/item/public_token/exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      secret,
      public_token: publicToken,
    }),
  });
  const data = (await res.json()) as {
    access_token?: string;
    item_id?: string;
    error_message?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_message || "Failed to exchange Plaid public token");
  }

  const connId = await saveConnection("plaid", institutionName || "Plaid Institution", {
    accessToken: data.access_token,
    itemId: data.item_id ?? "",
    cursor: "",
  });
  return syncPlaidConnection(connId);
}

export async function syncPlaidConnection(connectionId: number): Promise<FinanceState> {
  const conns = await getConnectionsWithSecrets(connectionId);
  const conn = conns[0];
  if (!conn || conn.provider !== "plaid") {
    throw new Error("Plaid connection not found.");
  }

  const { baseUrl, clientId, secret } = getPlaidBase();
  const accessToken = String(conn.credentials.accessToken ?? "");

  // 1. Accounts & balances
  const acctRes = await fetch(`${baseUrl}/accounts/balance/get`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId, secret, access_token: accessToken }),
  });
  const acctJson = (await acctRes.json()) as {
    accounts?: Array<{
      account_id: string;
      name: string;
      official_name?: string;
      mask?: string;
      type: string;
      subtype?: string;
      balances: { current: number | null; limit: number | null };
    }>;
    error_message?: string;
  };
  if (!acctRes.ok) {
    throw new Error(acctJson.error_message || "Plaid balance sync failed");
  }

  // 2. Optional liabilities (credit card APR & minimum payment)
  const creditLiabilities = new Map<string, { apr?: number; minPayment?: number }>();
  try {
    const liabRes = await fetch(`${baseUrl}/liabilities/get`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, secret, access_token: accessToken }),
    });
    if (liabRes.ok) {
      const liabJson = (await liabRes.json()) as {
        liabilities?: {
          credit?: Array<{
            account_id: string;
            minimum_payment_amount?: number;
            aprs?: Array<{ apr_percentage?: number; apr_type?: string }>;
          }>;
        };
      };
      for (const cl of liabJson.liabilities?.credit ?? []) {
        const purchaseApr =
          cl.aprs?.find((a) => a.apr_type === "purchase_apr")?.apr_percentage ??
          cl.aprs?.[0]?.apr_percentage;
        creditLiabilities.set(cl.account_id, {
          apr: purchaseApr,
          minPayment: cl.minimum_payment_amount ?? undefined,
        });
      }
    }
  } catch {
    // Liabilities product may not be supported by every bank
  }

  // 3. Transactions sync
  let cursor = String(conn.credentials.cursor ?? "");
  const txs: SyncedTxInput[] = [];
  const resolvePlaidName = (a: { name: string; official_name?: string }) => {
    const trimmed = a.name.trim();
    const official = a.official_name?.trim();
    if (
      official &&
      (trimmed.toLowerCase() === "credit card" ||
        trimmed.toLowerCase() === "checking" ||
        trimmed.toLowerCase() === "savings")
    ) {
      return official;
    }
    return trimmed;
  };
  const accountNameById = new Map<string, string>();
  for (const a of acctJson.accounts ?? []) {
    accountNameById.set(a.account_id, resolvePlaidName(a));
  }

  let hasMore = true;
  let pages = 0;
  while (hasMore && pages < 5) {
    pages++;
    const txRes = await fetch(`${baseUrl}/transactions/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: clientId,
        secret,
        access_token: accessToken,
        ...(cursor ? { cursor } : {}),
      }),
    });
    if (!txRes.ok) break;
    const txJson = (await txRes.json()) as {
      added?: Array<{
        transaction_id: string;
        account_id: string;
        date: string;
        name: string;
        merchant_name?: string;
        amount: number;
        personal_finance_category?: { primary?: string };
      }>;
      next_cursor?: string;
      has_more?: boolean;
    };
    for (const t of txJson.added ?? []) {
      const desc = t.merchant_name || t.name;
      txs.push({
        externalId: `plaid-tx:${t.transaction_id}`,
        accountName: accountNameById.get(t.account_id) || conn.label,
        date: t.date,
        merchant: desc,
        category: mapPlaidCategory(t.personal_finance_category?.primary, desc),
        amount: Math.abs(t.amount),
        type: t.amount < 0 ? "income" : "expense",
      });
    }
    cursor = txJson.next_cursor || cursor;
    hasMore = Boolean(txJson.has_more);
  }

  // 4. Investments holdings & trailing 90-day transactions (best-effort)
  const nowIso = new Date().toISOString();
  let investmentsStatus: "synced" | "consent_required" | "unsupported" | "not_checked" =
    (conn.credentials.investmentsStatus as
      | "synced"
      | "consent_required"
      | "unsupported"
      | "not_checked"
      | undefined) ?? "not_checked";
  let investmentHoldings: InvestmentHolding[] = Array.isArray(conn.credentials.investmentHoldings)
    ? (conn.credentials.investmentHoldings as InvestmentHolding[])
    : [];
  let investmentTransactions: InvestmentTransaction[] = Array.isArray(
    conn.credentials.investmentTransactions
  )
    ? (conn.credentials.investmentTransactions as InvestmentTransaction[])
    : [];

  try {
    const holdRes = await fetch(`${baseUrl}/investments/holdings/get`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: clientId,
        secret,
        access_token: accessToken,
      }),
    });
    if (!holdRes.ok) {
      const errJson = (await holdRes.json().catch(() => ({}))) as { error_code?: string };
      const code = errJson.error_code ?? "";
      if (code === "ADDITIONAL_CONSENT_REQUIRED") {
        investmentsStatus = "consent_required";
      } else if (code === "PRODUCTS_NOT_SUPPORTED" || code === "NO_INVESTMENT_ACCOUNTS") {
        investmentsStatus = "unsupported";
      }
    } else {
      const holdJson = (await holdRes.json()) as {
        holdings?: Array<{
          account_id: string;
          security_id: string;
          quantity?: number;
          institution_price?: number;
          institution_value?: number;
          cost_basis?: number | null;
        }>;
        securities?: Array<{
          security_id: string;
          ticker_symbol?: string | null;
          name?: string | null;
          type?: string | null;
          close_price?: number | null;
        }>;
      };
      const secMap = new Map(
        (holdJson.securities ?? []).map((s) => [s.security_id, s] as const)
      );
      investmentHoldings = (holdJson.holdings ?? [])
        .filter((h) => Number(h.quantity ?? 0) !== 0 || Number(h.institution_value ?? 0) !== 0)
        .map((h) => {
          const sec = secMap.get(h.security_id);
          const qty = Number(h.quantity ?? 0);
          const price = Number(h.institution_price ?? sec?.close_price ?? 0);
          const value = Number(h.institution_value ?? qty * price);
          const ticker =
            sec?.ticker_symbol?.trim() ||
            sec?.name?.trim().slice(0, 6).toUpperCase() ||
            "UNKNOWN";
          return {
            id: `plaid:${h.account_id}:${h.security_id}`,
            accountName: accountNameById.get(h.account_id) || conn.label,
            institution: conn.label,
            ticker,
            name: sec?.name?.trim() || ticker,
            securityType: normalizeSecurityType(sec?.type),
            quantity: qty,
            price,
            value,
            costBasis: h.cost_basis != null ? Number(h.cost_basis) : null,
            source: "plaid" as const,
            connectionId,
            updatedAt: nowIso,
          };
        });
      investmentsStatus = "synced";

      // Fetch trailing 90 days of investment transactions
      try {
        const endDate = nowIso.slice(0, 10);
        const startDate = new Date(Date.now() - 90 * 86400 * 1000).toISOString().slice(0, 10);
        const itxRes = await fetch(`${baseUrl}/investments/transactions/get`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            client_id: clientId,
            secret,
            access_token: accessToken,
            start_date: startDate,
            end_date: endDate,
            options: { count: 100 },
          }),
        });
        if (itxRes.ok) {
          const itxJson = (await itxRes.json()) as {
            investment_transactions?: Array<{
              investment_transaction_id: string;
              account_id: string;
              security_id?: string | null;
              date: string;
              name?: string;
              type?: string;
              quantity?: number;
              price?: number;
              amount?: number;
            }>;
            securities?: Array<{
              security_id: string;
              ticker_symbol?: string | null;
              name?: string | null;
            }>;
          };
          const itxSecMap = new Map(
            (itxJson.securities ?? []).map((s) => [s.security_id, s] as const)
          );
          investmentTransactions = (itxJson.investment_transactions ?? []).map((itx) => {
            const sec = itx.security_id
              ? itxSecMap.get(itx.security_id) ?? secMap.get(itx.security_id)
              : undefined;
            const ticker =
              sec?.ticker_symbol?.trim() ||
              (sec?.name ? sec.name.slice(0, 6).toUpperCase() : "CASH");
            return {
              id: `plaid-itx:${itx.investment_transaction_id}`,
              accountName: accountNameById.get(itx.account_id) || conn.label,
              date: itx.date,
              ticker,
              name: itx.name?.trim() || sec?.name?.trim() || ticker,
              type: itx.type || "other",
              quantity: Number(itx.quantity ?? 0),
              price: Number(itx.price ?? 0),
              amount: Number(itx.amount ?? 0),
            };
          });
        }
      } catch {
        // Investment transactions may not be ready immediately on first link
      }
    }
  } catch {
    // Investments product is optional
  }

  const accountExternalIds = (acctJson.accounts ?? []).map((a) => `plaid:${a.account_id}`);
  const accountNames = (acctJson.accounts ?? []).map((a) => resolvePlaidName(a));

  await updateConnectionCredentials(
    connectionId,
    {
      ...conn.credentials,
      cursor,
      accountExternalIds,
      accountNames,
      investmentsStatus,
      investmentHoldings,
      investmentTransactions,
    },
    nowIso
  );

  const banks: SyncedBankInput[] = [];
  const cards: SyncedCardInput[] = [];
  let autoLoan: SyncedAutoLoanInput | null = null;

  for (const a of acctJson.accounts ?? []) {
    const extId = `plaid:${a.account_id}`;
    const bal = a.balances.current ?? 0;
    const last4 = a.mask || "0000";

    const resolvedAccountName = resolvePlaidName(a);
    if (a.type === "credit" || a.subtype === "credit card") {
      const liab = creditLiabilities.get(a.account_id);
      cards.push({
        externalId: extId,
        name: resolvedAccountName,
        issuer: conn.label,
        last4,
        balance: Math.abs(bal),
        creditLimit: a.balances.limit ?? 5000,
        apr: liab?.apr,
        minPayment: liab?.minPayment,
        provider: "plaid",
      });
    } else if (a.type === "loan" && (a.subtype === "auto" || a.name.toLowerCase().includes("auto"))) {
      autoLoan = {
        lender: conn.label,
        vehicleName: resolvedAccountName,
        currentBalance: Math.abs(bal),
      };
    } else if (a.type === "depository" || a.type === "investment") {
      const accountType: AccountType =
        a.type === "investment"
          ? "investment"
          : a.subtype === "savings"
          ? "savings"
          : "checking";
      banks.push({
        externalId: extId,
        name: resolvedAccountName,
        institution: conn.label,
        accountType,
        last4,
        balance: bal,
        isLiquid: a.type !== "investment",
        provider: "plaid",
      });
    }
  }

  return applySyncedData(connectionId, banks, cards, txs, autoLoan);
}

export async function disconnectAndDeleteConnection(
  connectionId: number,
  deleteSyncedData: boolean
): Promise<FinanceState> {
  const conns = await getConnectionsWithSecrets(connectionId);
  const conn = conns[0];
  if (conn && conn.provider === "plaid" && conn.credentials.accessToken) {
    try {
      const { baseUrl, clientId, secret } = getPlaidBase();
      await fetch(`${baseUrl}/item/remove`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: clientId,
          secret,
          access_token: String(conn.credentials.accessToken),
        }),
      });
    } catch {
      // Proceed with local deletion even if remote revocation fails
    }
  }
  return deleteConnection(connectionId, deleteSyncedData);
}
