// Small panels and shares over time.

import { fmtNum, fmtVal, periodLabel, textWidth, fitLabel } from "../format";
import { identityColors } from "../identity";
import { extent, niceTicks, periodPositions } from "../scale";
import { COL, type Ctx, type Scene, type Stop, drawYAxis, makeYAxis, seriesPath, valueAt, xKeys } from "../scene";
import type { Series } from "../types";
import { AXIS_H, TOP, drawTimeTicks, lineDomain, tipTitle } from "./time-frame";

// ---------- small multiples

export function drawSmallMultiples(c: Ctx): Scene {
  const series = c.p.series.slice(0, 12);
  const { d } = c;
  const n = Math.max(1, series.length);
  const o = c.p.opts ?? {};
  // Panels per row: as many as fit 190 px each (2 on phones), preferring a count that leaves no orphan row
  // (6 panels → 3 × 2, not 4 + 2); opts.panelCols overrides.
  const maxCols = c.phone ? 2 : Math.max(2, Math.min(4, Math.floor(c.W / 190)));
  let cols = Math.min(n, maxCols);
  if (!o.panelCols && n > maxCols) {
    const rowsOf = (k: number) => Math.ceil(n / k);
    for (let k = maxCols; k >= 2; k--) if (rowsOf(k) === rowsOf(maxCols) && n % k === 0) cols = k;
  }
  if (o.panelCols) cols = Math.max(1, Math.min(n, o.panelCols));
  const rows = Math.ceil(n / cols);
  const gap = c.phone ? 10 : 14;
  const pw = (c.W - gap * (cols - 1)) / cols;
  const titleH = 18;
  const footH = 20;
  // Panels grow when the card offers height (fill): the plot takes what is left after titles and footers.
  const natural = c.phone ? 76 : 92;
  const offered = c.p.height ? Math.floor((c.p.height - rows * (titleH + footH) - (rows - 1) * 10) / rows) : 0;
  const plotH = Math.max(natural, Math.min(offered, 220));
  const ph = titleH + plotH + footH;
  const height = rows * ph + (rows - 1) * 10;
  const xs = xKeys(c.p, series);
  // One value axis for every panel (default), or each panel scaled to its own data (opts.sharedY = false).
  const domainOf = (ss: Series[]) => {
    const [lo0, hi0] = extent(ss.flatMap((s) => s.points.map((pt) => pt.y)));
    const [lo, hi] = o.zeroBase ? [Math.min(0, lo0), Math.max(0, hi0)] : lineDomain(lo0, hi0);
    return niceTicks(lo, hi, c.phone ? 2 : 3);
  };
  const sharedTicks = domainOf(o.panelContext ? c.p.series : series);
  const ts = periodPositions(xs);
  const t0 = ts[0] ?? 0;
  const t1 = ts[ts.length - 1] ?? 1;
  const tpos = new Map(xs.map((x, i) => [x, ts[i]!]));
  const stops: Stop[] = [];
  series.forEach((s, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const px0 = col * (pw + gap);
    const py0 = row * (ph + 10);
    const top = py0 + titleH;
    d.text(px0, py0 + 12, fitLabel(s, 11, pw, 600), { tone: "ink", weight: 600 });
    d.rect(px0, top, pw, plotH, COL.sunken, { rx: 4 });
    const ax = makeYAxis(c, o.sharedY === false ? domainOf(o.panelContext ? c.p.series : [s]) : sharedTicks, top + 8, top + plotH - 8);
    const gx0 = px0 + ax.labelW + 10;
    const gx1 = px0 + pw - 8;
    drawYAxis(c, ax, gx0, gx1);
    const X = (x: string) => gx0 + (((tpos.get(x) ?? 0) - t0) / (t1 - t0 || 1)) * (gx1 - gx0);
    const ptsOf = (ss: Series) =>
      xs.map((x) => {
        const v = valueAt(ss, x);
        return v === null ? null : { x: X(x), y: ax.sy(v) };
      });
    // The other series in grey behind each panel's line (opts.panelContext).
    if (o.panelContext) for (const other of series) if (other !== s) d.path(seriesPath(c, ptsOf(other)), COL.context, 1);
    d.path(seriesPath(c, ptsOf(s)), COL.series(1), o.weight === "thick" ? 2.5 : o.weight === "thin" ? 1.25 : 1.75);
    const last = [...s.points].reverse().find((pt) => pt.y !== null);
    const firstX = xs[0];
    const lastX = xs[xs.length - 1];
    if (firstX) d.text(gx0, top + plotH + 14, periodLabel(firstX, c.lang, c.phone ? "phone" : "short"), {});
    if (last) {
      d.circle(X(last.x), ax.sy(last.y!), 3, COL.series(1));
      d.text(px0 + pw, top + plotH + 14, fmtVal(last.y, s.unit ?? c.unit, c.lang), { anchor: "end", tone: "ink", weight: 600 });
    } else if (lastX) d.text(px0 + pw, top + plotH + 14, "–", { anchor: "end" });
    xs.forEach((x) => {
      const v = valueAt(s, x);
      const gxp = X(x);
      stops.push({
        x: gxp,
        y: v === null ? top : ax.sy(v),
        title: tipTitle(c, x),
        at: { x, series: s.id },
        rows: [{ label: s.label, value: fmtVal(v, s.unit ?? c.unit, c.lang), color: COL.series(1) }],
        guide: [gxp, top + 2, gxp, top + plotH - 2],
        dots: v === null ? [] : [{ x: gxp, y: ax.sy(v), color: COL.series(1) }],
      });
    });
  });
  return { height, els: d.els, stops, pick: "xy", nav: { kind: "grid", cols: xs.length }, initial: "last" };
}

