// Ranked and grouped bars.

import { fmtNum, fmtTick, fmtVal, textWidth } from "../format";
import { identityColors } from "../identity";
import { extent, linear, niceTicks } from "../scale";
import {
  COL,
  type Ctx,
  type Scene,
  type Stop,
  catFit,
  catLabel,
  drawYAxis,
  makeYAxis,
  seriesColor,
  valueAt,
  xKeys,
  besideLine,
} from "../scene";
import type { Series, Unit } from "../types";

export const r1 = (v: number) => Math.round(v * 10) / 10;

/** Name column of a row chart: at most `share` of the width; `strong` names the rows written in bold. */
export function nameColumn(
  c: Ctx,
  keys: string[],
  share: number,
  strong: (key: string) => boolean = () => false,
): { names: string[]; w: number } {
  const max = c.W * share;
  const weight = (k: string) => (strong(k) ? 600 : 400);
  const names = keys.map((k) => catFit(c.p, k, max, 11, weight(k)));
  return { names, w: Math.ceil(Math.min(max, Math.max(0, ...names.map((l, i) => textWidth(l, 11, weight(keys[i]!)))))) };
}

/**
 * Frame of a horizontal bar chart (`opts.horizontal`): category names on the left (long labels, shortened only when
 * they exceed the share), a value axis with gridlines and tick labels under the rows.
 */
export function horizontalFrame(c: Ctx, keys: string[], lo: number, hi: number, rowH: number, o: { unit?: Unit; rightPad?: number } = {}) {
  const unit = o.unit ?? c.unit;
  const { names, w } = nameColumn(c, keys, c.phone ? 0.4 : 0.34);
  const ticks = niceTicks(Math.min(0, lo), Math.max(0, hi), c.phone ? 3 : 4);
  const labels = ticks.values.map((t) => fmtTick(t, unit, c.lang, ticks.step));
  const x0 = w + 10;
  const x1 = c.W - Math.max(o.rightPad ?? 0, textWidth(labels[labels.length - 1] ?? "", 11) / 2 + 2);
  const top = 6;
  const yb = top + keys.length * rowH;
  const sx = linear(ticks.min, ticks.max, x0, x1);
  ticks.values.forEach((t, i) => {
    const zero = Math.abs(t) < ticks.step * 1e-6 && ticks.min < 0;
    c.d.line(sx(t), top - 2, sx(t), yb, zero ? COL.referenceLight : COL.grid, 1);
    c.d.text(sx(t), yb + 14, labels[i]!, { anchor: "middle" });
  });
  keys.forEach((_, i) => c.d.text(x0 - 8, top + i * rowH + rowH / 2 + 4, names[i]!, { anchor: "end", tone: "ink" }));
  return { x0, x1, sx, top, yb, rowH, height: yb + 22, rowY: (i: number) => top + i * rowH };
}

/** Categories by value, largest first (default), smallest first ("asc"), or in their own order ("data"). */
export function sortedByValue(c: Ctx, s: Series | undefined): string[] {
  const keys = xKeys(c.p, s ? [s] : []);
  const sort = c.p.opts?.sort ?? "desc";
  if (sort === "data") return keys;
  const sign = sort === "asc" ? -1 : 1;
  return keys.slice().sort((a, b) => sign * ((valueAt(s, b) ?? -Infinity) - (valueAt(s, a) ?? -Infinity)));
}

// ---------- ranked bars

