// Drawing primitives shared by every chart type: a small retained list of SVG elements in pixel space, colours by job
// (tokens only), axes and the interaction "stops" (one per readable point, bar, row or cell).

import type { ReactElement } from "react";
import { type Lang, fitLabel, fmtTick, textWidth } from "./format";
import { type Box, type Mark, markPath } from "./marks";
import { periodPositions } from "./scale";
import { TONE, type Tone, textOn } from "./tone";
import type { ChartProps, MarkKey, Series, Unit } from "./types";

export type { Tone };

// ---------- colours by job (CSS custom properties only; the names are in theme.css)

export const COL = {
  series: (i: number) => `var(--series-${i})`,
  context: "var(--series-context)",
  reference: "var(--series-reference)",
  referenceLight: "var(--series-reference-light)",
  grid: "var(--grid)",
  band: "var(--band)",
  bandEdge: "var(--band-edge)",
  positive: "var(--div-positive)",
  negative: "var(--div-negative)",
  seq: (i: number) => `var(--seq-${i})`,
  surface: "var(--surface)",
  sunken: "var(--surface-sunken)",
  muted: "var(--surface-muted)",
  line: "var(--line-subtle)",
  lineStrong: "var(--line-strong)",
  ink: "var(--ink)",
  // IBCS scenario notation in the one palette of every style: actual solid in the
  // main series colour, previous year in the context grey, plan outlined, forecast hatched.
  ac: "var(--series-1)",
  py: "var(--series-context)",
  good: "var(--change-good-fg)",
  bad: "var(--change-bad-fg)",
};

/** Variance colour: favourable / unfavourable when the polarity is known, else the neutral diverging pair. */
export function varianceColor(delta: number, polarity: "up" | "down" | undefined): string {
  if (!polarity) return delta >= 0 ? COL.positive : COL.negative;
  return delta >= 0 === (polarity === "up") ? COL.good : COL.bad;
}

let patternSeq = 0;

/** A page-unique id for SVG defs (hatch patterns) of one scene. */
export function defId(prefix: string): string {
  patternSeq = (patternSeq + 1) % 1e9;
  return `${prefix}-${patternSeq}`;
}

export const PALETTE = [1, 2, 3, 4, 5].map((i) => COL.series(i));

/** Identity colour: hero → series-1, context → series-context, otherwise series-(index+1); a 6th+ series folds into context. */
export function seriesColor(role: string | undefined, index: number): string {
  if (role === "context") return COL.context;
  if (role === "hero") return COL.series(1);
  return PALETTE[index] ?? COL.context;
}

/** 4-class ramp skips seq-3 (cells with values); 5-class uses seq-1…seq-5. */
export function rampColors(classes: number): string[] {
  return classes === 4 ? [1, 2, 4, 5].map(COL.seq) : [1, 2, 3, 4, 5].slice(0, classes).map(COL.seq);
}

/** Smallest text the library draws (design template: chart text never below 11px on screen). */
export const MIN_TEXT = 11;

export class Draw {
  els: ReactElement[] = [];
  /** Labels and annotated points so far: point shapes keep clear of them. */
  taken: Box[] = [];
  private k = 0;

  path(d: string, stroke: string, width: number, o: { fill?: string; dash?: string; cap?: "round" | "butt"; opacity?: number } = {}) {
    this.els.push(
      <path
        key={this.k++}
        d={d}
        fill={o.fill ?? "none"}
        stroke={stroke}
        strokeWidth={width}
        strokeDasharray={o.dash}
        strokeLinejoin="round"
        strokeLinecap={o.cap ?? "round"}
        opacity={o.opacity}
      />,
    );
  }

  line(x1: number, y1: number, x2: number, y2: number, stroke: string, width = 1, dash?: string) {
    this.path(`M${r(x1)} ${r(y1)}L${r(x2)} ${r(y2)}`, stroke, width, { dash, cap: "butt" });
  }

