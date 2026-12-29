// Stacked and segmented bars, pyramid, histogram.

import { decimalsOf, fmtNum, fmtTick, fmtVal, textWidth, withUnit } from "../format";
import { identityColors } from "../identity";
import { extent, linear, niceTicks, spread } from "../scale";
import { COL, type Ctx, PCT_UNIT, type Scene, type Stop, catFit, catLabel, drawYAxis, linePath, makeYAxis, valueAt, xKeys } from "../scene";
import type { ChartProps, Series, Unit } from "../types";

// ---------- 100% stacked bars

export function drawStacked(c: Ctx): Scene {
  const series = c.p.series.slice(0, 5);
  const { d } = c;
  const keys = xKeys(c.p, series);
  const colors = identityColors(c.p, series);
  const labels = keys.map((k) => catFit(c.p, k, c.W, 11, 600));
  const labelW = Math.max(...labels.map((l) => textWidth(l, 11, 600)));
  const above = labelW > c.W * 0.28;
  const x0 = above ? 0 : Math.ceil(labelW) + 10;
  const W = c.W - x0 - 2;
  const barH = 28;
  const pitch = above ? 74 : 58;
  const top = above ? 18 : 6;
  const stops: Stop[] = [];
  keys.forEach((k, i) => {
    const y = top + i * pitch;
    if (above) d.text(0, y - 6, labels[i]!, { tone: "ink", weight: 600 });
    else d.text(x0 - 8, y + barH / 2 + 4, labels[i]!, { anchor: "end", tone: "ink", weight: 600 });
    const tot = series.reduce((a, s) => a + Math.max(0, valueAt(s, k) ?? 0), 0) || 1;
    let cx = x0;
    let lastLabelEnd = -Infinity;
    const rows = series.map((s, j) => {
      const v = (Math.max(0, valueAt(s, k) ?? 0) / tot) * 100;
      const w = (v / 100) * W;
      if (w > 0) d.rect(cx, y, Math.max(0, w - 2), barH, colors[j]!, { rx: 2 });
      const l = `${fmtNum(v, c.lang, 0)}%`;
      const lw = textWidth(l, 11, 600);
      if (w > 0 && cx + 1 > lastLabelEnd + 4 && cx + 1 + lw <= c.W) {
        d.text(cx + 1, y + barH + 14, l, { tone: "ink", weight: 600 });
        lastLabelEnd = cx + 1 + lw;
      }
      cx += w;
      return { label: s.label, value: `${fmtNum(v, c.lang, c.unit.decimals || 0)}%`, color: colors[j] };
    });
    stops.push({ x: x0 + W / 2, y, title: catLabel(c.p, k), at: { x: k }, rows, band: [0, y - (above ? 18 : 8), c.W, pitch - 4] });
  });
  return { height: top + keys.length * pitch - (pitch - barH - 20), els: d.els, stops, pick: "y" };
}

// ---------- segmented bar (one whole)

export function partColors(p: ChartProps, keys: string[]): string[] {
  return identityColors(
    p,
    keys.map((id) => ({ id, role: id === "other" ? "context" : undefined })),
  );
}

