"use client";

import React, { useState } from"react";
import { fmtCurrency, fmtCurrencyExact } from"@/lib/format";
import { PayoffTrajectoryPoint } from"@/lib/finance-engine";
import type { CashFlowDayPoint } from"@/lib/dashboard-engine";
import type { NetWorthPoint } from "@/lib/forecast-engine";
import type { CategorySpendItem } from "@/lib/spending-engine";
import type { EnrichedHolding, PortfolioGrowthPoint } from "@/lib/investments-engine";

const PIE_PALETTE = [
  "#14533c", // Spruce
  "#1f5c8a", // Steel Cobalt
  "#c97a2b", // Amber Ochre
  "#b8473c", // Terracotta
  "#664d8f", // Deep Plum
  "#17857f", // Teal
  "#a34c6b", // Berry Rose
  "#5a7d32", // Olive
  "#7b5e42", // Bronze
  "#6c727a", // Charcoal
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: Number((cx + r * Math.cos(rad)).toFixed(3)),
    y: Number((cy + r * Math.sin(rad)).toFixed(3)),
  };
}

function pieSectorPath(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y} Z`;
}

export function CategoryPieChart({
  items,
  selectedCategory,
  onSelectCategory,
  maxItems,
}: {
  items: CategorySpendItem[];
  selectedCategory?: string;
  onSelectCategory: (category: string) => void;
  maxItems?: number;
}) {
  const [hoveredCat, setHoveredCat] = useState<string | null>(null);
  const rawPositive = items.filter((i) => i.amount > 0);
  if (rawPositive.length === 0) return null;

  const positive =
    maxItems && rawPositive.length > maxItems
      ? rawPositive.slice(0, maxItems)
      : rawPositive;

  const total = positive.reduce((s, i) => s + i.amount, 0);
  const slices = positive.reduce<
    Array<CategorySpendItem & { color: string; startAngle: number; endAngle: number; sweep: number }>
  >((acc, item, idx) => {
    const startAngle = acc.length > 0 ? acc[acc.length - 1].endAngle : 0;
    const sweep = total > 0 ? (item.amount / total) * 360 : 0;
    acc.push({
      ...item,
      color: PIE_PALETTE[idx % PIE_PALETTE.length],
      startAngle,
      endAngle: startAngle + sweep,
      sweep,
    });
    return acc;
  }, []);

  const activeCategory = hoveredCat ?? selectedCategory ?? null;
  const activeSlice = activeCategory
    ? slices.find((s) => s.category === activeCategory) ?? null
    : null;

  return (
    <div className="flex flex-col items-center gap-5 md:flex-row md:items-center">
      <div className="flex shrink-0 flex-col items-center">
        <div className="h-40 w-40">
          <svg
            viewBox="0 0 160 160"
            className="h-full w-full"
            aria-label="Spending by category pie chart"
          >
            {slices.map((s) => {
              const active = !activeCategory || activeCategory === s.category;
              if (s.sweep >= 359.5) {
                return (
                  <circle
                    key={s.category}
                    cx={80}
                    cy={80}
                    r={72}
                    fill={s.color}
                    opacity={active ? 1 : 0.35}
                    className="cursor-pointer transition-opacity hover:opacity-90"
                    onMouseEnter={() => setHoveredCat(s.category)}
                    onMouseLeave={() => setHoveredCat(null)}
                    onClick={() => onSelectCategory(s.category)}
                  >
                    <title>
                      {`${s.category}: ${fmtCurrencyExact(s.amount)} (${s.sharePct.toFixed(1)}%)`}
                    </title>
                  </circle>
                );
              }
              return (
                <path
                  key={s.category}
                  d={pieSectorPath(80, 80, 72, s.startAngle, s.endAngle)}
                  fill={s.color}
                  stroke="#ffffff"
                  strokeWidth="1.5"
                  opacity={active ? 1 : 0.35}
                  className="cursor-pointer transition-opacity hover:opacity-90"
                  onMouseEnter={() => setHoveredCat(s.category)}
                  onMouseLeave={() => setHoveredCat(null)}
                  onClick={() => onSelectCategory(s.category)}
                >
                  <title>
                    {`${s.category}: ${fmtCurrencyExact(s.amount)} (${s.sharePct.toFixed(1)}%)`}
                  </title>
                </path>
              );
            })}
          </svg>
        </div>
        <p className="mt-1.5 h-4 text-center font-mono text-[11px] text-[#5b5853] tabular-nums">
          {activeSlice
            ? `${activeSlice.category}: ${fmtCurrencyExact(activeSlice.amount)} (${activeSlice.sharePct.toFixed(0)}%)`
            : `Total: ${fmtCurrencyExact(total)}`}
        </p>
      </div>

      <div className="grid w-full flex-1 grid-cols-1 gap-1.5 sm:grid-cols-2">
        {slices.map((s) => {
          const isSelected = selectedCategory === s.category;
          const isHighlighted = activeCategory === s.category;
          return (
            <button
              key={s.category}
              type="button"
              onMouseEnter={() => setHoveredCat(s.category)}
              onMouseLeave={() => setHoveredCat(null)}
              onClick={() => onSelectCategory(s.category)}
              className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                isSelected
                  ? "bg-[#f2efe8] ring-1 ring-[#14533c]"
                  : isHighlighted
                  ? "bg-[#faf9f6]"
                  : "hover:bg-[#faf9f6]"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2 pr-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-xs"
                  style={{ backgroundColor: s.color }}
                />
                <span
                  className={`truncate ${
                    isSelected ? "font-semibold text-[#14533c]" : "font-medium text-[#171614]"
                  }`}
                >
                  {s.category}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[11px] font-semibold text-[#171614] tabular-nums">
                {fmtCurrency(s.amount)}
                <span className="ml-1.5 font-normal text-[#8f8c85]">
                  {s.sharePct.toFixed(0)}%
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CategoryBarChart({
  items,
  selectedCategory,
  onSelectCategory,
  maxItems,
}: {
  items: CategorySpendItem[];
  selectedCategory?: string;
  onSelectCategory: (category: string) => void;
  maxItems?: number;
}) {
  const visible = maxItems ? items.slice(0, maxItems) : items;
  if (visible.length === 0) return null;

  const maxAmt = Math.max(1, ...visible.map((i) => i.amount));
  const rowH = 34;
  const labelW = 180;
  const valueW = 112;
  const totalW = 640;
  const barAreaW = totalW - labelW - valueW;
  const chartH = visible.length * rowH + 20;

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${totalW} ${chartH}`}
        className="w-full min-w-[440px] select-none"
        role="img"
        aria-label="Spending by category bar chart"
      >
        {/* Subtle vertical baseline & 50%/100% grid rules */}
        {[0, 0.5, 1].map((t, idx) => {
          const x = labelW + t * barAreaW;
          return (
            <g key={idx}>
              <line
                x1={x}
                y1={4}
                x2={x}
                y2={chartH - 16}
                stroke="currentColor"
                className="text-stone-200"
                strokeWidth="1"
              />
              <text
                x={x}
                y={chartH - 3}
                textAnchor={t === 0 ? "start" : t === 1 ? "end" : "middle"}
                className="fill-stone-400 font-mono text-[9px]"
              >
                {fmtCurrency(maxAmt * t)}
              </text>
            </g>
          );
        })}

        {visible.map((item, idx) => {
          const y = idx * rowH + 6;
          const barW = Math.max(3, (item.amount / maxAmt) * barAreaW);
          const isSelected = selectedCategory === item.category;
          const isTop = idx === 0 && !selectedCategory;

          return (
            <g
              key={item.category}
              className="cursor-pointer group"
              onClick={() => onSelectCategory(item.category)}
            >
              <rect
                x={0}
                y={y - 2}
                width={totalW}
                height={rowH - 4}
                rx="3"
                className={
                  isSelected
                    ? "fill-stone-100"
                    : "fill-transparent group-hover:fill-stone-50"
                }
              />

              <text
                x={6}
                y={y + 15}
                className={`text-[11px] font-medium ${
                  isSelected
                    ? "fill-[#14533c]"
                    : "fill-[#171614]"
                }`}
              >
                {item.category.length > 24
                  ? `${item.category.slice(0, 22)}…`
                  : item.category}
              </text>

              <rect
                x={labelW}
                y={y + 5}
                width={barW}
                height={14}
                rx="2"
                className={
                  isSelected || isTop
                    ? "fill-[#14533c]"
                    : "fill-[#8c857b] group-hover:fill-[#14533c]"
                }
              />

              <text
                x={totalW - 6}
                y={y + 15}
                textAnchor="end"
                className="fill-[#171614] font-mono text-[11px] font-semibold tabular-nums"
              >
                {fmtCurrencyExact(item.amount)} ({item.sharePct.toFixed(0)}%)
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function DebtPaydownChart({ data }: { data: PayoffTrajectoryPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-[#e4e1da] text-sm text-stone-400">
        No active debt to simulate.
      </div>
    );
  }

  const width = 680;
  const height = 230;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const padB = 28;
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
    .join("");

  const areaPath = `${planPath} L${xFor(data.length - 1).toFixed(1)},${(padT + innerH).toFixed(1)} L${xFor(0).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;

  const baselinePath = data
    .map(
      (d, i) =>
        `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(d.baselineMinOnlyDebt).toFixed(1)}`
    )
    .join("");

  const yTicks = [0, 0.5, 1].map((t) => ({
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
          <span className="inline-flex items-center gap-1.5 font-medium text-[#171614]">
            <span className="h-0.5 w-4 bg-[#14533c]" />
            Selected plan
          </span>
          <span className="inline-flex items-center gap-1.5 text-stone-500">
            <span className="h-0.5 w-4 border-t-2 border-dashed border-stone-400" />
            Minimums only
          </span>
        </div>
        {activePoint && (
          <div className="rounded border border-[#e4e1da] bg-[#f7f6f2] px-2.5 py-1 font-mono text-[11px] text-[#171614] tabular-nums">
            {activePoint.label} (Mo {activePoint.month}):{""}
            <span className="font-semibold text-[#14533c]">
              {fmtCurrency(activePoint.totalDebt)}
            </span>{""}
            vs {fmtCurrency(activePoint.baselineMinOnlyDebt)}
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-56 w-full overflow-visible select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="spruceAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#14533c" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#14533c" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {yTicks.map((t, idx) => (
          <g key={idx}>
            <line
              x1={padL}
              y1={t.y}
              x2={width - padR}
              y2={t.y}
              stroke="currentColor"
              className="text-stone-200"
              strokeWidth="1"
            />
            <text
              x={padL - 8}
              y={t.y + 4}
              textAnchor="end"
              className="fill-stone-400 font-mono text-[10px] tabular-nums"
            >
              {t.val >= 1000 ? `$${Math.round(t.val / 1000)}k` : `$${Math.round(t.val)}`}
            </text>
          </g>
        ))}

        <path d={areaPath} fill="url(#spruceAreaGrad)" />
        <path
          d={baselinePath}
          fill="none"
          stroke="#a8a29e"
          strokeWidth="1.75"
          strokeDasharray="4 4"
        />
        <path
          d={planPath}
          fill="none"
          stroke="currentColor"
          className="text-[#14533c]"
          strokeWidth="2.25"
          strokeLinecap="round"
        />

        {xTickIndices.map((idx) => (
          <text
            key={idx}
            x={xFor(idx)}
            y={height - 6}
            textAnchor="middle"
            className="fill-stone-400 font-mono text-[10px]"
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
              stroke="#a8a29e"
              strokeDasharray="3 3"
            />
            <circle
              cx={xFor(hoverIdx)}
              cy={yFor(data[hoverIdx].totalDebt)}
              r="4"
              className="fill-[#14533c] stroke-white"
              strokeWidth="2"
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
            stroke="currentColor"
            className="text-stone-100"
            strokeWidth="14"
          />
          {segments.map((seg, i) => (
            <circle
              key={i}
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth="14"
              strokeDasharray={`${seg.dash} ${seg.gap}`}
              strokeDashoffset={seg.offset}
              strokeLinecap="butt"
            />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[10px] font-medium uppercase tracking-wider text-stone-400">
            {centerLabel}
          </span>
          <span className="font-mono text-sm font-bold text-[#171614] tabular-nums">
            {centerValue}
          </span>
        </div>
      </div>

      <div className="w-full flex-1 space-y-2">
        {positive.map((s, idx) => {
          const pct = total > 0 ? (s.value / total) * 100 : 0;
          return (
            <div key={idx} className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-xs"
                  style={{ backgroundColor: s.color }}
                />
                <span className="text-stone-700">{s.label}</span>
              </div>
              <div className="flex items-center gap-2 font-mono tabular-nums">
                <span className="font-semibold text-[#171614]">
                  {fmtCurrency(s.value)}
                </span>
                <span className="w-10 text-right text-[11px] text-stone-400">
                  {pct.toFixed(0)}%
                </span>
              </div>
            </div>
          );
        })}
        {positive.length === 0 && (
          <p className="text-xs text-stone-400">No items recorded yet.</p>
        )}
      </div>
    </div>
  );
}

export function NetWorthHistoryChart({ snapshots }: { snapshots: NetWorthPoint[] }) {
  if (snapshots.length === 0) return null;

  const width = 540;
  const height = 190;
  const padL = 48;
  const padR = 12;
  const padT = 14;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxMagnitude = Math.max(
    1000,
    ...snapshots.map((s) => Math.max(s.totalAssets, s.totalDebt))
  );

  const slotW = innerW / snapshots.length;
  const barW = Math.min(20, slotW * 0.28);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-4 text-xs text-stone-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-[#14533c]" />
          Assets
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-[#b91c1c]" />
          Debt
        </span>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="h-48 w-full overflow-visible select-none">
        {[0, 0.5, 1].map((t, idx) => {
          const y = padT + innerH - t * innerH;
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="currentColor"
                className="text-stone-200"
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-stone-400 font-mono text-[9px]"
              >
                ${Math.round((maxMagnitude * t) / 1000)}k
              </text>
            </g>
          );
        })}

        {snapshots.map((s, idx) => {
          const cx = padL + idx * slotW + slotW / 2;
          const assetH = Math.max(3, (s.totalAssets / maxMagnitude) * innerH);
          const debtH = Math.max(3, (s.totalDebt / maxMagnitude) * innerH);
          const baseLineY = padT + innerH;

          return (
            <g key={`${s.month}-${idx}`}>
              <rect
                x={cx - barW - 2}
                y={baseLineY - assetH}
                width={barW}
                height={assetH}
                rx="2"
                className="fill-[#14533c]"
              >
                <title>{`Assets: ${fmtCurrency(s.totalAssets)}`}</title>
              </rect>
              <rect
                x={cx + 2}
                y={baseLineY - debtH}
                width={barW}
                height={debtH}
                rx="2"
                className="fill-[#b91c1c]/85"
              >
                <title>{`Debt: ${fmtCurrency(s.totalDebt)}`}</title>
              </rect>
              <text
                x={cx}
                y={baseLineY + 13}
                textAnchor="middle"
                className="fill-stone-500 text-[10px] font-medium"
              >
                {s.month}
              </text>
              <text
                x={cx}
                y={baseLineY + 26}
                textAnchor="middle"
                className={`font-mono text-[9px] font-semibold tabular-nums ${
                  s.netWorth >= 0
                    ? "fill-[#15803d]"
                    : "fill-stone-500"
                }`}
              >
                {fmtCurrency(s.netWorth)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function CashFlowProjectionChart({
  data,
  onSelectDate,
}: {
  data: CashFlowDayPoint[];
  onSelectDate?: (date: string) => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0) return null;

  const width = 680;
  const height = 210;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const allVals = data.flatMap((d) =>
    d.actualNet !== null ? [d.actualNet, d.projectedNet, 0] : [d.projectedNet, 0]
  );
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(500, ...allVals);
  const span = Math.max(100, maxVal - minVal);

  const xFor = (i: number) =>
    data.length === 1 ? padL : padL + (i / (data.length - 1)) * innerW;
  const yFor = (v: number) => padT + innerH - ((v - minVal) / span) * innerH;

  const actualPoints = data
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => d.actualNet !== null);

  const actualPath = actualPoints
    .map(
      ({ d, i }, idx) =>
        `${idx === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(d.actualNet!).toFixed(1)}`
    )
    .join("");

  const lastActualIdx = actualPoints.length > 0 ? actualPoints[actualPoints.length - 1].i : 0;
  const projPoints = data.slice(lastActualIdx);
  const projPath = projPoints
    .map(
      (d, idx) =>
        `${idx === 0 ? "M" : "L"}${xFor(lastActualIdx + idx).toFixed(1)},${yFor(
          d.projectedNet
        ).toFixed(1)}`
    )
    .join("");

  const zeroY = yFor(0);
  const activePoint = hoverIdx !== null ? data[hoverIdx] : null;
  const xTicks = [0, Math.floor(data.length / 3), Math.floor((data.length * 2) / 3), data.length - 1];

  return (
    <div className="w-full">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4 text-stone-500">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#171614]">
            <span className="h-0.5 w-4 bg-[#171614]" />
            Actual net cash flow
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 border-t-2 border-dashed border-[#14533c]" />
            Projected with upcoming bills
          </span>
        </div>

        {activePoint && (
          <div className="rounded border border-[#e4e1da] bg-[#f7f6f2] px-2 py-0.5 font-mono text-[11px] text-[#171614] tabular-nums">
            {activePoint.date}:{""}
            {activePoint.actualNet !== null
              ? fmtCurrency(activePoint.actualNet)
              : `${fmtCurrency(activePoint.projectedNet)} proj`}
            {activePoint.events.length > 0 && ` • ${activePoint.events.join(",")}`}
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-48 w-full overflow-visible select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <line
          x1={padL}
          y1={zeroY}
          x2={width - padR}
          y2={zeroY}
          stroke="currentColor"
          className="text-stone-300"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <text
          x={padL - 8}
          y={zeroY + 4}
          textAnchor="end"
          className="fill-stone-400 font-mono text-[10px]"
        >
          $0
        </text>
        <text
          x={padL - 8}
          y={padT + 8}
          textAnchor="end"
          className="fill-stone-400 font-mono text-[10px]"
        >
          {fmtCurrency(maxVal)}
        </text>
        {minVal < 0 && (
          <text
            x={padL - 8}
            y={padT + innerH}
            textAnchor="end"
            className="fill-stone-400 font-mono text-[10px]"
          >
            {fmtCurrency(minVal)}
          </text>
        )}

        {actualPath && (
          <path
            d={actualPath}
            fill="none"
            stroke="currentColor"
            className="text-[#171614]"
            strokeWidth="2.25"
            strokeLinecap="round"
          />
        )}

        {projPath && (
          <path
            d={projPath}
            fill="none"
            stroke="currentColor"
            className="text-[#14533c]"
            strokeWidth="2"
            strokeDasharray="5 4"
            strokeLinecap="round"
          />
        )}

        {data.map((d, i) =>
          d.events.length > 0 ? (
            <circle
              key={`ev-${i}`}
              cx={xFor(i)}
              cy={yFor(d.projectedNet)}
              r="3.5"
              className="fill-[#b91c1c] stroke-white"
              strokeWidth="1.5"
            />
          ) : null
        )}

        {xTicks.map((idx) => (
          <text
            key={idx}
            x={xFor(idx)}
            y={height - 6}
            textAnchor="middle"
            className="fill-stone-400 font-mono text-[10px]"
          >
            Day {data[idx]?.label}
          </text>
        ))}

        {hoverIdx !== null && (
          <line
            x1={xFor(hoverIdx)}
            y1={padT}
            x2={xFor(hoverIdx)}
            y2={padT + innerH}
            stroke="#a8a29e"
            strokeDasharray="2 2"
          />
        )}

        {data.map((d, i) => (
          <rect
            key={i}
            x={xFor(i) - innerW / Math.max(2, data.length * 2)}
            y={padT}
            width={innerW / Math.max(1, data.length)}
            height={innerH}
            fill="transparent"
            className={onSelectDate && d.actualNet !== null ? "cursor-pointer" : ""}
            onMouseEnter={() => setHoverIdx(i)}
            onClick={() => {
              if (onSelectDate && d.actualNet !== null) {
                onSelectDate(d.date);
              }
            }}
          />
        ))}
      </svg>
    </div>
  );
}

export function HoldingsBarChart({
  holdings,
  selectedTicker,
  onSelectTicker,
}: {
  holdings: EnrichedHolding[];
  selectedTicker?: string;
  onSelectTicker?: (ticker: string) => void;
}) {
  const rows = holdings.filter((h) => h.value > 0).slice(0, 8);
  const maxVal = Math.max(...rows.map((h) => h.value), 1);

  if (rows.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-stone-200 text-xs text-stone-400">
        No holdings to chart yet
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {rows.map((h) => {
        const pct = Math.max(4, (h.value / maxVal) * 100);
        const isSelected = selectedTicker === h.ticker;
        const dimmed = Boolean(selectedTicker && selectedTicker !== "All" && !isSelected);
        const hasGl = h.gainLossPct !== null;
        const pos = (h.gainLossPct ?? 0) >= 0;

        return (
          <button
            key={h.id}
            type="button"
            onClick={() => onSelectTicker?.(h.ticker)}
            className={`group block w-full text-left transition-opacity ${
              dimmed ? "opacity-40 hover:opacity-75" : ""
            }`}
          >
            <div className="mb-1 flex items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 rounded bg-[#f1efe9] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#181613]">
                  {h.ticker}
                </span>
                <span className="truncate text-[#635d55]">{h.name}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2.5 font-mono tabular-nums">
                {hasGl && (
                  <span
                    className={`text-[11px] font-medium ${
                      pos ? "text-[#14533c]" : "text-[#b8473c]"
                    }`}
                  >
                    {pos ? "+" : ""}
                    {h.gainLossPct!.toFixed(1)}%
                  </span>
                )}
                <span className="text-[11px] text-[#8c857b]">{h.weightPct.toFixed(1)}%</span>
                <span className="font-semibold text-[#181613]">{fmtCurrency(h.value)}</span>
              </div>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#f1efe9]">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${pct}%`,
                  backgroundColor: isSelected ? "#0f3f2d" : "#14533c",
                }}
              />
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function PortfolioGrowthChart({ points }: { points: PortfolioGrowthPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length < 2) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-stone-200 text-xs text-stone-400">
        Insufficient horizon data
      </div>
    );
  }

  const width = 640;
  const height = 220;
  const padL = 64;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxY = Math.max(...points.map((p) => p.projectedValue), 100);
  const xFor = (i: number) => padL + (i / Math.max(1, points.length - 1)) * innerW;
  const yFor = (v: number) => padT + (1 - v / maxY) * innerH;

  const projectedPath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${xFor(i).toFixed(1)} ${yFor(p.projectedValue).toFixed(1)}`)
    .join(" ");
  const contributedPath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${xFor(i).toFixed(1)} ${yFor(p.totalContributed).toFixed(1)}`)
    .join(" ");
  const areaPath = `${projectedPath} L ${xFor(points.length - 1).toFixed(1)} ${(padT + innerH).toFixed(
    1
  )} L ${xFor(0).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

  const activePoint = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1];
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    val: maxY * t,
    y: yFor(maxY * t),
  }));
  const xTicks = points
    .map((_, idx) => idx)
    .filter((idx) => {
      if (points.length <= 7) return true;
      const step = Math.ceil((points.length - 1) / 5);
      return idx === 0 || idx === points.length - 1 || idx % step === 0;
    });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5 text-[#181613]">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#14533c]" />
            Projected Portfolio
          </span>
          <span className="flex items-center gap-1.5 text-[#635d55]">
            <span className="inline-block h-0.5 w-3.5 border-t-2 border-dashed border-[#8c857b]" />
            Total Contributed
          </span>
        </div>
        {activePoint && (
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
            <span className="font-semibold text-[#181613]">{activePoint.label}</span>
            <span className="text-[#14533c]">
              Value: <strong>{fmtCurrency(activePoint.projectedValue)}</strong>
            </span>
            <span className="text-[#635d55]">
              Principal: {fmtCurrency(activePoint.totalContributed)}
            </span>
            <span className="text-[#14533c]">
              Growth: +{fmtCurrency(activePoint.investmentGrowth)}
            </span>
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {yTicks.map((t, idx) => (
          <g key={idx}>
            <line
              x1={padL}
              y1={t.y}
              x2={width - padR}
              y2={t.y}
              stroke="#eceae4"
              strokeWidth="1"
            />
            <text
              x={padL - 8}
              y={t.y + 3}
              textAnchor="end"
              className="fill-[#8c857b] font-mono text-[10px]"
            >
              {fmtCurrency(t.val)}
            </text>
          </g>
        ))}

        <path d={areaPath} fill="rgba(20, 83, 60, 0.08)" />
        <path
          d={contributedPath}
          fill="none"
          stroke="#8c857b"
          strokeWidth="2"
          strokeDasharray="5 4"
          strokeLinecap="round"
        />
        <path
          d={projectedPath}
          fill="none"
          stroke="#14533c"
          strokeWidth="2.5"
          strokeLinecap="round"
        />

        {xTicks.map((idx) => (
          <text
            key={idx}
            x={xFor(idx)}
            y={height - 6}
            textAnchor="middle"
            className="fill-[#8c857b] font-mono text-[10px]"
          >
            {points[idx]?.label}
          </text>
        ))}

        {hoverIdx !== null && (
          <>
            <line
              x1={xFor(hoverIdx)}
              y1={padT}
              x2={xFor(hoverIdx)}
              y2={padT + innerH}
              stroke="#a8a29e"
              strokeDasharray="2 2"
            />
            <circle
              cx={xFor(hoverIdx)}
              cy={yFor(points[hoverIdx].projectedValue)}
              r="4"
              fill="#14533c"
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          </>
        )}

        {points.map((_, i) => (
          <rect
            key={i}
            x={xFor(i) - innerW / Math.max(2, points.length * 2)}
            y={padT}
            width={innerW / Math.max(1, points.length)}
            height={innerH}
            fill="transparent"
            onMouseEnter={() => setHoverIdx(i)}
          />
        ))}
      </svg>
    </div>
  );
}