  rect(x: number, y: number, w: number, h: number, fill: string, o: { rx?: number; stroke?: string; sw?: number; dash?: string } = {}) {
    this.els.push(
      <rect
        key={this.k++}
        x={r(x)}
        y={r(y)}
        width={r(Math.max(0, w))}
        height={r(Math.max(0, h))}
        rx={o.rx ?? 0}
        fill={fill}
        stroke={o.stroke}
        strokeWidth={o.sw}
        strokeDasharray={o.dash}
      />,
    );
  }

  /** Bar with a small rounded data end (2px) and a square base. */
  bar(x: number, y: number, w: number, h: number, fill: string, end: "top" | "bottom" | "left" | "right", rad = 2) {
    if (w <= 0 || h <= 0) return;
    const q = Math.min(rad, w / 2, h / 2);
    const X = x + w;
    const Y = y + h;
    let d: string;
    if (end === "top")
      d = `M${r(x)} ${r(Y)}V${r(y + q)}Q${r(x)} ${r(y)} ${r(x + q)} ${r(y)}H${r(X - q)}Q${r(X)} ${r(y)} ${r(X)} ${r(y + q)}V${r(Y)}Z`;
    else if (end === "bottom")
      d = `M${r(x)} ${r(y)}V${r(Y - q)}Q${r(x)} ${r(Y)} ${r(x + q)} ${r(Y)}H${r(X - q)}Q${r(X)} ${r(Y)} ${r(X)} ${r(Y - q)}V${r(y)}Z`;
    else if (end === "right")
      d = `M${r(x)} ${r(y)}H${r(X - q)}Q${r(X)} ${r(y)} ${r(X)} ${r(y + q)}V${r(Y - q)}Q${r(X)} ${r(Y)} ${r(X - q)} ${r(Y)}H${r(x)}Z`;
    else d = `M${r(X)} ${r(y)}H${r(x + q)}Q${r(x)} ${r(y)} ${r(x)} ${r(y + q)}V${r(Y - q)}Q${r(x)} ${r(Y)} ${r(x + q)} ${r(Y)}H${r(X)}Z`;
    this.els.push(<path key={this.k++} d={d} fill={fill} />);
  }

  circle(cx: number, cy: number, rad: number, fill: string, ring = true) {
    this.els.push(
      <circle
        key={this.k++}
        cx={r(cx)}
        cy={r(cy)}
        r={rad}
        fill={fill}
        stroke={ring ? COL.surface : undefined}
        strokeWidth={ring ? 1.5 : undefined}
      />,
    );
  }

  /** A point of a line: a circle, or the shape that tells its line from the others. */
  mark(cx: number, cy: number, rad: number, fill: string, mark?: Mark) {
    // the ring of a circle lies half on it, that of the other shapes outside
    if (!mark || mark === "circle") this.circle(cx, cy, mark ? rad + 0.75 : rad, fill);
    else
      this.els.push(
        <path key={this.k++} d={markPath(mark, cx, cy, rad)} fill={fill} stroke={COL.surface} strokeWidth={1.5} paintOrder="stroke" />,
      );
  }

  /** Any other SVG element (defs, patterns, polygons); the key is assigned here. */
  add(render: (key: number) => ReactElement) {
    this.els.push(render(this.k++));
  }

