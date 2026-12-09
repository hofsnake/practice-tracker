import type { ReactNode } from "react";
import { statusLabel, type SkillStatus, type StatusCounts } from "./domain/analysis";

/** Small hand-made charts. No chart library: they stay light and scale to any phone width. */

export const STATUS_ORDER: SkillStatus[] = ["solid", "dropped", "working", "struggling", "not-practiced"];

export const STATUS_COLOR: Record<SkillStatus, string> = {
  solid: "#0e6b66",
  dropped: "#e0a030",
  working: "#8cc7c0",
  struggling: "#b84a2e",
  "not-practiced": "#d3cbbd",
};

export function StatusLegend({ only }: { only?: SkillStatus[] }) {
  return (
    <ul className="legend" aria-label="Colour key">
      {(only ?? STATUS_ORDER).map((status) => (
        <li key={status}>
          <span className="swatch" style={{ background: STATUS_COLOR[status] }} aria-hidden="true" />
          {statusLabel(status)}
        </li>
      ))}
    </ul>
  );
}

/** One horizontal bar split by status. Zero-size parts are left out. */
export function StatusBar({ counts, label }: { counts: StatusCounts; label: string }) {
  const total = STATUS_ORDER.reduce((sum, status) => sum + counts[status], 0);
  if (total === 0) return <div className="statusbar empty" role="img" aria-label={`${label}: no students`} />;
  const text = STATUS_ORDER.filter((status) => counts[status] > 0)
    .map((status) => `${counts[status]} ${statusLabel(status).toLowerCase()}`)
    .join(", ");
  return (
    <div className="statusbar" role="img" aria-label={`${label}: ${text}`}>
      {STATUS_ORDER.filter((status) => counts[status] > 0).map((status) => (
        <span
          key={status}
          style={{ flexGrow: counts[status], background: STATUS_COLOR[status], color: status === "working" || status === "not-practiced" || status === "dropped" ? "#1b2430" : "#fff" }}
        >
          {counts[status]}
        </span>
      ))}
    </div>
  );
}

export type Segment = { key: string; label: string; value: number; color: string; dark?: boolean };

/** A single bar split into labeled parts. Zero-size parts are left out. */
export function SegmentBar({ segments, label }: { segments: Segment[]; label: string }) {
  const shown = segments.filter((segment) => segment.value > 0);
  const text = shown.map((segment) => `${segment.value} ${segment.label.toLowerCase()}`).join(", ");
  if (shown.length === 0) return <div className="statusbar empty" role="img" aria-label={`${label}: none`} />;
  return (
    <div className="statusbar" role="img" aria-label={`${label}: ${text}`}>
      {shown.map((segment) => (
        <span key={segment.key} style={{ flexGrow: segment.value, background: segment.color, color: segment.dark ? "#1b2430" : "#fff" }}>
          {segment.value}
        </span>
      ))}
    </div>
  );
}

export type BarRow = {
  key: string | number;
  title: ReactNode;
  sub?: ReactNode;
  value: number;
  /** Text shown at the end of the bar, for example "42%". */
  valueText: string;
  tone?: "teal" | "clay" | "gold";
};

/** Horizontal bars, one per row. `max` is the value that fills the whole bar. */
export function BarList({ rows, max }: { rows: BarRow[]; max: number }) {
  const top = Math.max(max, 1);
  return (
    <ul className="barlist">
      {rows.map((row) => (
        <li key={row.key}>
          <div className="barlist-head">
            <span className="barlist-title">{row.title}</span>
            <span className="barlist-value">{row.valueText}</span>
          </div>
          <div className="bar-track" aria-hidden="true">
            <div className={`bar-fill ${row.tone ?? "teal"}`} style={{ width: `${Math.max(2, Math.min(100, (row.value / top) * 100))}%` }} />
          </div>
          {row.sub ? <div className="barlist-sub">{row.sub}</div> : null}
        </li>
      ))}
    </ul>
  );
}

export type Series = {
  name: string;
  color: string;
  points: { x: number; y: number }[];
  /** "step" holds the value until the next point (cumulative counts). */
  shape?: "line" | "step";
  dashed?: boolean;
};

export type LineChartProps = {
  series: Series[];
  xMin: number;
  xMax: number;
  yMax: number;
  yTicks: number[];
  xTicks: { x: number; label: string }[];
  refLines?: { y: number; label: string }[];
  ariaLabel: string;
  yUnit?: string;
};