export function drawSegmented(c: Ctx): Scene {
  const s = c.p.series[0];
  const { d } = c;
  const keys = xKeys(c.p, s ? [s] : []);
  const vals = keys.map((k) => Math.max(0, valueAt(s, k) ?? 0));
  const tot = vals.reduce((a, b) => a + b, 0) || 1;
  const H = Math.max(c.H, keys.length * 18 + 16);
  const top = 6;
  const barH = H - 12;
  const bx = c.phone ? 8 : 40;
  const bw = c.phone ? 52 : 70;
  const lx = bx + bw + 14;
  const stops: Stop[] = [];
  let y = top;
  const mids: number[] = [];
  const segs = keys.map((k, i) => {
    const h = (vals[i]! / tot) * barH;
    const seg = { k, i, y, h };
    mids.push(y + h / 2);
    y += h;
    return seg;
  });
  const colors = partColors(c.p, keys);
  const ly = spread(mids, 16, top + 6, top + barH - 6);
  const pctW = Math.max(...vals.map((v) => textWidth(`${fmtNum((v / tot) * 100, c.lang, 0)}%`, 11, 600)));
  segs.forEach((g, n) => {
    const color = colors[g.i]!;
    if (g.h > 0) d.rect(bx, g.y, bw, Math.max(0, g.h - 2), color, { rx: 2 });
    d.line(bx + bw + 2, g.y + g.h / 2, lx - 4, ly[n]!, COL.referenceLight, 1);
    const pct = `${fmtNum((vals[g.i]! / tot) * 100, c.lang, 0)}%`;
    d.text(lx, ly[n]! + 4, catFit(c.p, g.k, c.W - lx - pctW - 12), { tone: "ink" });
    d.text(c.W - 2, ly[n]! + 4, pct, { anchor: "end", tone: "ink", weight: 600 });
    stops.push({
      x: bx + bw,
      y: g.y + g.h / 2,
      title: catLabel(c.p, g.k),
      at: { x: g.k },
      rows: [{ label: s?.label ?? "", value: `${fmtVal(vals[g.i]!, c.unit, c.lang)}${c.unit.symbol === "%" ? "" : ` (${pct})`}`, color }],
      band: [0, ly[n]! - 9, c.W, 18],
    });
  });
  return { height: H, els: d.els, stops, pick: "y" };
}

// ---------- pyramid

/**
 * Pyramid parts: the base pair (left, right), the optional overlay pair (ids starting with `opts.overlay`) and the
 * value per band, as a share of the pair's total population with `opts.percent`.
 */
export function pyramidParts(p: ChartProps) {
  const pre = p.opts?.overlay;
  const isOver = (s: Series) => !!pre && s.id.startsWith(pre);
  const base = p.series.filter((s) => !isOver(s)).slice(0, 2);
  const over = p.series.filter(isOver).slice(0, 2);
  const pct = !!p.opts?.percent;
  const keys = xKeys(p, [...base, ...over]);
  const total = (pair: Series[]) => pair.reduce((a, s) => a + keys.reduce((b, k) => b + Math.max(0, valueAt(s, k) ?? 0), 0), 0) || 1;
  const tb = total(base);
  const to = total(over);
  const val = (s: Series | undefined, k: string): number | null => {
    const v = valueAt(s, k);
    if (v === null || !s || !pct) return v;
    return (v / (over.includes(s) ? to : tb)) * 100;
  };
  const unit: Unit = pct ? { symbol: "%", isRate: true, decimals: 1 } : p.unit;
  return { L: base[0], R: base[1], OL: over[0], OR: over[1], over, keys, val, pct, unit };
}

