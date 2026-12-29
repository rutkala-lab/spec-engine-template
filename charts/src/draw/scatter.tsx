// Scatter and bubbles, trend line, quadrants, labels that avoid each other.

import { fmtTick, fmtVal, textWidth, fitLabel } from "../format";
import { extent, linear, niceTicks } from "../scale";
import { COL, type Ctx, type Scene, type Stop, catLabel, drawYAxis, linePath, makeYAxis, valueAt, xKeys } from "../scene";
import type { ChartProps, Series, Unit } from "../types";

// ---------- scatter

/** One dot: x and y values; `s` = the size value of a bubble chart (series id "size"), null when missing. */
export type ScatterPoint = { key: string; x: number; y: number; s?: number | null };

export function scatterPoints(p: ChartProps): {
  xs: Series | undefined;
  ys: Series | undefined;
  ss: Series | undefined;
  pts: ScatterPoint[];
} {
  const xs = p.series.find((s) => s.id === "x") ?? p.series[0];
  const ys = p.series.find((s) => s.id === "y") ?? p.series[1];
  const ss = p.series.find((s) => s.id === "size");
  const pts: ScatterPoint[] = [];
  for (const pt of xs?.points ?? []) {
    const y = valueAt(ys, pt.x);
    if (pt.y !== null && y !== null) pts.push({ key: pt.x, x: pt.y, y, ...(ss ? { s: valueAt(ss, pt.x) } : {}) });
  }
  return { xs, ys, ss, pts };
}

/** Radius of each dot: 5 px, or for a bubble chart an area proportional to |size| (3 px when the size is missing). */
export function bubbleRadius(pts: ScatterPoint[], ss: Series | undefined, phone: boolean): (p: ScatterPoint) => number {
  if (!ss) return () => 5;
  const max = Math.max(0, ...pts.map((p) => Math.abs(p.s ?? 0)));
  const rMax = phone ? 16 : 24;
  return (p) => (p.s === null || p.s === undefined || !max ? 3 : Math.max(3, rMax * Math.sqrt(Math.abs(p.s) / max)));
}

