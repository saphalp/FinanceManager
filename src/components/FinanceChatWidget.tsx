"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, MessageSquare, RotateCcw, Send, X } from "lucide-react";
import { useFinance } from "./FinanceProvider";
import { answerFinanceQuestion, type FinanceQaResponse } from "@/lib/finance-qa";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  response?: FinanceQaResponse;
}

const QUICK_QUESTIONS = [
  "What's my safe to spend?",
  "Top spending this month",
  "Which card for groceries?",
  "When am I debt-free?",
  "Any recurring subscriptions?",
];

export function FinanceChatWidget() {
  const { state, timeRange, dateBounds, todayIso, refDate } = useFinance();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [missingApiKey, setMissingApiKey] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nextIdRef = useRef(0);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, busy, open]);

  if (!state) return null;

  const submitQuestion = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || busy) return;

    nextIdRef.current += 1;
    const userId = `u-${nextIdRef.current}`;
    const priorHistory = messages.map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, { id: userId, role: "user", text }]);
    setInput("");
    setBusy(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: text,
          history: priorHistory,
          timeRange,
          todayIso,
        }),
      });

      if (!res.ok) {
        throw new Error("Chat request failed");
      }

      const data = (await res.json()) as FinanceQaResponse & {
        mode?: "gemini" | "local";
        missingApiKey?: boolean;
      };

      if (data.missingApiKey) {
        setMissingApiKey(true);
      } else if (data.mode === "gemini") {
        setMissingApiKey(false);
      }

      nextIdRef.current += 1;
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${nextIdRef.current}`,
          role: "assistant",
          text: data.answer,
          response: data,
        },
      ]);
    } catch {
      const fallback = answerFinanceQuestion(text, state, dateBounds, refDate);
      nextIdRef.current += 1;
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${nextIdRef.current}`,
          role: "assistant",
          text: fallback.answer,
          response: fallback,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitQuestion(input);
  };

  return (
    <div className="fixed right-4 bottom-4 z-40 sm:right-6 sm:bottom-6">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 rounded-full bg-[#14533c] px-4 py-2.5 text-xs font-medium text-white shadow-md transition-colors hover:bg-[#114431]"
          aria-label="Talk to Penny"
        >
          <MessageSquare className="h-4 w-4" />
          <span>Talk to Penny</span>
        </button>
      ) : (
        <div className="flex h-[500px] max-h-[calc(100vh-3rem)] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-[#e4e1da] bg-white shadow-xl sm:w-[400px]">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#e4e1da] bg-[#faf9f6] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-[#171614]">
                Talk to Penny
              </h2>
              <p className="text-[11px] text-[#6d6a64]">
                Live data • {dateBounds.label}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  className="rounded-md p-1.5 text-[#6d6a64] hover:bg-[#eeebe4] hover:text-[#171614]"
                  title="Clear conversation"
                  aria-label="Clear conversation"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md p-1.5 text-[#6d6a64] hover:bg-[#eeebe4] hover:text-[#171614]"
                title="Close chat"
                aria-label="Close chat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.length === 0 ? (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-[#5b5853]">
                  Ask Penny anything about your spending, merchants, budgets, direct deposits, credit cards, or debt payoff plan.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void submitQuestion(q)}
                      className="rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-2.5 py-1.5 text-left text-[11px] font-medium text-[#171614] transition-colors hover:border-[#14533c] hover:bg-[#f2f6f4]"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-lg bg-[#14533c] px-3 py-2 text-xs text-white">
                      {m.text}
                    </div>
                  </div>
                ) : (
                  <div key={m.id} className="flex justify-start">
                    <div className="w-full max-w-[92%] space-y-2 rounded-lg border border-[#e4e1da] bg-[#faf9f6] p-3 text-xs text-[#171614]">
                      <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>

                      {m.response?.highlights && m.response.highlights.length > 0 && (
                        <div className="grid grid-cols-2 gap-1.5 border-t border-[#eeebe4] pt-2">
                          {m.response.highlights.map((h) => (
                            <div
                              key={h.label}
                              className="rounded border border-[#eeebe4] bg-white px-2 py-1"
                            >
                              <p className="text-[10px] text-[#6d6a64]">{h.label}</p>
                              <p className="truncate font-mono text-[11px] font-semibold text-[#171614] tabular-nums">
                                {h.value}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {m.response?.links && m.response.links.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-0.5">
                          {m.response.links.map((lnk) => (
                            <Link
                              key={lnk.href + lnk.label}
                              href={lnk.href}
                              onClick={() => setOpen(false)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#14533c] underline hover:text-[#114431]"
                            >
                              {lnk.label}
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )
              )
            )}

            {busy && (
              <div className="flex justify-start">
                <div className="rounded-lg border border-[#e4e1da] bg-[#faf9f6] px-3 py-2 text-xs text-[#6d6a64]">
                  Reviewing your accounts...
                </div>
              </div>
            )}
          </div>

          {missingApiKey && (
            <div className="border-t border-[#eeebe4] bg-[#faf9f6] px-3 py-1.5 text-[11px] text-[#6d6a64]">
              Add <code className="font-mono text-[#171614]">GEMINI_API_KEY</code> in{" "}
              <code className="font-mono text-[#171614]">.env.local</code> for Gemini replies (using local mode now).
            </div>
          )}

          {/* Input */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-[#e4e1da] bg-white px-3 py-2.5"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Penny about spending, cards, debts..."
              className="flex-1 rounded-lg border border-[#dedad1] bg-[#faf9f6] px-3 py-1.5 text-xs text-[#171614] focus:border-[#14533c] focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim() || busy}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#14533c] text-white transition-colors hover:bg-[#114431] disabled:opacity-40"
              aria-label="Send question"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