const W = 320;
const H = 168;
const M = { left: 34, right: 10, top: 10, bottom: 26 };

export function LineChart({ series, xMin, xMax, yMax, yTicks, xTicks, refLines, ariaLabel, yUnit = "" }: LineChartProps) {
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const sx = (x: number) => M.left + (xMax === xMin ? plotW / 2 : ((x - xMin) / (xMax - xMin)) * plotW);
  const sy = (y: number) => M.top + plotH - (Math.min(y, yMax) / yMax) * plotH;

  function path(item: Series): string {
    const pts = item.points;
    if (pts.length === 0) return "";
    if (item.shape === "step") {
      let d = `M${sx(pts[0].x)},${sy(0)} L${sx(pts[0].x)},${sy(pts[0].y)}`;
      for (let i = 1; i < pts.length; i += 1) d += ` L${sx(pts[i].x)},${sy(pts[i - 1].y)} L${sx(pts[i].x)},${sy(pts[i].y)}`;
      d += ` L${sx(xMax)},${sy(pts[pts.length - 1].y)}`;
      return d;
    }
    return pts.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.x)},${sy(p.y)}`).join(" ");
  }

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} preserveAspectRatio="xMidYMid meet">
      {yTicks.map((tick) => (
        <g key={tick}>
          <line x1={M.left} x2={W - M.right} y1={sy(tick)} y2={sy(tick)} className="grid" />
          <text x={M.left - 6} y={sy(tick) + 4} textAnchor="end" className="axis">
            {tick}
            {yUnit}
          </text>
        </g>
      ))}
      {refLines?.map((line) => (
        <g key={line.label}>
          <line x1={M.left} x2={W - M.right} y1={sy(line.y)} y2={sy(line.y)} className="ref" />
        </g>
      ))}
      {xTicks.map((tick) => (
        <text key={`${tick.x}-${tick.label}`} x={sx(tick.x)} y={H - 8} textAnchor={sx(tick.x) > W - M.right - 16 ? "end" : "middle"} className="axis">
          {tick.label}
        </text>
      ))}
      {series.map((item) => (
        <g key={item.name}>
          <path d={path(item)} fill="none" stroke={item.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={item.dashed ? "5 4" : undefined} />
          {item.shape !== "step" && item.points.length <= 40
            ? item.points.map((p) => <circle key={`${p.x}-${p.y}`} cx={sx(p.x)} cy={sy(p.y)} r="4" fill={p.y >= 100 && yUnit === "%" ? "#0e6b66" : "#fff"} stroke={item.color} strokeWidth="2" />)
            : null}
        </g>
      ))}
    </svg>
  );
}

/** Vertical columns. Labels are thinned out so they never run together on a phone. */
export function ColumnChart({ buckets, ariaLabel }: { buckets: { key: string; label: string; count: number }[]; ariaLabel: string }) {
  const max = Math.max(1, ...buckets.map((bucket) => bucket.count));
  const slot = Math.max(4, Math.min(30, (W - M.left - M.right) / Math.max(1, buckets.length)));
  const width = Math.max(W, M.left + M.right + slot * buckets.length);
  const plotH = H - M.top - M.bottom;
  const every = Math.max(1, Math.ceil(buckets.length / 8));
  const ticks = [0, Math.ceil(max / 2), max].filter((value, index, all) => all.indexOf(value) === index);
  return (
    <svg className="chart" viewBox={`0 0 ${width} ${H}`} role="img" aria-label={ariaLabel} preserveAspectRatio="xMidYMid meet">
      {ticks.map((tick) => {
        const y = M.top + plotH - (tick / max) * plotH;
        return (
          <g key={tick}>
            <line x1={M.left} x2={width - M.right} y1={y} y2={y} className="grid" />
            <text x={M.left - 6} y={y + 4} textAnchor="end" className="axis">
              {tick}
            </text>
          </g>
        );
      })}
      {buckets.map((bucket, index) => {
        const h = (bucket.count / max) * plotH;
        const x = M.left + index * slot + slot * 0.15;
        return (
          <g key={bucket.key}>
            <rect x={x} y={M.top + plotH - h} width={slot * 0.7} height={Math.max(h, bucket.count > 0 ? 1 : 0)} rx="2" fill="#0e6b66" />
            {index % every === 0 ? (
              <text x={x + slot * 0.35} y={H - 8} textAnchor="middle" className="axis">
                {bucket.label}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