// ---------- 100% area

export function drawAreaShare(c: Ctx): Scene {
  const series = c.p.series.slice(0, 5);
  const { d } = c;
  const xs = xKeys(c.p, series);
  const y0 = TOP;
  const y1 = c.H - AXIS_H;
  const ticks = { values: c.phone ? [0, 100] : [0, 50, 100], step: 50, min: 0, max: 100 };
  const ax = makeYAxis(c, ticks, y0, y1);
  const pctLabels = ticks.values.map((t) => `${t}%`);
  const x0 = Math.ceil(Math.max(...pctLabels.map((l) => textWidth(l, 11))) + 10);
  const x1 = c.W - 4;
  ticks.values.forEach((t, i) => {
    d.line(x0, ax.sy(t), x1, ax.sy(t), COL.grid, 1);
    d.text(x0 - 6, ax.sy(t) + 4, pctLabels[i]!, { anchor: "end" });
  });
  drawTimeTicks(c, xs, x0, x1, c.H - 8);
  const ts = periodPositions(xs);
  const t0 = ts[0] ?? 0;
  const t1 = ts[ts.length - 1] ?? 1;
  const X = (i: number) => x0 + ((ts[i]! - t0) / (t1 - t0 || 1)) * (x1 - x0);
  const totals = xs.map((x) => series.reduce((a, s) => a + Math.max(0, valueAt(s, x) ?? 0), 0) || 1);
  const share = (s: Series, i: number) => (Math.max(0, valueAt(s, xs[i]!) ?? 0) / totals[i]!) * 100;
  const colors = identityColors(c.p, series);
  let lower = xs.map(() => 0);
  const layers = series.map((s) => {
    const upper = lower.map((l, i) => l + share(s, i));
    const lo = lower;
    lower = upper;
    return { lo, hi: upper };
  });
  layers.forEach((L, k) => {
    let path = "";
    xs.forEach((_, i) => (path += `${i ? "L" : "M"}${X(i).toFixed(1)} ${ax.sy(L.hi[i]!).toFixed(1)}`));
    for (let i = xs.length - 1; i >= 0; i--) path += `L${X(i).toFixed(1)} ${ax.sy(L.lo[i]!).toFixed(1)}`;
    d.path(path + "Z", COL.surface, 1.5, { fill: colors[k] });
  });
  const lastI = xs.length - 1;
  layers.forEach((L, k) => {
    if (lastI < 0) return;
    const top = ax.sy(L.hi[lastI]!);
    const bot = ax.sy(L.lo[lastI]!);
    if (bot - top < 16) return;
    const v = L.hi[lastI]! - L.lo[lastI]!;
    const val = `${fmtNum(v, c.lang, 0)}%`;
    const name = fitLabel(series[k]!, 11, (x1 - x0) * 0.6 - textWidth(` ${val}`, 11, 600), 600);
    d.text(x1 - 6, (top + bot) / 2 + 4, `${name} ${val}`.trim(), { anchor: "end", tone: "ink", on: colors[k], weight: 600 });
  });
  const stops: Stop[] = xs.map((x, i) => ({
    x: X(i),
    y: y0,
    title: tipTitle(c, x),
    at: { x },
    rows: series.map((s, k) => ({ label: s.label, value: `${fmtNum(share(s, i), c.lang, c.unit.decimals || 1)}%`, color: colors[k] })),
    guide: [X(i), y0, X(i), y1] as [number, number, number, number],
  }));
  return { height: c.H, els: d.els, stops, pick: "x", initial: "last" };
}
