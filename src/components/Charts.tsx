"use client";

import React, { useState } from "react";
import { fmtCurrency } from "@/lib/format";
import { PayoffTrajectoryPoint } from "@/lib/finance-engine";
import { MonthlySnapshot } from "@/lib/types";

export function DebtPaydownChart({ data }: { data: PayoffTrajectoryPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-400">
        No active debt to simulate.
      </div>
    );
  }

  const width = 680;
  const height = 240;
  const padL = 58;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxVal = Math.max(
    1000,
    ...data.map((d) => Math.max(d.totalDebt, d.baselineMinOnlyDebt))
  );

  const xFor = (i: number) =>
    data.length === 1 ? padL : padL + (i / (data.length - 1)) * innerW;
  const yFor = (val: number) => padT + innerH - (val / maxVal) * innerH;

  const planPath = data
    .map((d, i) => `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(d.totalDebt).toFixed(1)}`)
    .join(" ");

  const areaPath = `${planPath} L${xFor(data.length - 1).toFixed(1)},${(padT + innerH).toFixed(1)} L${xFor(0).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;

  const baselinePath = data
    .map(
      (d, i) =>
        `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(d.baselineMinOnlyDebt).toFixed(1)}`
    )
    .join(" ");

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    val: maxVal * t,
    y: yFor(maxVal * t),
  }));

  const step = Math.max(1, Math.floor((data.length - 1) / 5));
  const xTickIndices = data
    .map((_, i) => i)
    .filter((i) => i === 0 || i === data.length - 1 || i % step === 0);

  const activePoint = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div className="relative w-full">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
            Recommended Plan
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-500">
            <span className="h-0.5 w-4 border-t-2 border-dashed border-slate-400" />
            Minimums Only
          </span>
        </div>
        {activePoint && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 tabular-nums">
            <span className="font-semibold">{activePoint.label}</span> (Mo {activePoint.month}):{" "}
            <span className="font-semibold text-blue-700">
              {fmtCurrency(activePoint.totalDebt)}
            </span>{" "}
            vs {fmtCurrency(activePoint.baselineMinOnlyDebt)} baseline
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-60 w-full overflow-visible select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="debtAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#2563eb" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {yTicks.map((t, idx) => (
          <g key={idx}>
            <line
              x1={padL}
              y1={t.y}
              x2={width - padR}
              y2={t.y}
              stroke="#e2e8f0"
              strokeWidth="1"
            />
            <text
              x={padL - 8}
              y={t.y + 4}
              textAnchor="end"
              className="fill-slate-400 text-[10px] tabular-nums"
            >
              {t.val >= 1000 ? `$${Math.round(t.val / 1000)}k` : `$${Math.round(t.val)}`}
            </text>
          </g>
        ))}

        <path d={areaPath} fill="url(#debtAreaGrad)" />
        <path
          d={baselinePath}
          fill="none"
          stroke="#94a3b8"
          strokeWidth="2"
          strokeDasharray="5 4"
        />
        <path d={planPath} fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" />

        {xTickIndices.map((idx) => (
          <text
            key={idx}
            x={xFor(idx)}
            y={height - 6}
            textAnchor="middle"
            className="fill-slate-400 text-[10px]"
          >
            {data[idx].label}
          </text>
        ))}

        {hoverIdx !== null && (
          <g>
            <line
              x1={xFor(hoverIdx)}
              y1={padT}
              x2={xFor(hoverIdx)}
              y2={padT + innerH}
              stroke="#cbd5e1"
              strokeDasharray="3 3"
            />
            <circle
              cx={xFor(hoverIdx)}
              cy={yFor(data[hoverIdx].totalDebt)}
              r="4.5"
              className="fill-blue-600 stroke-white"
              strokeWidth="2"
            />
            <circle
              cx={xFor(hoverIdx)}
              cy={yFor(data[hoverIdx].baselineMinOnlyDebt)}
              r="3.5"
              className="fill-slate-400 stroke-white"
              strokeWidth="1.5"
            />
          </g>
        )}

        {data.map((_, i) => (
          <rect
            key={i}
            x={xFor(i) - innerW / Math.max(2, data.length * 2)}
            y={padT}
            width={innerW / Math.max(1, data.length)}
            height={innerH}
            fill="transparent"
            onMouseEnter={() => setHoverIdx(i)}
          />
        ))}
      </svg>
    </div>
  );
}

export interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

export function DonutBreakdownChart({
  slices,
  centerLabel,
  centerValue,
}: {
  slices: DonutSlice[];
  centerLabel: string;
  centerValue: string;
}) {
  const positive = slices.filter((s) => s.value > 0);
  const total = positive.reduce((acc, s) => acc + s.value, 0);
  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  const segments = positive.reduce<
    Array<DonutSlice & { dash: number; gap: number; offset: number }>
  >((acc, s) => {
    const prevUsed = acc.reduce((sum, item) => sum + item.dash, 0);
    const pct = total > 0 ? s.value / total : 0;
    const dash = pct * circumference;
    acc.push({
      ...s,
      dash,
      gap: circumference - dash,
      offset: -prevUsed,
    });
    return acc;
  }, []);

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <div className="relative h-36 w-36 shrink-0">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="#f1f5f9"
            strokeWidth="16"
          />
          {segments.map((seg, i) => (
            <circle
              key={i}
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth="16"
              strokeDasharray={`${seg.dash} ${seg.gap}`}
              strokeDashoffset={seg.offset}
              strokeLinecap="butt"
            />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            {centerLabel}
          </span>
          <span className="text-base font-bold text-slate-900 tabular-nums">{centerValue}</span>
        </div>
      </div>

      <div className="flex-1 space-y-2 w-full">
        {positive.map((s, idx) => {
          const pct = total > 0 ? (s.value / total) * 100 : 0;
          return (
            <div key={idx} className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: s.color }}
                />
                <span className="text-slate-700">{s.label}</span>
              </div>
              <div className="flex items-center gap-2 tabular-nums">
                <span className="font-semibold text-slate-900">{fmtCurrency(s.value)}</span>
                <span className="w-11 text-right text-xs text-slate-400">{pct.toFixed(0)}%</span>
              </div>
            </div>
          );
        })}
        {positive.length === 0 && (
          <p className="text-sm text-slate-400">No items recorded yet.</p>
        )}
      </div>
    </div>
  );
}

export function NetWorthHistoryChart({ snapshots }: { snapshots: MonthlySnapshot[] }) {
  if (snapshots.length === 0) return null;

  const maxMagnitude = Math.max(
    1000,
    ...snapshots.map((s) => Math.max(s.totalAssets, s.totalDebt))
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
          Total Assets
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
          Total Debt
        </span>
      </div>
      <div className="grid grid-cols-5 gap-3 pt-2">
        {snapshots.map((s) => {
          const assetH = Math.max(8, Math.round((s.totalAssets / maxMagnitude) * 120));
          const debtH = Math.max(8, Math.round((s.totalDebt / maxMagnitude) * 120));
          return (
            <div key={s.id} className="flex flex-col items-center">
              <div className="flex h-32 items-end gap-1.5">
                <div
                  className="w-4 rounded-t-md bg-emerald-500/90 transition-all"
                  style={{ height: `${assetH}px` }}
                  title={`Assets: ${fmtCurrency(s.totalAssets)}`}
                />
                <div
                  className="w-4 rounded-t-md bg-rose-500/90 transition-all"
                  style={{ height: `${debtH}px` }}
                  title={`Debt: ${fmtCurrency(s.totalDebt)}`}
                />
              </div>
              <span className="mt-2 text-xs font-medium text-slate-600">{s.month}</span>
              <span
                className={`text-[11px] font-semibold tabular-nums ${
                  s.netWorth >= 0 ? "text-emerald-600" : "text-slate-500"
                }`}
              >
                {fmtCurrency(s.netWorth)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
