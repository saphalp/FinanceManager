"use client";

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

export async function loadPlaidScript(): Promise<void> {
  if (typeof window === "undefined") return;
  if (window.Plaid) return;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://cdn.plaid.com/link/v2/stable/link-initialize.js"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error("Failed to load Plaid Link script")),
        { once: true }
      );
      return;
    }
    const s = document.createElement("script");
    s.src = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Failed to load Plaid Link script"));
    document.head.appendChild(s);
  });
}