export function drawPyramid(c: Ctx): Scene {
  const { L, R, OL, OR, over, keys, val, unit } = pyramidParts(c.p);
  const { d } = c;
  const n = Math.max(1, keys.length);
  const labels = keys.map((k) => catLabel(c.p, k, true));
  const midW = Math.max(30, ...labels.map((l) => textWidth(l, 11))) + 12;
  const mid = c.W / 2;
  const top = 4;
  const bottom = c.H - 24;
  const pitch = (bottom - top) / n;
  const barH = Math.max(2, pitch - 1.5);
  const [, hi] = extent(keys.flatMap((k) => [val(L, k), val(R, k), val(OL, k), val(OR, k)]));
  const ticks = niceTicks(0, hi, 2);
  const half = mid - midW / 2 - 4;
  const sw = linear(0, ticks.max, 0, half);
  const every = Math.ceil(13 / pitch);
  const cl =
    identityColors(
      c.p,
      [L, R].filter((s): s is Series => !!s),
    )[0] ?? COL.series(1);
  const cr = (L && R ? identityColors(c.p, [L, R])[1] : undefined) ?? COL.series(2);
  const stops: Stop[] = [];
  keys.forEach((k, i) => {
    const y = bottom - (i + 1) * pitch;
    const vl = val(L, k);
    const vr = val(R, k);
    if (vl !== null) d.bar(mid - midW / 2 - sw(vl), y, sw(vl), barH, cl, "left", 1);
    if (vr !== null) d.bar(mid + midW / 2, y, sw(vr), barH, cr, "right", 1);
    if (i % every === 0 || i === n - 1) d.text(mid, y + barH / 2 + 4, labels[i]!, { anchor: "middle" });
    const ol = val(OL, k);
    const or = val(OR, k);
    stops.push({
      x: mid + midW / 2 + Math.max(vr === null ? 0 : sw(vr), or === null ? 0 : sw(or)),
      y: y + barH / 2,
      title: catLabel(c.p, k),
      at: { x: k },
      rows: [
        { label: L?.label ?? "", value: fmtVal(vl, unit, c.lang), color: cl },
        { label: R?.label ?? "", value: fmtVal(vr, unit, c.lang), color: cr },
        ...(OL ? [{ label: OL.label, value: fmtVal(ol, unit, c.lang), color: COL.ink }] : []),
        ...(OR ? [{ label: OR.label, value: fmtVal(or, unit, c.lang), color: COL.ink }] : []),
      ],
      band: [0, y - 0.75, c.W, pitch],
    });
  });
  // overlay: the second pair as an outline of steps over the bars (one step per age band)
  over.forEach((s, side) => {
    let path = "";
    let pen = false;
    keys.forEach((k, i) => {
      const v = val(s, k);
      if (v === null) {
        pen = false;
        return;
      }
      const x = side === 0 ? mid - midW / 2 - sw(v) : mid + midW / 2 + sw(v);
      const yb = bottom - i * pitch;
      const yt = bottom - (i + 1) * pitch;
      path += pen ? `H${x.toFixed(1)}V${yt.toFixed(1)}` : `M${x.toFixed(1)} ${yb.toFixed(1)}V${yt.toFixed(1)}`;
      pen = true;
    });
    if (path) d.path(path, COL.ink, 1.5, { cap: "butt" });
  });
  const ay = c.H - 8;
  const maxL = withUnit(fmtTick(ticks.max, { ...unit, symbol: "" }, c.lang, ticks.step), unit.symbol === "%" ? "%" : "");
  d.text(mid - midW / 2 - half, ay, maxL, {});
  d.text(mid + midW / 2 + half, ay, maxL, { anchor: "end" });
  d.text(mid - midW / 2 - 2, ay, "0", { anchor: "end" });
  d.text(mid + midW / 2 + 2, ay, "0", {});
  if (!c.phone) {
    d.text(mid - midW / 2 - half / 2, ay, L?.label ?? "", { anchor: "middle", tone: "ink-2", weight: 600 });
    d.text(mid + midW / 2 + half / 2, ay, R?.label ?? "", { anchor: "middle", tone: "ink-2", weight: 600 });
  }
  return { height: c.H, els: d.els, stops, pick: "y" };
}

// ---------- histogram

export function binEdges(key: string): [number, number] | null {
  const m = /^(-?\d+(?:[.,]\d+)?)\s*[-–]\s*(-?\d+(?:[.,]\d+)?)$/.exec(key);
  return m ? [Number(m[1]!.replace(",", ".")), Number(m[2]!.replace(",", "."))] : null;
}

/** Share of units per bin and the cumulative share (opts.cumulative: the ogive), in per cent. */
export function histogramShares(p: ChartProps): { share: number[]; cumulative: number[] } {
  const s = p.series[0];
  const keys = xKeys(p, s ? [s] : []);
  const vals = keys.map((k) => Math.max(0, valueAt(s, k) ?? 0));
  const total = vals.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  const share = vals.map((v) => (v / total) * 100);
  const cumulative = share.map((v) => (acc = Math.min(100, acc + v)));
  return { share, cumulative };
}

