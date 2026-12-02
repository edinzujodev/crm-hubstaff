"use client";

import { useEffect, useRef, useState } from "react";
import { niceScale } from "@/lib/chart";

export type StackSeries = { key: string; label: string; color: string };
export type StackColumn = { key: string; label: string; values: Record<string, number>; context: string };

const H = 170;
const M = { top: 20, right: 8, bottom: 26, left: 32 };
const GAP = 2;

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const days = (n: number) => `${fmt(n)} ${n === 1 ? "day" : "days"}`;

/**
 * Columns of days, stacked by series in a fixed order (the same colour per series everywhere), on a zero baseline.
 * A 2px gap between segments, a 4px rounded top on each column, the total above every column that has one, and a
 * tooltip on every segment through the surrounding ChartTip. The legend sits above.
 */
export function StackedColumns({
  series,
  columns,
  ariaLabel,
  empty,
  width,
  showTotals = true,
}: {
  series: StackSeries[];
  columns: StackColumn[];
  ariaLabel: string;
  empty: string;
  /** Drawing width. Left out, the chart measures the width it gets, so its height and text size stay the same on any screen. */
  width?: number;
  /** The total above every column (off for many thin columns, where the tooltip has it). */
  showTotals?: boolean;
}) {
  const totals = columns.map((c) => series.reduce((n, s) => n + (c.values[s.key] ?? 0), 0));
  const max = Math.max(0, ...totals);
  // Only the series that appear get a legend entry, and only when there is more than one (the title names a single one).
  const shown = series.filter((s) => columns.some((c) => (c.values[s.key] ?? 0) > 0));
  const box = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<number | null>(null);
  useEffect(() => {
    if (width !== undefined || !box.current) return;
    const el = box.current;
    const ro = new ResizeObserver(() => setMeasured(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);
  const W = width ?? measured;

  return (
    <div>
      {shown.length > 1 && (
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {shown.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
              {s.label}
              <span className="font-medium tabular-nums text-foreground">{fmt(columns.reduce((n, c) => n + (c.values[s.key] ?? 0), 0))}</span>
            </li>
          ))}
        </ul>
      )}
      <div ref={box}>
        {max === 0 ? (
          <p className="py-10 text-center text-sm text-muted">{empty}</p>
        ) : W ? (
          <Plot series={series} columns={columns} totals={totals} max={max} ariaLabel={ariaLabel} W={W} showTotals={showTotals} />
        ) : (
          // Until the width is known: the same height, so nothing jumps.
          <div style={{ height: H }} aria-hidden />
        )}
      </div>
    </div>
  );
}

function Plot({
  series,
  columns,
  totals,
  max,
  ariaLabel,
  W,
  showTotals,
}: {
  series: StackSeries[];
  columns: StackColumn[];
  totals: number[];
  max: number;
  ariaLabel: string;
  W: number;
  showTotals: boolean;
}) {
  // Whole days on the axis.
  const nice = niceScale(max, 3);
  const step = Math.max(1, nice.step);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const base = M.top + plotH;
  const slot = plotW / columns.length;
  const bw = Math.min(40, Math.max(4, slot * 0.55));
  const y = (v: number) => base - (v / top) * plotH;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} className="block h-auto w-full">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--viz-axis)" : "var(--viz-grid)"} strokeWidth={1} />
          <text x={M.left - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--viz-muted)">
            {fmt(t)}
          </text>
        </g>
      ))}

      {columns.map((c, i) => {
        const x = M.left + i * slot + (slot - bw) / 2;
        const parts = series.map((s) => ({ s, v: c.values[s.key] ?? 0 })).filter((p) => p.v > 0);
        let at = 0;
        return (
          <g key={c.key}>
            {parts.map((p, j) => {
              const y0 = y(at);
              at += p.v;
              const y1 = y(at);
              // A 2px surface gap above every segment but the top one.
              const last = j === parts.length - 1;
              const h = Math.max(1, y0 - y1 - (last ? 0 : GAP));
              const yt = y0 - h;
              const r = last ? Math.min(4, h, bw / 2) : 0;
              const d = r
                ? `M${x},${y0} V${yt + r} Q${x},${yt} ${x + r},${yt} H${x + bw - r} Q${x + bw},${yt} ${x + bw},${yt + r} V${y0} Z`
                : `M${x},${y0} V${yt} H${x + bw} V${y0} Z`;
              return (
                <path
                  key={p.s.key}
                  d={d}
                  fill={p.s.color}
                  data-tip={`${days(p.v)} ${p.s.label.toLowerCase()}\n${c.context}${parts.length > 1 ? ` · ${days(totals[i])} in all` : ""}`}
                  tabIndex={0}
                  className="outline-none hover:opacity-75 focus:opacity-75"
                />
              );
            })}
            {showTotals && totals[i] > 0 && (
              <text x={x + bw / 2} y={y(totals[i]) - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--foreground)" pointerEvents="none">
                {fmt(totals[i])}
              </text>
            )}
            {c.label && (
              <text x={M.left + i * slot + slot / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--viz-muted)">
                {c.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