export function drawRankedBars(c: Ctx): Scene {
  const s = c.p.series[0];
  const { d } = c;
  const keys = sortedByValue(c, s);
  const ref = c.p.reference;
  const rowH = c.phone ? 28 : 25;
  const barH = c.phone ? 18 : 17;
  const top = 6;
  const vals = keys.map((k) => valueAt(s, k));
  const hl = c.p.highlight;
  const bm = c.p.opts?.benchmark && keys.includes(c.p.opts.benchmark) ? c.p.opts.benchmark : undefined;
  const { names, w: nameW } = nameColumn(c, keys, c.phone ? 0.36 : 0.3, (k) => k === bm);
  const noLabels = c.p.opts?.barLabels === "none";
  const valLabels = vals.map((v) => (noLabels ? "" : fmtNum(v, c.lang, c.unit.decimals)));
  const valW = Math.max(0, ...valLabels.map((l) => textWidth(l, 11, 600)));
  const x0 = nameW + 8;
  const x1 = c.W - valW - 10;
  const [lo, hi] = extent(vals.concat(ref ? [ref.value] : []));
  const sx = linear(Math.min(0, lo), Math.max(0, hi), x0, x1);
  const height = top + keys.length * rowH + (ref ? 26 : 4);
  const stops: Stop[] = [];
  keys.forEach((k, i) => {
    const y = top + i * rowH;
    const v = vals[i];
    // benchmark (e.g. EU-27): series-context, its name and value in bold; the highlight stays series-1
    const color = k === bm && k !== hl ? COL.context : (hl ? k === hl : true) ? COL.series(1) : COL.context;
    const strong = k === hl || k === bm;
    d.text(x0 - 6, y + barH / 2 + 4, names[i]!, { anchor: "end", tone: "ink", weight: k === bm ? 600 : 400 });
    if (v !== null && v !== undefined) {
      const a = sx(Math.min(0, v));
      const b = sx(Math.max(0, v));
      d.bar(a, y, b - a, barH, color, v < 0 ? "left" : "right");
    }
    d.text(c.W - 2, y + barH / 2 + 4, valLabels[i]!, { anchor: "end", tone: "ink", weight: strong ? 600 : 400 });
    stops.push({
      x: v === null || v === undefined ? x0 : sx(v),
      y: y + barH / 2,
      title: catLabel(c.p, k),
      at: { x: k },
      rows: [{ label: s?.label ?? "", value: fmtVal(v, c.unit, c.lang), color }],
      band: [0, y - (rowH - barH) / 2, c.W, rowH],
    });
  });
  if (bm) benchmarkLine(c, sx, valueAt(s, bm), top - 4, top + keys.length * rowH - 2);
  if (lo < 0) d.line(sx(0), top - 2, sx(0), top + keys.length * rowH, COL.reference, 1);
  if (ref) {
    const x = sx(ref.value);
    const yb = top + keys.length * rowH;
    d.line(x, top - 4, x, yb - 2, COL.reference, 1, "3 3");
    const tw = textWidth(ref.label, 11);
    d.text(Math.min(Math.max(x, x0 + tw / 2), c.W - tw / 2), yb + 16, ref.label, { anchor: "middle", tone: "ink-2" });
  }
  return { height, els: d.els, stops, pick: "y" };
}

/** Benchmark category (`opts.benchmark`): a dotted line at its value across the rows, in series-context. */
export function benchmarkLine(c: Ctx, sx: (v: number) => number, v: number | null, y0: number, y1: number) {
  if (v === null) return;
  c.d.line(sx(v), y0, sx(v), y1, COL.context, 1, "2 3");
}

// ---------- grouped bars

/** Without roles the last series leads (series-1) and the first is grey. Colours of the page win, as everywhere. */
export function groupColors(p: Ctx["p"], series: Series[]): string[] {
  const k = series.length;
  if (p.colours && series.some((s) => p.colours![s.id])) return identityColors(p, series);
  return series.map((s, i) => {
    if (s.role) return seriesColor(s.role, i);
    if (i === k - 1) return COL.series(1);
    if (i === 0) return COL.context;
    return COL.series(2);
  });
}

