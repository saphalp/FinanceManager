"use client";

import React, { useEffect, useState } from"react";
import {
  RefreshCw,
  Trash2,
  CheckCircle2,
  KeyRound,
  Eraser,
  AlertCircle,
} from "lucide-react";
import { useFinance } from "@/components/FinanceProvider";
import { loadPlaidScript } from "@/lib/plaid-client";

interface IntegrationsInfo {
  database?: { engine: string; configured: boolean; supabaseSecretConfigured: boolean };
  bankSync?: {
    plaidConfigured: boolean;
    plaidEnv: string;
    plaidRedirectUriConfigured: boolean;
  };
}

export default function ConnectAccountsPage() {
  const {
    state,
    saving,
    autoSyncing,
    clearDummyData,
    exchangePlaidPublicToken,
    syncConnection,
    syncAllConnectionsNow,
    deleteConnection,
  } = useFinance();

  const [replaceDummy, setReplaceDummy] = useState(true);
  const [localMsg, setLocalMsg] = useState<string | null>(null);
  const [plaidBusy, setPlaidBusy] = useState(false);
  const [integrations, setIntegrations] = useState<IntegrationsInfo | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/integrations")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setIntegrations(d as IntegrationsInfo);
      })
      .catch(() => null);
  }, []);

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
            window.history.replaceState({},"","/connect");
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

  const plaidStatus = integrations?.bankSync;

  const handlePlaidLaunch = async () => {
    setLocalMsg(null);
    setPlaidBusy(true);
    try {
      const res = await fetch("/api/connections/plaid", {
        method:"POST",
        headers: {"Content-Type":"application/json" },
        body: JSON.stringify({ action:"create_link_token" }),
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

  const handleDisconnect = async (id: number, deleteData: boolean) => {
    await deleteConnection(id, deleteData);
    setConfirmDeleteId(null);
    setLocalMsg(
      deleteData
        ? "Disconnected institution and deleted its synced accounts and transactions."
        : "Disconnected institution (existing synced records kept)."
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#171614]">
            Bank Connections &amp; Trust
          </h1>
          <p className="mt-1 text-sm text-[#6d6a64]">
            Link accounts with Plaid, manage synced data, and review security controls.
          </p>
        </div>

        <button
          onClick={handleClearDummy}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#e4e1da] bg-white px-3.5 py-2 text-xs font-medium text-[#4a4843] hover:bg-[#faf9f6]"
        >
          <Eraser className="h-4 w-4 text-red-600" />
          Clear Dummy Data
        </button>
      </div>

      {localMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-[#e4e1da] bg-white px-4 py-3 text-sm text-[#2f2d29]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{localMsg}</span>
        </div>
      )}

      {/* Primary Plaid Connect Panel */}
      <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-5 w-5 text-[#5b5853]" />
            <h2 className="text-base font-semibold text-[#171614]">
              Plaid Link
            </h2>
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
          <label className="flex items-center gap-2 text-xs text-[#4a4843]">
            <input
              type="checkbox"
              checked={replaceDummy}
              onChange={(e) => setReplaceDummy(e.target.checked)}
              className="h-4 w-4 rounded border-[#d8d4ca] accent-[#14533c]"
            />
            Automatically clear dummy sample accounts when linking your first real bank
          </label>

          <button
            type="button"
            onClick={handlePlaidLaunch}
            disabled={plaidBusy || saving || plaidStatus?.plaidConfigured === false}
            className="inline-flex shrink-0 items-center justify-center rounded-lg bg-[#14533c] px-4 py-2 text-xs font-medium text-white hover:bg-[#114431] disabled:opacity-40"
          >
            {plaidBusy ? "Opening Plaid Link..." : "Connect Bank or Card"}
          </button>
        </div>
      </div>

      {/* Connected Institutions */}
      <div className="rounded-xl border border-[#e4e1da] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#171614]">
              Connected Institutions
            </h2>
            <p className="mt-0.5 text-xs text-[#6d6a64]">
              Connections auto-sync in the background every 30 minutes when open, plus daily via cron.
            </p>
          </div>
          {state.connections.length > 0 && (
            <button
              type="button"
              onClick={() => syncAllConnectionsNow(true)}
              disabled={autoSyncing || saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#e4e1da] bg-[#f7f6f2] px-3 py-1.5 text-xs font-medium text-[#171614] hover:bg-[#efede7] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${autoSyncing ? "animate-spin text-[#14533c]" : ""}`} />
              {autoSyncing ? "Syncing All..." : "Sync All Now"}
            </button>
          )}
        </div>
        {state.connections.length === 0 ? (
          <p className="mt-3 text-sm text-[#6d6a64]">
            No institutions linked yet. Click <strong>Connect Bank or Card</strong> above to link an account.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-[#eeebe4]">
            {state.connections.map((conn) => (
              <div key={conn.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#171614]">
                        {conn.label}
                      </span>
                      <span className="rounded bg-[#f2efe8] px-2 py-0.5 text-[11px] font-medium uppercase text-[#5b5853]">
                        {conn.provider}
                      </span>
                    </div>
                    <p className="text-xs text-[#8f8c85]">
                      Last synced:{""}
                      {conn.lastSyncedAt ? new Date(conn.lastSyncedAt).toLocaleString() : "Never"}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => syncConnection(conn.provider, conn.id)}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#e4e1da] px-3 py-1.5 text-xs font-medium text-[#4a4843] hover:bg-[#faf9f6]"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${saving ? "animate-spin" : ""}`} />
                      Sync Now
                    </button>
                    <button
                      onClick={() =>
                        setConfirmDeleteId(confirmDeleteId === conn.id ? null : conn.id)
                      }
                      disabled={saving}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#e4e1da] px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Disconnect
                    </button>
                  </div>
                </div>

                {confirmDeleteId === conn.id && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50/70 p-3 text-xs">
                    <span className="text-red-900">
                      Revoke Plaid link for {conn.label}?
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => handleDisconnect(conn.id, true)}
                        className="rounded bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-700"
                      >
                        Disconnect &amp; Delete Synced Data
                      </button>
                      <button
                        onClick={() => handleDisconnect(conn.id, false)}
                        className="rounded border border-[#d8d4ca] bg-white px-2.5 py-1 font-medium text-[#4a4843]"
                      >
                        Disconnect Only
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
