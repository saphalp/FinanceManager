"use client";

import React, { useState } from"react";
import { useRouter } from"next/navigation";
import { Lock } from"lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth", {
        method:"POST",
        headers: {"Content-Type":"application/json" },
        body: JSON.stringify({ passcode }),
      });
      if (!res.ok) {
        const j = (await res.json()) as { error?: string };
        throw new Error(j.error || "Invalid passcode");
      }
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to unlock");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f7f6f2] p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-xl border border-[#e4e1da] bg-white p-6 shadow-sm"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#14533c] text-white">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-serif text-xl font-semibold tracking-[-0.02em] text-[#171614]">
              Pocket <span className="text-[#14533c]">Money</span>
            </h1>
            <p className="text-xs text-[#6d6a64]">Enter your passcode to unlock</p>
          </div>
        </div>

        <input
          type="password"
          required
          autoFocus
          placeholder="Passcode"
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
          className="mt-5 w-full rounded-xl border border-[#e4e1da] bg-[#faf9f6] px-3.5 py-2.5 text-sm focus:border-[#14533c] focus:bg-white focus:outline-none"
        />

        {error && <p className="mt-2 text-xs font-medium text-rose-600">{error}</p>}

        <button
          type="submit"
          disabled={busy || !passcode}
          className="mt-4 w-full rounded-xl bg-[#14533c] py-2.5 text-sm font-medium text-white hover:bg-[#114431] disabled:opacity-40"
        >
          {busy ? "Unlocking..." : "Unlock"}
        </button>
      </form>
    </div>
  );
}