  text(
    x: number,
    y: number,
    t: string,
    o: {
      size?: number;
      tone?: Tone;
      /** The colour that the text stands on; see textOn. */
      on?: string;
      /** A rim in the colour of the ground, where the text may cross marks. */
      halo?: boolean;
      anchor?: "start" | "middle" | "end";
      weight?: 400 | 500 | 600;
    } = {},
  ) {
    const size = Math.max(MIN_TEXT, o.size ?? 11);
    const w = textWidth(t, size, o.weight ?? 400);
    const x0 = o.anchor === "end" ? x - w : o.anchor === "middle" ? x - w / 2 : x;
    if (t) this.taken.push({ x0, x1: x0 + w, y0: y - size * 0.75, y1: y + size * 0.2 });
    this.els.push(
      <text
        key={this.k++}
        x={r(x)}
        y={r(y)}
        textAnchor={o.anchor ?? "start"}
        fill={o.on ? textOn(o.on, o.tone) : TONE[o.tone ?? "muted"]}
        {...(o.halo ? { stroke: COL.surface, strokeWidth: 3, strokeLinejoin: "round", paintOrder: "stroke" } : {})}
        style={{ fontSize: `${size}px`, fontWeight: o.weight ?? 400 }}
      >
        {t}
      </text>,
    );
  }
}

export function r(v: number): number {
  return Math.round(v * 10) / 10;
}

// ---------- interaction model

export type TipRow = { label: string; value: string; color?: string; mark?: Mark };

export type Dot = { x: number; y: number; color: string; mark?: Mark };

export type Stop = {
  /** Tooltip anchor (px). */
  x: number;
  y: number;
  /** Date or category first. */
  title: string;
  /** What the mark stands for in the data; missing on computed marks (a total, a folded rest). */
  at?: MarkKey;
  rows: TipRow[];
  /** Crosshair line (x1, y1, x2, y2). */
  guide?: [number, number, number, number];
  /** Highlight rectangle under the marks (x, y, w, h). */
  band?: [number, number, number, number];
  /** Ink outline above the marks (cells and tiles). */
  outline?: [number, number, number, number];
  dots?: Dot[];
};

export type Scene = {
  height: number;
  els: ReactElement[];
  stops: Stop[];
  /** Which pointer coordinate picks the nearest stop. */
  pick: "x" | "y" | "xy";
  /** Keyboard: linear (all arrows step), grid (Up/Down jump `cols`), spatial (nearest stop in arrow direction). */
  nav?: { kind: "linear" } | { kind: "grid"; cols: number } | { kind: "spatial" };
  /** Stop shown first on keyboard focus. */
  initial?: "first" | "last";
};

export type Ctx = {
  p: ChartProps;
  W: number;
  /** Requested height (plot charts); row charts size to their rows. */
  H: number;
  phone: boolean;
  lang: Lang;
  unit: Unit;
  d: Draw;
};

// ---------- data helpers

export function isTimeX(xs: string[]): boolean {
  return xs.length > 0 && !periodPositions(xs).every((t, i) => t === i);
}

/** Union of x keys; time keys sorted by period, category keys in `categories` order, else first appearance. */
export function xKeys(p: ChartProps, series: Series[] = p.series): string[] {
  const seen: string[] = [];
  const set = new Set<string>();
  for (const s of series)
    for (const pt of s.points)
      if (!set.has(pt.x)) {
        set.add(pt.x);
        seen.push(pt.x);
      }
  if (p.categories?.length) {
    const order = new Map(p.categories.map((c, i) => [c.key, i]));
    return seen.slice().sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9));
  }
  const ts = periodPositions(seen);
  if (isTimeX(seen))
    return seen
      .map((x, i) => ({ x, t: ts[i]! }))
      .sort((a, b) => a.t - b.t)
      .map((o) => o.x);
  return seen;
}

export function valueAt(s: Series | undefined, x: string): number | null {
  const v = s?.points.find((pt) => pt.x === x)?.y;
  return v === undefined || v === null || Number.isNaN(v) ? null : v;
}

export function catLabel(p: ChartProps, key: string, short = false): string {
  const c = p.categories?.find((k) => k.key === key);
  if (c) return short && c.short ? c.short : c.label;
  return p.formatPeriod?.(key) ?? key;
}

/** Name of a category in the drawing, as much of it as fits `max` pixels (see fitLabel). */
export function catFit(p: ChartProps, key: string, max: number, size = 11, weight = 400): string {
  return fitLabel({ label: catLabel(p, key), short: catLabel(p, key, true) }, size, max, weight);
}

