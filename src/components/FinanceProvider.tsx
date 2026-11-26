"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { FinanceState } from "@/lib/types";

interface FinanceContextValue {
  state: FinanceState | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  patchFinance: (payload: Record<string, unknown>) => Promise<void>;
  saveCard: (payload: Record<string, unknown>) => Promise<void>;
  deleteCard: (id: number) => Promise<void>;
  savePersonalDebt: (payload: Record<string, unknown>) => Promise<void>;
  deletePersonalDebt: (id: number) => Promise<void>;
  recordDebtPayment: (payload: {
    targetType: "card" | "auto" | "personal";
    targetId: number;
    amount: number;
    note: string;
  }) => Promise<void>;
  saveBankAccount: (payload: Record<string, unknown>) => Promise<void>;
  deleteBankAccount: (id: number) => Promise<void>;
  addTransaction: (payload: Record<string, unknown>) => Promise<void>;
  importTransactions: (rows: Array<Record<string, unknown>>) => Promise<void>;
  clearDummyData: () => Promise<void>;
  connectSimpleFin: (setupToken: string, clearDummy: boolean) => Promise<void>;
  exchangePlaidPublicToken: (
    publicToken: string,
    institutionName: string,
    clearDummy: boolean
  ) => Promise<void>;
  syncConnection: (provider: "simplefin" | "plaid", connectionId: number) => Promise<void>;
  deleteConnection: (id: number) => Promise<void>;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

export function FinanceProvider({
  initialState,
  children,
}: {
  initialState: FinanceState;
  children: React.ReactNode;
}) {
  const [state, setState] = useState<FinanceState | null>(initialState);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runMutation = useCallback(async (url: string, options: RequestInit) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(url, {
        ...options,
        headers: { "Content-Type": "application/json", ...(options.headers ?? {}) },
      });
      if (!res.ok) {
        const text = await res.text();
        let msg = text || "Request failed";
        try {
          const parsed = JSON.parse(text) as { error?: string };
          if (parsed.error) msg = parsed.error;
        } catch {
          // use raw text
        }
        throw new Error(msg);
      }
      const next = (await res.json()) as FinanceState;
      setState(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setSaving(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/finance", { cache: "no-store" });
      if (res.ok) {
        setState((await res.json()) as FinanceState);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const patchFinance = useCallback(
    (payload: Record<string, unknown>) =>
      runMutation("/api/finance", { method: "PATCH", body: JSON.stringify(payload) }),
    [runMutation]
  );

  const saveCard = useCallback(
    (payload: Record<string, unknown>) =>
      runMutation("/api/cards", { method: "POST", body: JSON.stringify(payload) }),
    [runMutation]
  );

  const deleteCard = useCallback(
    (id: number) => runMutation(`/api/cards?id=${id}`, { method: "DELETE" }),
    [runMutation]
  );

  const savePersonalDebt = useCallback(
    (payload: Record<string, unknown>) =>
      runMutation("/api/debts", { method: "POST", body: JSON.stringify(payload) }),
    [runMutation]
  );

  const deletePersonalDebt = useCallback(
    (id: number) => runMutation(`/api/debts?id=${id}`, { method: "DELETE" }),
    [runMutation]
  );

  const recordDebtPayment = useCallback(
    (payload: {
      targetType: "card" | "auto" | "personal";
      targetId: number;
      amount: number;
      note: string;
    }) =>
      runMutation("/api/debts", {
        method: "POST",
        body: JSON.stringify({ action: "record_payment", ...payload }),
      }),
    [runMutation]
  );

  const saveBankAccount = useCallback(
    (payload: Record<string, unknown>) =>
      runMutation("/api/accounts", { method: "POST", body: JSON.stringify(payload) }),
    [runMutation]
  );

  const deleteBankAccount = useCallback(
    (id: number) => runMutation(`/api/accounts?id=${id}`, { method: "DELETE" }),
    [runMutation]
  );

  const addTransaction = useCallback(
    (payload: Record<string, unknown>) =>
      runMutation("/api/transactions", { method: "POST", body: JSON.stringify(payload) }),
    [runMutation]
  );

  const importTransactions = useCallback(
    (rows: Array<Record<string, unknown>>) =>
      runMutation("/api/transactions", { method: "POST", body: JSON.stringify({ rows }) }),
    [runMutation]
  );

  const clearDummyData = useCallback(
    () =>
      runMutation("/api/connections", {
        method: "POST",
        body: JSON.stringify({ action: "clear_dummy" }),
      }),
    [runMutation]
  );

  const connectSimpleFin = useCallback(
    (setupToken: string, clearDummy: boolean) =>
      runMutation("/api/connections/simplefin", {
        method: "POST",
        body: JSON.stringify({ setupToken, clearDummy }),
      }),
    [runMutation]
  );

  const exchangePlaidPublicToken = useCallback(
    (publicToken: string, institutionName: string, clearDummy: boolean) =>
      runMutation("/api/connections/plaid", {
        method: "POST",
        body: JSON.stringify({
          action: "exchange_public_token",
          publicToken,
          institutionName,
          clearDummy,
        }),
      }),
    [runMutation]
  );

  const syncConnection = useCallback(
    (provider: "simplefin" | "plaid", connectionId: number) =>
      runMutation(
        provider === "simplefin" ? "/api/connections/simplefin" : "/api/connections/plaid",
        {
          method: "POST",
          body: JSON.stringify(
            provider === "simplefin" ? { connectionId } : { action: "sync", connectionId }
          ),
        }
      ),
    [runMutation]
  );

  const deleteConnection = useCallback(
    (id: number) => runMutation(`/api/connections?id=${id}`, { method: "DELETE" }),
    [runMutation]
  );

  return (
    <FinanceContext.Provider
      value={{
        state,
        loading,
        saving,
        error,
        refresh,
        patchFinance,
        saveCard,
        deleteCard,
        savePersonalDebt,
        deletePersonalDebt,
        recordDebtPayment,
        saveBankAccount,
        deleteBankAccount,
        addTransaction,
        importTransactions,
        clearDummyData,
        connectSimpleFin,
        exchangePlaidPublicToken,
        syncConnection,
        deleteConnection,
      }}
    >
      {children}
    </FinanceContext.Provider>
  );
}

export function useFinance(): FinanceContextValue {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error("useFinance must be used inside FinanceProvider");
  return ctx;
}
