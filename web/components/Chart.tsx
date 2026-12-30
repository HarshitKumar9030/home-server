"use client";
// Line chart with a scrub hairline, after Stageshow's chart-scrub: the pointer drags
// a hairline and a dot along the curve and the headline value follows the point under it.
import { useMemo, useRef, useState } from "react";

export type Series = { key: string; label: string; color: string; values: number[] };

export default function Chart({
  series, times, height = 140, max, format, onScrub, fill = true,
}: {
  series: Series[];
  times: number[];
  height?: number;
  max?: number;
  format: (v: number) => string;
  onScrub?: (i: number | null) => void;
  fill?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const n = times.length;
  const W = 1000, H = height;
  const top = useMemo(() => {
    const m = Math.max(...series.flatMap((s) => s.values), 0);
    return max ?? (m <= 0 ? 1 : m * 1.15);
  }, [series, max]);
  const x = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * W);
  const y = (v: number) => H - 2 - (Math.min(v, top) / top) * (H - 8);
  const path = (vs: number[]) => vs.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");

  const move = (e: React.PointerEvent) => {
    if (!ref.current || n < 2) return;
    const r = ref.current.getBoundingClientRect();
    const i = Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (n - 1));
    setHover(i);
    onScrub?.(i);
  };
  const leave = () => { setHover(null); onScrub?.(null); };
  const fmtT = (t: number) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  if (n < 2) {
    return <div className="empty-note" style={{ height: height + 18, display: "grid", placeItems: "center" }}>Collecting data. The first points arrive in a few seconds.</div>;
  }

  return (
    <div className="chart" ref={ref} onPointerMove={move} onPointerLeave={leave}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height }}>
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`g-${s.key}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={s.color} stopOpacity="0.14" />
              <stop offset="1" stopColor={s.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        {[0, 0.5].map((f) => <line key={f} className="chart-grid" x1="0" x2={W} y1={H * f} y2={H * f} />)}
        {series.map((s) => (
          <g key={s.key}>
            {fill && <path d={`${path(s.values)}L${W},${H}L0,${H}Z`} fill={`url(#g-${s.key})`} />}
            <path className="chart-line" d={path(s.values)} stroke={s.color} />
          </g>
        ))}
      </svg>
      <span className="chart-scale" style={{ top: 0 }}>{format(top)}</span>
      <span className="chart-scale" style={{ top: height / 2 }}>{format(top / 2)}</span>
      {hover === null && series.map((s) => (
        <div key={s.key} className="chart-dot chart-now" style={{ left: "100%", top: (y(s.values[n - 1]) / H) * height, background: s.color }} />
      ))}
      {hover !== null && (
        <>
          <div className="chart-hair" style={{ left: `${(hover / (n - 1)) * 100}%` }} />
          {series.map((s) => (
            <div key={s.key} className="chart-dot" style={{ left: `${(hover / (n - 1)) * 100}%`, top: (y(s.values[hover]) / H) * height, background: s.color }} />
          ))}
        </>
      )}
      <div className="chart-axis">
        <span>{fmtT(times[0])}</span>
        <span>{hover !== null ? `${fmtT(times[hover])} · ${series.map((s) => format(s.values[hover])).join(" / ")}` : ""}</span>
        <span>now</span>
      </div>
    </div>
  );
}

/** A progress ring: one track, one arc, round caps (craft.md). */
export function Ring({ value, size = 56, tone }: { value: number; size?: number; tone?: string }) {
  const r = (size - 6) / 2, c = 2 * Math.PI * r;
  const color = tone ?? (value > 90 ? "var(--ss-danger)" : value > 75 ? "var(--ss-warning)" : "var(--ss-accent)");
  return (
    <svg className="ring-svg" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--ss-ink-2)" strokeWidth="5" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round"
        strokeDasharray={`${(Math.min(value, 100) / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: "stroke-dasharray .7s cubic-bezier(.25,.8,.25,1)" }} />
    </svg>
  );
}