/** Middle of a label centred at `x`, moved inwards where it would stick out of the drawing. */
export function centred(c: Ctx, x: number, label: string, weight = 400): number {
  const half = textWidth(label, 11, weight) / 2;
  return Math.max(half, Math.min(c.W - half, x));
}

/** Baseline of the label of a horizontal line at `y`: above it, or below where the drawing ends. */
export function besideLine(y: number): number {
  return y - 5 < 9 ? y + 13 : y - 5;
}

// ---------- axes

export type YAxis = { ticks: number[]; step: number; sy: (v: number) => number; labelW: number; labels: string[] };

/** Horizontal gridlines with labels at the left; the zero line in series-reference-light. */
export function drawYAxis(c: Ctx, ax: YAxis, x0: number, x1: number, opts: { labels?: boolean } = {}) {
  const grid = c.p.opts?.grid !== false;
  ax.ticks.forEach((t, i) => {
    const y = ax.sy(t);
    const zero = Math.abs(t) < ax.step * 1e-6 && ax.ticks[0]! < 0;
    if (grid || zero || i === 0) c.d.line(x0, y, x1, y, zero ? COL.referenceLight : COL.grid, 1);
    if (opts.labels !== false) c.d.text(x0 - 6, y + 4, ax.labels[i]!, { anchor: "end" });
  });
}

export function makeYAxis(c: Ctx, ticks: { values: number[]; step: number; min: number; max: number }, y0: number, y1: number): YAxis {
  const labels = ticks.values.map((t) => fmtTick(t, c.unit, c.lang, ticks.step));
  const labelW = Math.max(...labels.map((l) => textWidth(l, 11)));
  const sy = (v: number) => y1 - ((v - ticks.min) / (ticks.max - ticks.min || 1)) * (y1 - y0);
  return { ticks: ticks.values, step: ticks.step, sy, labelW, labels };
}

