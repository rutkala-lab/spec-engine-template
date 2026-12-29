// Box plot.

import { fmtVal, fitLabel } from "../format";
import { extent, niceTicks } from "../scale";
import { COL, type Ctx, type Scene, type Stop, catLabel, drawYAxis, makeYAxis, valueAt } from "../scene";
import { AXIS, TOP, xLabel } from "./frames";

// ---------- box plot

export type BoxStats = { min: number; q1: number; med: number; q3: number; max: number; lo: number; hi: number; out: number[]; n: number };

function quantile(sorted: number[], p: number): number {
  const i = (sorted.length - 1) * p;
  const a = Math.floor(i);
  const b = Math.ceil(i);
  return sorted[a]! + (sorted[b]! - sorted[a]!) * (i - a);
}

/** Quartiles (linear interpolation), whiskers to the furthest point within 1.5 × IQR, the rest as outliers. */
export function boxStats(values: (number | null)[]): BoxStats | null {
  const v = values.filter((x): x is number => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length < 3) return null;
  const q1 = quantile(v, 0.25);
  const q3 = quantile(v, 0.75);
  const iqr = q3 - q1;
  const inside = v.filter((x) => x >= q1 - 1.5 * iqr && x <= q3 + 1.5 * iqr);
  return {
    min: v[0]!,
    max: v[v.length - 1]!,
    q1,
    med: quantile(v, 0.5),
    q3,
    lo: inside[0] ?? v[0]!,
    hi: inside[inside.length - 1] ?? v[v.length - 1]!,
    out: v.filter((x) => !inside.includes(x)),
    n: v.length,
  };
}

export function drawBoxplot(c: Ctx): Scene {
  const groups = c.p.series.slice(0, 24);
  const stats = groups.map((g) => boxStats(g.points.map((p) => p.y)));
  const all = stats.flatMap((s) => (s ? [s.min, s.max] : []));
  const [lo, hi] = extent(all);
  const y0 = TOP;
  const y1 = c.H - AXIS;
  const ticks = niceTicks(lo, hi, c.phone ? 3 : 4);
  const ax = makeYAxis(c, ticks, y0, y1);
  const x0 = Math.ceil(ax.labelW + 10);
  const x1 = c.W - 4;
  drawYAxis(c, ax, x0, x1);
  const step = (x1 - x0) / Math.max(1, groups.length);
  const bw = Math.max(6, Math.min(step * 0.5, 40));
  const every = Math.max(1, Math.ceil(groups.length / Math.max(1, Math.floor((x1 - x0) / (c.phone ? 40 : 50)))));
  const hl = c.p.highlight;
  const pl = c.lang === "pl";
  const stops: Stop[] = [];
  groups.forEach((g, i) => {
    const s = stats[i];
    const cx = x0 + step * (i + 0.5);
    if ((groups.length - 1 - i) % every === 0)
      c.d.text(cx, c.H - 8, fitLabel({ label: xLabel(c, g.label) || g.label, short: xLabel(c, g.label, true) }, 11, step * every - 3), {
        anchor: "middle",
        tone: "ink-2",
      });
    if (!s) return;
    c.d.line(cx, ax.sy(s.hi), cx, ax.sy(s.q3), COL.reference, 1.25);
    c.d.line(cx, ax.sy(s.q1), cx, ax.sy(s.lo), COL.reference, 1.25);
    c.d.line(cx - bw / 4, ax.sy(s.hi), cx + bw / 4, ax.sy(s.hi), COL.reference, 1.25);
    c.d.line(cx - bw / 4, ax.sy(s.lo), cx + bw / 4, ax.sy(s.lo), COL.reference, 1.25);
    c.d.rect(cx - bw / 2, ax.sy(s.q3), bw, Math.max(1, ax.sy(s.q1) - ax.sy(s.q3)), COL.band, { rx: 2, stroke: COL.bandEdge, sw: 1.25 });
    c.d.line(cx - bw / 2, ax.sy(s.med), cx + bw / 2, ax.sy(s.med), COL.ink, 2);
    s.out.forEach((o) => c.d.circle(cx, ax.sy(o), 2.5, COL.context, false));
    const hv = hl ? valueAt(g, hl) : null;
    if (hv !== null) c.d.circle(cx, ax.sy(hv), 4.5, COL.series(1));
    const f = (v: number) => fmtVal(v, c.unit, c.lang);
    stops.push({
      x: cx + bw / 2,
      y: ax.sy(s.med),
      title: xLabel(c, g.label) || g.label,
      at: { series: g.id },
      rows: [
        { label: pl ? "Maksimum" : "Maximum", value: f(s.max) },
        { label: pl ? "Kwartyl górny" : "Upper quartile", value: f(s.q3) },
        { label: pl ? "Mediana" : "Median", value: f(s.med), color: COL.ink },
        { label: pl ? "Kwartyl dolny" : "Lower quartile", value: f(s.q1) },
        { label: pl ? "Minimum" : "Minimum", value: f(s.min) },
        ...(hv !== null && hl ? [{ label: catLabel(c.p, hl), value: f(hv), color: COL.series(1) }] : []),
      ],
      band: [cx - step / 2, y0 - 8, step, y1 - y0 + 8],
    });
  });
  return { height: c.H, els: c.d.els, stops, pick: "x" };
}
