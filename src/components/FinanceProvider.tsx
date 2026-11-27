"use client";

import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { FinanceState, TimeRangeSelection, TransactionSplit } from "@/lib/types";
import { DateRangeBounds, resolveTimeRangeBounds } from "@/lib/spending-engine";

interface FinanceContextValue {
  state: FinanceState | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  timeRange: TimeRangeSelection;
  setTimeRange: (next: TimeRangeSelection) => void;
  dateBounds: DateRangeBounds;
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
  recategorizeTransaction: (
    transactionId: number,
    category: string,
    alwaysRulePattern?: string | null
  ) => Promise<void>;
  splitTransaction: (transactionId: number, splits: TransactionSplit[]) => Promise<void>;
  deleteCategoryRule: (ruleId: number) => Promise<void>;
  clearDummyData: () => Promise<void>;
  connectSimpleFin: (setupToken: string, clearDummy: boolean) => Promise<void>;
  exchangePlaidPublicToken: (
    publicToken: string,
    institutionName: string,
    clearDummy: boolean
  ) => Promise<void>;
  syncConnection: (provider: "simplefin" | "plaid", connectionId: number) => Promise<void>;
  deleteConnection: (id: number, deleteData?: boolean) => Promise<void>;
  saveGoal: (payload: Record<string, unknown>) => Promise<void>;
  contributeToGoal: (id: number, amount: number) => Promise<void>;
  deleteGoal: (id: number) => Promise<void>;
  saveHolding: (payload: Record<string, unknown>) => Promise<void>;
  deleteHolding: (id: string) => Promise<void>;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

function defaultTimeRange(refIso?: string): TimeRangeSelection {
  const now = refIso ? new Date(`${refIso}T12:00:00`) : new Date();
  const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const end = refIso ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return {
    preset: "this_month",
    customStart: start,
    customEnd: end,
  };
}

export function FinanceProvider({
  initialState,
  initialDateIso,
  children,
}: {
  initialState: FinanceState;
  initialDateIso?: string;
  children: React.ReactNode;
}) {
  const [state, setState] = useState<FinanceState | null>(initialState);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [timeRange, setTimeRange] = useState<TimeRangeSelection>(() =>
    defaultTimeRange(initialDateIso)
  );

  const dateBounds = useMemo(() => {
    const refDate = initialDateIso ? new Date(`${initialDateIso}T12:00:00`) : new Date();
    return resolveTimeRangeBounds(timeRange, refDate);
  }, [timeRange, initialDateIso]);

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

  const recategorizeTransaction = useCallback(
    (transactionId: number, category: string, alwaysRulePattern?: string | null) =>
      runMutation("/api/transactions", {
        method: "PATCH",
        body: JSON.stringify({
          action: "recategorize",
          transactionId,
          category,
          alwaysRulePattern: alwaysRulePattern ?? null,
        }),
      }),
    [runMutation]
  );

  const splitTransaction = useCallback(
    (transactionId: number, splits: TransactionSplit[]) =>
      runMutation("/api/transactions", {
        method: "PATCH",
        body: JSON.stringify({ action: "split", transactionId, splits }),
      }),
    [runMutation]
  );

  const deleteCategoryRule = useCallback(
    (ruleId: number) =>
      runMutation("/api/transactions", {
        method: "PATCH",
        body: JSON.stringify({ action: "delete_rule", ruleId }),
      }),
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
    (id: number, deleteData = false) =>
      runMutation(`/api/connections?id=${id}&deleteData=${deleteData ? "true" : "false"}`, {
        method: "DELETE",
      }),
    [runMutation]
  );

  const saveGoal = useCallback(
    (payload: Record<string, unknown>) =>
      runMutation("/api/goals", { method: "POST", body: JSON.stringify(payload) }),
    [runMutation]
  );

  const contributeToGoal = useCallback(
    (id: number, amount: number) =>
      runMutation("/api/goals", {
        method: "POST",
        body: JSON.stringify({ action: "contribute", id, amount }),
      }),
    [runMutation]
  );

  const deleteGoal = useCallback(
    (id: number) => runMutation(`/api/goals?id=${id}`, { method: "DELETE" }),
    [runMutation]
  );

  const saveHolding = useCallback(
    (payload: Record<string, unknown>) =>
      runMutation("/api/investments", { method: "POST", body: JSON.stringify(payload) }),
    [runMutation]
  );

  const deleteHolding = useCallback(
    (id: string) =>
      runMutation(`/api/investments?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
    [runMutation]
  );

  return (
    <FinanceContext.Provider
      value={{
        state,
        loading,
        saving,
        error,
        timeRange,
        setTimeRange,
        dateBounds,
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
        recategorizeTransaction,
        splitTransaction,
        deleteCategoryRule,
        clearDummyData,
        connectSimpleFin,
        exchangePlaidPublicToken,
        syncConnection,
        deleteConnection,
        saveGoal,
        contributeToGoal,
        deleteGoal,
        saveHolding,
        deleteHolding,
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