/** Line path through the points, broken at gaps. */
export function linePath(pts: ({ x: number; y: number } | null)[]): string {
  let d = "";
  let pen = false;
  for (const pt of pts) {
    if (!pt) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${r(pt.x)} ${r(pt.y)}`;
    pen = true;
  }
  return d;
}

// ---------- variant helpers (chart library v2 options)

/** Step path through the points (the value holds until the next period: horizontal, then vertical), broken at gaps. */
export function stepPath(pts: ({ x: number; y: number } | null)[]): string {
  let d = "";
  let prev: { x: number; y: number } | null = null;
  for (const pt of pts) {
    if (!pt) {
      prev = null;
      continue;
    }
    d += prev ? `H${r(pt.x)}V${r(pt.y)}` : `M${r(pt.x)} ${r(pt.y)}`;
    prev = pt;
  }
  return d;
}

/** Smooth path through the points (monotone cubic: never overshoots between two periods), broken at gaps. */
export function smoothPath(pts: ({ x: number; y: number } | null)[]): string {
  let d = "";
  let run: { x: number; y: number }[] = [];
  const flush = () => {
    if (!run.length) return;
    const n = run.length;
    d += `M${r(run[0]!.x)} ${r(run[0]!.y)}`;
    if (n === 1) {
      run = [];
      return;
    }
    const dx = run.slice(1).map((p, i) => p.x - run[i]!.x);
    const m = run.slice(1).map((p, i) => (p.y - run[i]!.y) / (dx[i] || 1));
    const t = run.map((_, i) => {
      if (i === 0) return m[0]!;
      if (i === n - 1) return m[n - 2]!;
      const a = m[i - 1]!;
      const b = m[i]!;
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    });
    for (let i = 0; i < n - 1; i++) {
      const p0 = run[i]!;
      const p1 = run[i + 1]!;
      const h = dx[i]! / 3;
      d += `C${r(p0.x + h)} ${r(p0.y + t[i]! * h)} ${r(p1.x - h)} ${r(p1.y - t[i + 1]! * h)} ${r(p1.x)} ${r(p1.y)}`;
    }
    run = [];
  };
  for (const pt of pts) {
    if (!pt) flush();
    else run.push(pt);
  }
  flush();
  return d;
}

/** Line, step or smooth path, by `opts.step` / `opts.smooth`. */
export function seriesPath(c: Ctx, pts: ({ x: number; y: number } | null)[]): string {
  return c.p.opts?.step ? stepPath(pts) : c.p.opts?.smooth ? smoothPath(pts) : linePath(pts);
}

/**
 * Index of the first forecast x (`opts.forecastFrom`); `xs.length` when there is none. A period missing from `xs`
 * is placed by its position in time.
 */
export function forecastStart(xs: string[], from: string | undefined): number {
  if (!from) return xs.length;
  const i = xs.indexOf(from);
  if (i >= 0) return i;
  const all = [...xs, from];
  const ts = periodPositions(all);
  const tf = ts[ts.length - 1]!;
  const j = isTimeX(all) ? ts.findIndex((t, k) => k < xs.length && t >= tf) : xs.findIndex((x) => x >= from);
  return j < 0 ? xs.length : j;
}

/** True when x is a forecast period of this chart. */
export function isForecast(p: ChartProps, xs: string[], x: string): boolean {
  const f = forecastStart(xs, p.opts?.forecastFrom);
  const i = xs.indexOf(x);
  return f < xs.length && i >= f;
}

/** Hatch pattern (forecast columns) in `color` on the surface; returns the fill url. */
export function hatchFill(c: Ctx, color: string): string {
  const id = defId("zc-hatch");
  c.d.add((key) => (
    <defs key={key}>
      <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="5" height="5" fill={COL.surface} />
        <line x1="0" y1="0" x2="0" y2="5" stroke={color} strokeWidth="2.2" />
      </pattern>
    </defs>
  ));
  return `url(#${id})`;
}

/** The interval bounds (`opts.interval`) when both series are present, else null. */
export function intervalOf(p: ChartProps): { lower: Series; upper: Series } | null {
  const iv = p.opts?.interval;
  if (!iv) return null;
  const lower = p.series.find((s) => s.id === iv.lower);
  const upper = p.series.find((s) => s.id === iv.upper);
  return lower && upper ? { lower, upper } : null;
}

/** The series drawn as marks: without the interval bounds. */
export function drawnSeries(p: ChartProps): Series[] {
  const iv = intervalOf(p);
  return iv ? p.series.filter((s) => s !== iv.lower && s !== iv.upper) : p.series;
}

/** Light step of a diverging token towards the neutral midpoint (tokens only). */
export function divLight(side: "positive" | "negative"): string {
  return `color-mix(in srgb, var(--div-${side}) 50%, var(--div-mid))`;
}

/** Two-sided ramp from div-negative through div-mid to div-positive: 4 classes (no midpoint) or 5. */
export function divergingColors(classes: number): string[] {
  return classes === 5
    ? [COL.negative, divLight("negative"), "var(--div-mid)", divLight("positive"), COL.positive]
    : [COL.negative, divLight("negative"), divLight("positive"), COL.positive];
}

/** Percentage unit of 100% stacking (axis "0%…100%"). */
export const PCT_UNIT: Unit = { symbol: "%", isRate: true, decimals: 0 };

/** Legend/tooltip words of the variant options. */
export function words(lang: Lang) {
  const pl = lang === "pl";
  return {
    forecast: pl ? "prognoza" : "forecast",
    forecastLine: pl ? "prognoza (linia przerywana)" : "forecast (dashed)",
    forecastHatch: pl ? "prognoza (kreskowane)" : "forecast (hatched)",
    interval: pl ? "przedział ufności" : "confidence interval",
    actual: pl ? "dane" : "actual",
    type: pl ? "Rodzaj" : "Type",
  };
}
