// Axes, points, bands and forecast marks shared by lines, columns and panels.

import { fmtNum, fmtVal, periodLabel, textWidth } from "../format";
import { type Identity, lineMarks } from "../identity";
import { markGap, placeMarks } from "../marks";
import { type Ticks, extent, niceTicks, periodPositions, timeTicks } from "../scale";
import {
  COL,
  type Ctx,
  type Dot,
  type Stop,
  type TipRow,
  catLabel,
  drawYAxis,
  forecastStart,
  intervalOf,
  linePath,
  makeYAxis,
  seriesPath,
  valueAt,
  words,
  xKeys,
} from "../scene";
import type { Series } from "../types";

export const TOP = 12;

export const AXIS_H = 26;

/** Lines may start above zero, but include it when it is near the data (never a hidden break). */
export function lineDomain(lo: number, hi: number): [number, number] {
  if (lo > 0 && lo < hi - lo) return [0, hi];
  if (hi < 0 && -hi < hi - lo) return [lo, 0];
  return [lo, hi];
}

export function tipTitle(c: Ctx, x: string): string {
  const pp = periodLabel(x, c.lang, "long");
  if (pp !== x) return pp;
  return catLabel(c.p, x);
}

/** Lines: when a nice tick lies far beyond the data (e.g. −5 for a minimum of −0,2), end the axis near the data. */
function trimTicks(t: Ticks, lo: number, hi: number): Ticks {
  const min = lo - t.min > t.step * 0.5 ? lo - t.step * 0.15 : t.min;
  const max = t.max - hi > t.step * 0.5 ? hi + t.step * 0.15 : t.max;
  return { min, max, step: t.step, values: t.values.filter((v) => v >= min - 1e-9 && v <= max + 1e-9) };
}

export type TimeFrame = {
  xs: string[];
  px: (x: string) => number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  sy: (v: number) => number;
};

export function timeFrame(c: Ctx, series: Series[], o: { rightPad: number; extra?: number[]; zero?: boolean; height: number }): TimeFrame {
  const xs = xKeys(c.p, series);
  const vals = series.flatMap((s) => s.points.map((pt) => pt.y)).concat(o.extra ?? []);
  let [lo, hi] = extent(vals);
  [lo, hi] = o.zero || c.p.opts?.zeroBase ? [Math.min(0, lo), Math.max(0, hi)] : lineDomain(lo, hi);
  const y0 = TOP;
  const y1 = o.height - AXIS_H;
  const ticks = trimTicks(niceTicks(lo, hi, c.phone ? 3 : 4), lo, hi);
  const ax = makeYAxis(c, ticks, y0, y1);
  const x0 = Math.ceil(ax.labelW + 10);
  const x1 = c.W - o.rightPad;
  const ts = periodPositions(xs);
  const t0 = ts[0] ?? 0;
  const t1 = ts[ts.length - 1] ?? 1;
  const tpos = new Map(xs.map((x, i) => [x, ts[i]!]));
  const px = (x: string) => x0 + (((tpos.get(x) ?? 0) - t0) / (t1 - t0 || 1)) * (x1 - x0);
  drawYAxis(c, ax, x0, x1);
  drawTimeTicks(c, xs, x0, x1, o.height - 8);
  return { xs, px, x0, x1, y0, y1, sy: ax.sy };
}

export function drawTimeTicks(c: Ctx, xs: string[], x0: number, x1: number, y: number) {
  const ts = periodPositions(xs);
  const t0 = ts[0] ?? 0;
  const t1 = ts[ts.length - 1] ?? 1;
  const ticksX = timeTicks(xs, c.phone ? 3 : 6, c.lang, c.phone, c.p.formatPeriod);
  ticksX.forEach((tk, i) => {
    const x = x0 + ((tk.t - t0) / (t1 - t0 || 1)) * (x1 - x0);
    const half = textWidth(tk.label, 11) / 2;
    const last = i === ticksX.length - 1 && x > x1 - half;
    const first = i === 0 && x < x0 + half - 8;
    c.d.text(last ? x1 : first ? x - 4 : x, y, tk.label, { anchor: last ? "end" : first ? "start" : "middle" });
  });
}

export function timeStops(c: Ctx, f: TimeFrame, series: Series[], ids: Identity[]): Stop[] {
  const marks = lineMarks(ids);
  const iv = intervalOf(c.p);
  const fi = forecastStart(f.xs, c.p.opts?.forecastFrom);
  const w = words(c.lang);
  return f.xs.map((x, k) => {
    const X = f.px(x);
    const dots: Dot[] = [];
    const rows: TipRow[] = series.map((s, i) => {
      const v = valueAt(s, x);
      if (v !== null) dots.push({ x: X, y: f.sy(v), color: ids[i]!.color, mark: marks[i] });
      return { label: s.label, value: fmtVal(v, s.unit ?? c.unit, c.lang), color: ids[i]!.color, mark: marks[i] };
    });
    if (iv) {
      const lo = valueAt(iv.lower, x);
      const hi = valueAt(iv.upper, x);
      rows.push({
        label: c.p.opts?.intervalLabel ?? w.interval,
        value: lo === null || hi === null ? "–" : `${fmtNum(lo, c.lang, c.unit.decimals)}–${fmtVal(hi, c.unit, c.lang)}`,
        color: COL.band,
      });
    }
    return {
      x: X,
      y: dots.length ? Math.min(...dots.map((d) => d.y)) : f.y0,
      title: k >= fi ? `${tipTitle(c, x)} · ${w.forecast}` : tipTitle(c, x),
      at: { x },
      rows,
      guide: [X, f.y0, X, f.y1] as [number, number, number, number],
      dots,
    };
  });
}

