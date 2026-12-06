"use client";

import React, { useState } from "react";

function getInitials(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function MerchantLogo({
  name,
  domain,
  monogramBg = "#eef5f1",
  monogramText = "#14533c",
  size = "md",
}: {
  name: string;
  domain?: string | null;
  monogramBg?: string;
  monogramText?: string;
  size?: "sm" | "md" | "lg";
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const boxSize =
    size === "sm" ? "h-8 w-8 text-[11px]" : size === "lg" ? "h-11 w-11 text-xs" : "h-9 w-9 text-xs";

  if (!domain || imgFailed) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center rounded-xl border border-[#e4e1da] font-mono font-semibold ${boxSize}`}
        style={{ backgroundColor: monogramBg, color: monogramText }}
        aria-hidden="true"
      >
        {getInitials(name)}
      </div>
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#e4e1da] bg-white p-1.5 ${boxSize}`}
    >
      {/* Standard img tag avoids Next/Image remote domain config for dynamic favicons */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`}
        alt={`${name} logo`}
        className="h-full w-full object-contain"
        loading="lazy"
        onError={() => setImgFailed(true)}
      />
    </div>
  );
}