export function drawGroupedBars(c: Ctx): Scene {
  if (c.p.opts?.horizontal) return drawGroupedBarsH(c);
  const series = c.p.series.slice(0, 3);
  const { d } = c;
  const keys = xKeys(c.p, series);
  const colors = groupColors(c.p, series);
  const [lo, hi] = extent(series.flatMap((s) => keys.map((k) => valueAt(s, k))).concat(c.p.reference ? [c.p.reference.value] : []));
  const ticks = niceTicks(Math.min(0, lo), Math.max(0, hi), c.phone ? 3 : 4);
  const y0 = 16;
  const y1 = c.H - 26;
  const ax = makeYAxis(c, ticks, y0, y1);
  const x0 = Math.ceil(ax.labelW + 10);
  const x1 = c.W - 4;
  drawYAxis(c, ax, x0, x1);
  const n = Math.max(1, keys.length);
  const gs = (x1 - x0) / n;
  const k = Math.max(1, series.length);
  const o = c.p.opts ?? {};
  const gw = Math.min(gs * (o.barWidth === "narrow" ? 0.5 : 0.76), k * (o.barWidth === "narrow" ? 32 : 56));
  const bw = Math.max(2, (gw - (k - 1) * 2) / k);
  const zeroY = ax.sy(0);
  if (c.p.reference) {
    const y = ax.sy(c.p.reference.value);
    d.line(x0, y, x1, y, COL.reference, 1, "4 3");
    d.text(x1, besideLine(y), c.p.reference.label, { anchor: "end", tone: "ink-2" });
  }
  // Value labels: the last series of each group by default, every bar with opts.barLabels "all", none with "none".
  const labelOn = (j: number, i: number) =>
    o.barLabels === "none" ? false : o.barLabels === "all" ? true : o.barLabels === "last" ? i === n - 1 : j === k - 1;
  const stops: Stop[] = [];
  keys.forEach((key, i) => {
    const gx = x0 + gs * i + (gs - gw) / 2;
    let topY = zeroY;
    series.forEach((s, j) => {
      const v = valueAt(s, key);
      if (v === null) return;
      const y = ax.sy(v);
      const x = gx + j * (bw + 2);
      d.bar(x, Math.min(y, zeroY), bw, Math.abs(zeroY - y), colors[j]!, v < 0 ? "bottom" : "top");
      topY = Math.min(topY, y);
      if (labelOn(j, i)) {
        const l = fmtNum(v, c.lang, c.unit.decimals);
        const strong = j === k - 1 && o.barLabels !== "all";
        if (textWidth(l, 11, strong ? 600 : 400) <= bw + 6)
          d.text(x + bw / 2, v < 0 ? y + 14 : y - 5, l, { anchor: "middle", tone: "ink", weight: strong ? 600 : 400 });
      }
    });
    const label = catFit(c.p, key, gs - 4);
    d.text(x0 + gs * (i + 0.5), c.H - 8, label, { anchor: "middle", tone: "ink-2" });
    stops.push({
      x: x0 + gs * (i + 0.5),
      y: topY,
      title: catLabel(c.p, key),
      at: { x: key },
      rows: series.map((s, j) => ({ label: s.label, value: fmtVal(valueAt(s, key), c.unit, c.lang), color: colors[j] })),
      band: [x0 + gs * i, y0 - 8, gs, y1 - y0 + 8],
    });
  });
  if (ticks.min < 0) d.line(x0, zeroY, x1, zeroY, COL.referenceLight, 1);
  return { height: c.H, els: d.els, stops, pick: "x" };
}

/** grouped-bars `opts.horizontal`: categories on the vertical axis, one bar per series in each row. */
function drawGroupedBarsH(c: Ctx): Scene {
  const series = c.p.series.slice(0, 3);
  const { d } = c;
  const keys = xKeys(c.p, series);
  const colors = groupColors(c.p, series);
  const k = Math.max(1, series.length);
  const barH = c.phone ? 12 : 11;
  const rowH = k * barH + (k - 1) * 2 + (c.phone ? 12 : 10);
  const last = series[k - 1];
  const valLabels = keys.map((key) => fmtNum(valueAt(last, key), c.lang, c.unit.decimals));
  const valW = Math.max(0, ...valLabels.map((l) => textWidth(l, 11, 600))) + 6;
  const [lo, hi] = extent(series.flatMap((s) => keys.map((key) => valueAt(s, key))).concat(c.p.reference ? [c.p.reference.value] : []));
  const f = horizontalFrame(c, keys, lo, hi, rowH, { rightPad: valW });
  const stops: Stop[] = [];
  keys.forEach((key, i) => {
    const y = f.rowY(i) + (rowH - (k * barH + (k - 1) * 2)) / 2;
    let end = f.sx(0);
    series.forEach((s, j) => {
      const v = valueAt(s, key);
      if (v === null) return;
      const a = f.sx(Math.min(0, v));
      const b = f.sx(Math.max(0, v));
      const by = y + j * (barH + 2);
      d.bar(a, by, b - a, barH, colors[j]!, v < 0 ? "left" : "right");
      end = Math.max(end, b);
      if (j === k - 1) d.text(b + 4, by + barH / 2 + 4, valLabels[i]!, { tone: "ink", weight: 600 });
    });
    stops.push({
      x: end,
      y: f.rowY(i) + rowH / 2,
      title: catLabel(c.p, key),
      at: { x: key },
      rows: series.map((s, j) => ({ label: s.label, value: fmtVal(valueAt(s, key), c.unit, c.lang), color: colors[j] })),
      band: [0, f.rowY(i), c.W, rowH],
    });
  });
  if (c.p.reference) {
    const x = f.sx(c.p.reference.value);
    d.line(x, f.top - 4, x, f.yb, COL.reference, 1, "4 3");
  }
  return { height: f.height, els: d.els, stops, pick: "y" };
}