/** The annotated point; `taken` is the baseline of the value written at the end of the line, if there is one. */
export function annotate(c: Ctx, f: TimeFrame, s: Series | undefined, color: string, taken?: number) {
  const a = c.p.annotate;
  if (!a || !s) return;
  const v = valueAt(s, a.x);
  if (v === null) return;
  const X = f.px(a.x);
  const Y = f.sy(v);
  c.d.circle(X, Y, 4.5, color);
  c.d.taken.push({ x0: X - 5, x1: X + 5, y0: Y - 5, y1: Y + 5 });
  const w = textWidth(a.label, 11, 600);
  const right = X + 10 + w < f.x1;
  let ty = Math.max(f.y0 + 10, Y - 2);
  // near the end of the line the value stands there already
  if (taken !== undefined && X > f.x1 - 60 && Math.abs(ty - taken) < 14) ty = taken < Y ? Y + 18 : taken - 15;
  c.d.text(right ? X + 9 : X - 9, ty, a.label, { anchor: right ? "start" : "end", tone: "ink", weight: 600 });
}

/** One series as a line (or steps): solid up to the forecast start, dashed from there on (`opts.forecastFrom`). */
export function drawSeriesLine(c: Ctx, f: TimeFrame, s: Series, color: string, width: number, dash?: string) {
  const pts = f.xs.map((x) => {
    const v = valueAt(s, x);
    return v === null ? null : { x: f.px(x), y: f.sy(v) };
  });
  const fi = forecastStart(f.xs, c.p.opts?.forecastFrom);
  if (fi >= f.xs.length) {
    c.d.path(seriesPath(c, pts), color, width, dash ? { dash } : undefined);
    return;
  }
  const solid = seriesPath(
    c,
    pts.map((p, i) => (i < fi ? p : null)),
  );
  if (solid) c.d.path(solid, color, width);
  c.d.path(
    seriesPath(
      c,
      pts.map((p, i) => (i >= fi - 1 ? p : null)),
    ),
    color,
    width,
    { dash: "5 4" },
  );
}

/** Room between the end of a line and its name: more where the line ends in a point shape. */
export const nameGap = (ids: Identity[], plain: number): number => (lineMarks(ids).some(Boolean) ? 11 : plain);

/**
 * The point shapes that tell coloured lines apart (one coloured line needs none). Called after the labels are drawn,
 * which the shapes keep clear of; with `every` all points have one.
 */
export function drawMarks(c: Ctx, f: Pick<TimeFrame, "xs" | "px" | "sy" | "x0" | "x1">, series: Series[], ids: Identity[], every = false) {
  const marks = lineMarks(ids);
  const lines = series.flatMap((s, i) => {
    if (!marks[i]) return [];
    const pts = f.xs.map((x) => {
      const v = valueAt(s, x);
      return v === null ? null : { x: f.px(x), y: f.sy(v) };
    });
    return [{ i, pts }];
  });
  const on = every
    ? lines.map((l) => l.pts.flatMap((p, k) => (p ? [k] : [])))
    : placeMarks(
        lines.map((l) => l.pts),
        markGap(f.x1 - f.x0),
        c.d.taken,
      );
  lines.forEach((l, n) => {
    for (const k of on[n]!) c.d.mark(l.pts[k]!.x, l.pts[k]!.y, 3.75, ids[l.i]!.color, marks[l.i]);
  });
}

/** Thin divider where the forecast starts, labelled "prognoza" at the top. */
export function forecastMarker(c: Ctx, f: TimeFrame) {
  const fi = forecastStart(f.xs, c.p.opts?.forecastFrom);
  if (fi >= f.xs.length || fi === 0) return;
  const X = (f.px(f.xs[fi - 1]!) + f.px(f.xs[fi]!)) / 2;
  c.d.line(X, f.y0, X, f.y1, COL.referenceLight, 1, "2 3");
  const label = words(c.lang).forecast;
  const right = X + 4 + textWidth(label, 11) <= f.x1;
  c.d.text(right ? X + 4 : X - 4, f.y0 + 10, label, { anchor: right ? "start" : "end", tone: "ink-3" });
}

/** Points of a filled band edge: with steps, each value holds until the next x (corner points added). */
function bandEdge(c: Ctx, pts: { x: number; y: number }[]): { x: number; y: number }[] {
  if (!c.p.opts?.step) return pts;
  const out: { x: number; y: number }[] = [];
  pts.forEach((p, i) => {
    if (i) out.push({ x: p.x, y: pts[i - 1]!.y });
    out.push(p);
  });
  return out;
}

/** Shaded band between two series (interval bounds or a min–max range), in contiguous runs. */
export function drawBandBetween(c: Ctx, f: TimeFrame, lower: Series, upper: Series, fill = COL.band) {
  let run: { x: number; lo: number; hi: number }[] = [];
  const flush = () => {
    if (run.length > 1) {
      const top = bandEdge(
        c,
        run.map((r) => ({ x: r.x, y: f.sy(r.hi) })),
      );
      const bot = bandEdge(
        c,
        run.map((r) => ({ x: r.x, y: f.sy(r.lo) })),
      ).reverse();
      c.d.path(`${linePath(top)}L${linePath(bot).slice(1)}Z`, "none", 0, { fill });
    }
    run = [];
  };
  for (const x of f.xs) {
    const lo = valueAt(lower, x);
    const hi = valueAt(upper, x);
    if (lo === null || hi === null) flush();
    else run.push({ x: f.px(x), lo, hi });
  }
  flush();
}