export function drawHistogram(c: Ctx): Scene {
  const s = c.p.series[0];
  const { d } = c;
  const keys = xKeys(c.p, s ? [s] : []);
  const cumulative = !!c.p.opts?.cumulative;
  const shares = histogramShares(c.p);
  // Cumulative: bars are the share of units per bin and the line the cumulative share, on one 0–100 % axis.
  const vals = cumulative ? shares.share : keys.map((k) => valueAt(s, k) ?? 0);
  const ticks = cumulative
    ? { values: c.phone ? [0, 50, 100] : [0, 25, 50, 75, 100], step: 25, min: 0, max: 100 }
    : niceTicks(0, Math.max(...vals, 1), 3);
  const y0 = 22;
  const y1 = c.H - 26;
  const ac = cumulative ? { ...c, unit: PCT_UNIT } : c;
  const ax = makeYAxis(ac, ticks, y0, y1);
  const x0 = Math.ceil(ax.labelW + 10);
  const x1 = c.W - 10;
  drawYAxis(ac, ax, x0, x1);
  const n = Math.max(1, keys.length);
  const bw = (x1 - x0) / n;
  const edges = keys.map(binEdges);
  const numeric = edges.every(Boolean);
  const stops: Stop[] = [];
  const pl = c.lang === "pl";
  keys.forEach((k, i) => {
    const v = vals[i]!;
    d.bar(x0 + i * bw + 1, ax.sy(v), bw - 2, ax.sy(0) - ax.sy(v), COL.series(1), "top", 1);
    stops.push({
      x: x0 + (i + 0.5) * bw,
      y: cumulative ? ax.sy(shares.cumulative[i]!) : ax.sy(v),
      title: catLabel(c.p, k),
      at: { x: k },
      rows: [
        { label: s?.label ?? "", value: fmtVal(valueAt(s, k), c.unit, c.lang), color: COL.series(1) },
        ...(cumulative
          ? [
              { label: pl ? "Udział" : "Share", value: `${fmtNum(shares.share[i]!, c.lang, 1)}%` },
              { label: pl ? "Narastająco" : "Cumulative", value: `${fmtNum(shares.cumulative[i]!, c.lang, 1)}%`, color: COL.ink },
            ]
          : []),
      ],
      band: [x0 + i * bw, y0 - 14, bw, y1 - y0 + 14],
    });
  });
  if (cumulative) {
    // the ogive through the upper edge of every bin, the median bin (first past 50 %) labelled
    const pts = keys.map((_, i) => ({ x: x0 + (i + 1) * bw, y: ax.sy(shares.cumulative[i]!) }));
    d.path(linePath([{ x: x0, y: ax.sy(0) }, ...pts]), COL.ink, 2);
    pts.forEach((pt) => d.circle(pt.x, pt.y, 3, COL.ink));
    const half = shares.cumulative.findIndex((v) => v >= 50);
    if (half >= 0) {
      const pt = pts[half]!;
      d.text(Math.min(pt.x, x1 - 20), pt.y - 8, `${fmtNum(shares.cumulative[half]!, c.lang, 0)}%`, {
        anchor: "middle",
        tone: "ink",
        weight: 600,
      });
    }
  }
  if (numeric) {
    const all = [edges[0]![0], ...edges.map((e) => e![1])];
    const lw = Math.max(...all.map((e) => textWidth(fmtNum(e, c.lang, decimalsOf(e)), 11)));
    const every = Math.ceil((lw + 8) / bw);
    all.forEach((e, i) => {
      const last = i === all.length - 1;
      if (last || (i % every === 0 && all.length - 1 - i >= every))
        d.text(x0 + i * bw, c.H - 8, fmtNum(e, c.lang, decimalsOf(e)), { anchor: i === all.length - 1 ? "end" : "middle" });
    });
    const ref = c.p.reference;
    if (ref) {
      const lo = all[0]!;
      const hi = all[all.length - 1]!;
      const x = x0 + ((ref.value - lo) / (hi - lo || 1)) * (x1 - x0);
      d.line(x, y0 - 10, x, y1, COL.ink, 1.5, "4 3");
      const right = x + 6 + textWidth(ref.label, 11, 600) < c.W;
      d.text(right ? x + 6 : x - 6, y0 - 6, ref.label, { anchor: right ? "start" : "end", tone: "ink", weight: 600 });
    }
  } else {
    const every = Math.ceil((Math.max(...keys.map((k) => textWidth(catLabel(c.p, k, true), 11))) + 6) / bw);
    keys.forEach((k, i) => {
      if (i % every === 0) d.text(x0 + (i + 0.5) * bw, c.H - 8, catLabel(c.p, k, true), { anchor: "middle" });
    });
  }
  return { height: c.H, els: d.els, stops, pick: "x" };
}