export function drawScatter(c: Ctx): Scene {
  const { d } = c;
  const { xs, ys, ss, pts } = scatterPoints(c.p);
  const ux: Unit = xs?.unit ?? c.unit;
  const uy: Unit = ys?.unit ?? c.unit;
  const us: Unit = ss?.unit ?? c.unit;
  const rad = bubbleRadius(pts, ss, c.phone);
  const [xlo, xhi] = extent(pts.map((p) => p.x));
  const [ylo, yhi] = extent(pts.map((p) => p.y));
  const tx = niceTicks(xlo, xhi, c.phone ? 3 : 4);
  const ty = niceTicks(ylo, yhi, c.phone ? 3 : 4);
  const y0 = 22;
  const y1 = c.H - 40;
  const ax = makeYAxis({ ...c, unit: uy }, ty, y0, y1);
  const x0 = Math.ceil(ax.labelW + 10);
  const x1 = c.W - 10;
  drawYAxis({ ...c, unit: uy }, ax, x0, x1);
  const sx = linear(tx.min, tx.max, x0, x1);
  tx.values.forEach((t, i) => {
    const l = fmtTick(t, ux, c.lang, tx.step);
    const edge = i === tx.values.length - 1 ? "end" : "middle";
    d.text(i === tx.values.length - 1 ? Math.min(sx(t) + textWidth(l, 11) / 2, c.W) : sx(t), y1 + 16, l, { anchor: edge });
  });
  d.text(0, 11, ys ? fitLabel(ys, 11, c.W * 0.9, 500) : "", { tone: "ink-2", weight: 500 });
  d.text(x1, c.H - 6, xs ? fitLabel(xs, 11, c.W * 0.9, 500) : "", { anchor: "end", tone: "ink-2", weight: 500 });
  const o = c.p.opts ?? {};
  // quadrants: dashed lines at the mean of x and of y, each quadrant named in small ink-3 text
  if (o.quadrants && pts.length) {
    const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
    const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    d.line(sx(mx), y0, sx(mx), y1, COL.reference, 1, "4 3");
    d.line(x0, ax.sy(my), x1, ax.sy(my), COL.reference, 1, "4 3");
    const q = quadrantNames(c.lang);
    d.text(x1 - 4, y0 + 12, q.hh, { anchor: "end", tone: "ink-3" });
    d.text(x0 + 4, y0 + 12, q.lh, { tone: "ink-3" });
    d.text(x0 + 4, y1 - 6, q.ll, { tone: "ink-3" });
    d.text(x1 - 4, y1 - 6, q.hl, { anchor: "end", tone: "ink-3" });
  }
  // least-squares trend: faint by default, emphasised with opts.trend (r² in the legend), none with trend: false
  const fit = linFit(pts);
  const slope = fit?.slope ?? 0;
  const icpt = fit?.icpt ?? 0;
  if (fit && o.trend !== false && !o.connect) {
    const clampY = (x: number) => Math.min(ty.max, Math.max(ty.min, slope * x + icpt));
    if (o.trend) d.line(sx(xlo), ax.sy(clampY(xlo)), sx(xhi), ax.sy(clampY(xhi)), COL.reference, 1.5);
    else d.line(sx(xlo), ax.sy(clampY(xlo)), sx(xhi), ax.sy(clampY(xhi)), COL.referenceLight, 1, "4 4");
  }
  const hl = c.p.highlight;
  // connected scatter: the points in category (time) order
  const order = xKeys(c.p, xs ? [xs] : []);
  const ordered = order.map((k) => pts.find((p) => p.key === k)).filter((p): p is ScatterPoint => !!p);
  if (o.connect && ordered.length > 1) d.path(linePath(ordered.map((p) => ({ x: sx(p.x), y: ax.sy(p.y) }))), COL.series(1), 1.5);
  const resid = pts.map((p) => ({ p, r: Math.abs(p.y - (slope * p.x + icpt)) })).sort((a, b) => b.r - a.r);
  const labelled = new Set<string>(
    o.connect
      ? [...(hl ? [hl] : []), ordered[0]?.key ?? "", ordered[ordered.length - 1]?.key ?? ""].filter(Boolean)
      : o.labels === "all"
        ? pts.map((p) => p.key)
        : o.labels === "highlight"
          ? hl
            ? [hl]
            : []
          : [...(hl ? [hl] : []), ...resid.slice(0, c.phone ? 2 : 3).map((r) => r.p.key)],
  );
  const lastKey = o.connect ? ordered[ordered.length - 1]?.key : undefined;
  if (o.connect && !ss) {
    for (const p of ordered) if (p.key !== hl && p.key !== lastKey) d.circle(sx(p.x), ax.sy(p.y), 3.5, COL.series(1));
    const lp = ordered[ordered.length - 1];
    if (lp && lp.key !== hl) d.circle(sx(lp.x), ax.sy(lp.y), 6, COL.series(1));
  } else if (ss) {
    // Bubbles: the largest first so small ones stay visible; translucent so overlaps show.
    const order = pts.filter((p) => p.key !== hl).sort((a, b) => rad(b) - rad(a));
    for (const p of order)
      d.add((key) => (
        <circle
          key={key}
          cx={sx(p.x)}
          cy={ax.sy(p.y)}
          r={rad(p)}
          fill={COL.series(1)}
          fillOpacity={0.45}
          stroke={COL.series(1)}
          strokeWidth={1}
        />
      ));
  } else for (const p of pts) if (p.key !== hl) d.circle(sx(p.x), ax.sy(p.y), 5, COL.series(1));
  const hp = pts.find((p) => p.key === hl);
  if (hp) d.circle(sx(hp.x), ax.sy(hp.y), ss ? rad(hp) : 6.5, COL.series(1));
  const placed = placeLabels(
    c,
    pts.filter((p) => labelled.has(p.key)),
    (p) => ({ X: sx(p.x), Y: ax.sy(p.y), r: o.connect && !ss ? (p.key === lastKey ? 6 : 3.5) : rad(p) }),
    o.labels === "all" && !o.connect,
    [x0, y0 - 12, c.W, y1 + 4],
  );
  // labels "all": when the dots are too crowded to label most of them, fall back to the highlighted one
  const crowded = o.labels === "all" && !o.connect && placed.length < Math.ceil(labelled.size * 0.7);
  for (const lb of crowded ? placed.filter((l) => l.key === hl) : placed)
    d.text(lb.x, lb.y, lb.text, { anchor: lb.anchor, tone: "ink", weight: lb.key === hl ? 600 : 400, halo: true });
  const sorted = o.connect ? ordered : pts.slice().sort((a, b) => a.x - b.x);
  const stops: Stop[] = sorted.map((p) => ({
    x: sx(p.x),
    y: ax.sy(p.y),
    title: catLabel(c.p, p.key),
    at: { x: p.key },
    rows: [
      { label: xs?.label ?? "x", value: fmtVal(p.x, ux, c.lang) },
      { label: ys?.label ?? "y", value: fmtVal(p.y, uy, c.lang) },
      ...(ss ? [{ label: ss.label, value: p.s === null || p.s === undefined ? "–" : fmtVal(p.s, us, c.lang) }] : []),
    ],
    dots: [{ x: sx(p.x), y: ax.sy(p.y), color: COL.series(1) }],
  }));
  return { height: c.H, els: d.els, stops, pick: "xy" };
}

