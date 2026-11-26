"use client";

import React, { useEffect, useState } from "react";
import { RefreshCw, Trash2, CheckCircle2, KeyRound, Eraser, AlertCircle } from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";

declare global {
  interface Window {
    Plaid?: {
      create: (config: {
        token: string;
        receivedRedirectUri?: string;
        onSuccess: (
          publicToken: string,
          metadata: { institution?: { name?: string } | null }
        ) => void;
        onExit?: (err: unknown) => void;
      }) => { open: () => void };
    };
  }
}

async function loadPlaidScript(): Promise<void> {
  if (typeof window === "undefined") return;
  if (window.Plaid) return;
  await new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Failed to load Plaid Link script"));
    document.head.appendChild(s);
  });
}

export default function ConnectAccountsPage() {
  const {
    state,
    saving,
    clearDummyData,
    exchangePlaidPublicToken,
    syncConnection,
    deleteConnection,
  } = useFinance();

  const [replaceDummy, setReplaceDummy] = useState(true);
  const [localMsg, setLocalMsg] = useState<string | null>(null);
  const [plaidBusy, setPlaidBusy] = useState(false);
  const [plaidStatus, setPlaidStatus] = useState<{
    plaidConfigured: boolean;
    plaidEnv: string;
    plaidRedirectUriConfigured: boolean;
  } | null>(null);

  useEffect(() => {
    fetch("/api/integrations")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.bankSync) setPlaidStatus(d.bankSync);
      })
      .catch(() => null);
  }, []);

  // Complete Plaid OAuth redirect flow if returning from bank OAuth (e.g. Chase, Capital One)
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!window.location.search.includes("oauth_state_id=")) return;
    const savedToken = window.sessionStorage.getItem("plaid_link_token");
    if (!savedToken) return;

    const resumeOAuth = async () => {
      setPlaidBusy(true);
      try {
        await loadPlaidScript();
        if (!window.Plaid) return;
        const handler = window.Plaid.create({
          token: savedToken,
          receivedRedirectUri: window.location.href,
          onSuccess: async (publicToken, metadata) => {
            window.sessionStorage.removeItem("plaid_link_token");
            const instName = metadata?.institution?.name || "Connected Bank";
            await exchangePlaidPublicToken(publicToken, instName, replaceDummy);
            setLocalMsg(`Connected and synced ${instName}.`);
            window.history.replaceState({}, "", "/connect");
          },
        });
        handler.open();
      } catch (err) {
        setLocalMsg(err instanceof Error ? err.message : "Failed to complete OAuth connection");
      } finally {
        setPlaidBusy(false);
      }
    };

    resumeOAuth();
  }, [exchangePlaidPublicToken, replaceDummy]);

  if (!state) return null;

  const handlePlaidLaunch = async () => {
    setLocalMsg(null);
    setPlaidBusy(true);
    try {
      const res = await fetch("/api/connections/plaid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_link_token" }),
      });
      const json = (await res.json()) as { linkToken?: string; error?: string };
      if (!res.ok || !json.linkToken) {
        throw new Error(json.error || "Could not create Plaid link token");
      }

      window.sessionStorage.setItem("plaid_link_token", json.linkToken);
      await loadPlaidScript();
      if (!window.Plaid) throw new Error("Plaid Link unavailable");

      const handler = window.Plaid.create({
        token: json.linkToken,
        onSuccess: async (publicToken, metadata) => {
          window.sessionStorage.removeItem("plaid_link_token");
          const instName = metadata?.institution?.name || "Connected Bank";
          await exchangePlaidPublicToken(publicToken, instName, replaceDummy);
          setLocalMsg(`Connected and synced ${instName}.`);
        },
      });
      handler.open();
    } catch (err) {
      setLocalMsg(err instanceof Error ? err.message : "Plaid connection error");
    } finally {
      setPlaidBusy(false);
    }
  };

  const handleClearDummy = async () => {
    setLocalMsg(null);
    await clearDummyData();
    setLocalMsg("Cleared placeholder cards, bank accounts, and sample transactions.");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Connect Accounts with Plaid
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Link your checking, savings, credit cards, and auto loan directly into your Supabase database.
          </p>
        </div>

        <button
          onClick={handleClearDummy}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <Eraser className="h-4 w-4 text-rose-600" />
          Clear Dummy Data
        </button>
      </div>

      {localMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{localMsg}</span>
        </div>
      )}

      {/* Primary Plaid Connect Panel */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-5 w-5 text-blue-600" />
            <h2 className="text-base font-semibold text-slate-900">Plaid Link</h2>
          </div>

          {plaidStatus ? (
            plaidStatus.plaidConfigured ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Configured ({plaidStatus.plaidEnv})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                <AlertCircle className="h-3.5 w-3.5" />
                Add PLAID_CLIENT_ID &amp; PLAID_SECRET to .env.local
              </span>
            )
          ) : null}
        </div>

        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={replaceDummy}
              onChange={(e) => setReplaceDummy(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-blue-600"
            />
            Automatically clear dummy sample accounts when linking your first real bank
          </label>

          <button
            type="button"
            onClick={handlePlaidLaunch}
            disabled={plaidBusy || saving || plaidStatus?.plaidConfigured === false}
            className="inline-flex shrink-0 items-center justify-center rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
          >
            {plaidBusy ? "Opening Plaid Link..." : "Connect Bank or Card"}
          </button>
        </div>
      </div>

      {/* Active Connections */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xs">
        <h2 className="text-base font-semibold text-slate-900">Connected Institutions</h2>
        {state.connections.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">
            No institutions linked yet. Once your Plaid keys are in <code className="font-mono text-xs">.env.local</code>, click <strong>Connect Bank or Card</strong> above.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-slate-100">
            {state.connections.map((conn) => (
              <div key={conn.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{conn.label}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium uppercase text-slate-600">
                      {conn.provider}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Last synced:{" "}
                    {conn.lastSyncedAt ? new Date(conn.lastSyncedAt).toLocaleString() : "Never"}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => syncConnection(conn.provider, conn.id)}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${saving ? "animate-spin" : ""}`} />
                    Sync Now
                  </button>
                  <button
                    onClick={() => deleteConnection(conn.id)}
                    disabled={saving}
                    className="rounded-xl border border-slate-200 p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Disconnect"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