/** Least-squares line through the dots with its r² (null below 3 dots). */
export function linFit(pts: { x: number; y: number }[]): { slope: number; icpt: number; r2: number } | null {
  if (pts.length < 3) return null;
  const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const sxx = pts.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  const syy = pts.reduce((a, p) => a + (p.y - my) ** 2, 0);
  const sxy = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0);
  const slope = sxx ? sxy / sxx : 0;
  return { slope, icpt: my - slope * mx, r2: sxx && syy ? (sxy * sxy) / (sxx * syy) : 0 };
}

/** Names of the scatter quadrants (relative to the mean of x and of y). */
export function quadrantNames(lang: "pl" | "en") {
  return lang === "pl"
    ? { hh: "wyższe x i y", lh: "niższe x, wyższe y", ll: "niższe x i y", hl: "wyższe x, niższe y" }
    : { hh: "higher x and y", lh: "lower x, higher y", ll: "lower x and y", hl: "higher x, lower y" };
}

/** Quadrant of a dot against the means (table column of scatter `opts.quadrants`). */
export function quadrantOf(p: { x: number; y: number }, mx: number, my: number, lang: "pl" | "en"): string {
  const q = quadrantNames(lang);
  return p.x >= mx ? (p.y >= my ? q.hh : q.hl) : p.y >= my ? q.lh : q.ll;
}

type PlacedLabel = { key: string; text: string; x: number; y: number; anchor: "start" | "end" | "middle" };

/**
 * Dot labels without overlaps: right of the dot, else left; with `tryAll` also above and below. A label that fits
 * nowhere (other labels, the plot box) is dropped; the highlighted one is placed first.
 */
function placeLabels(
  c: Ctx,
  pts: ScatterPoint[],
  at: (p: ScatterPoint) => { X: number; Y: number; r: number },
  tryAll: boolean,
  box: [number, number, number, number],
): PlacedLabel[] {
  const hl = c.p.highlight;
  const out: PlacedLabel[] = [];
  const boxes: [number, number, number, number][] = [];
  const order = pts.slice().sort((a, b) => (b.key === hl ? 1 : 0) - (a.key === hl ? 1 : 0));
  for (const p of order) {
    const text = catLabel(c.p, p.key, c.phone);
    const w = textWidth(text, 11, p.key === hl ? 600 : 400);
    const { X, Y, r } = at(p);
    const gap = r + 4;
    const cands: { bx: number; by: number; x: number; y: number; anchor: PlacedLabel["anchor"] }[] = [
      { bx: X + gap, by: Y - 8, x: X + gap, y: Y + 4, anchor: "start" },
      { bx: X - gap - w, by: Y - 8, x: X - gap, y: Y + 4, anchor: "end" },
      ...(tryAll
        ? [
            { bx: X - w / 2, by: Y - r - 15, x: X, y: Y - r - 4, anchor: "middle" as const },
            { bx: X - w / 2, by: Y + r + 3, x: X, y: Y + r + 14, anchor: "middle" as const },
          ]
        : []),
    ];
    for (const cd of cands) {
      const b: [number, number, number, number] = [cd.bx, cd.by, w, 12];
      const inside = b[0] >= box[0] && b[0] + b[2] <= box[2] && b[1] >= box[1] && b[1] + b[3] <= box[3];
      if (!inside && tryAll) continue;
      if (!tryAll && b[0] + b[2] > c.W && cd.anchor === "start") continue;
      if (boxes.some((q) => q[0] < b[0] + b[2] && b[0] < q[0] + q[2] && q[1] < b[1] + b[3] && b[1] < q[1] + q[3])) continue;
      boxes.push(b);
      out.push({ key: p.key, text, x: cd.x, y: cd.y, anchor: cd.anchor });
      break;
    }
  }
  return out;
}
