// Columns per period.

import { fmtNum, fmtVal, parsePeriod, periodLabel, textWidth } from "../format";
import { extent, niceTicks } from "../scale";
import {
  COL,
  type Ctx,
  type Scene,
  type Stop,
  drawYAxis,
  forecastStart,
  hatchFill,
  makeYAxis,
  valueAt,
  words,
  xKeys,
  besideLine,
  centred,
} from "../scene";
import { AXIS_H, TOP, tipTitle } from "./time-frame";

// ---------- columns

export function drawColumns(c: Ctx): Scene {
  const s = c.p.series[0];
  const { d } = c;
  const xs = xKeys(c.p, s ? [s] : []);
  const vals = xs.map((x) => valueAt(s, x));
  const [lo, hi] = extent(vals.concat(c.p.reference ? [c.p.reference.value] : []));
  const ticks = niceTicks(Math.min(0, lo), Math.max(0, hi), c.phone ? 3 : 4);
  const y0 = TOP + 6 + (c.p.annotate ? 14 : 0);
  const y1 = c.H - AXIS_H;
  const ax = makeYAxis(c, ticks, y0, y1);
  const x0 = Math.ceil(ax.labelW + 10);
  const x1 = c.W - 4;
  drawYAxis(c, ax, x0, x1);
  const n = Math.max(1, xs.length);
  const step = (x1 - x0) / n;
  const o = c.p.opts ?? {};
  const bw = Math.max(2, Math.min(step * (o.barWidth === "narrow" ? 0.45 : 0.72), step - 2, o.barWidth === "narrow" ? 32 : 56));
  const zeroY = ax.sy(0);
  const cx = (i: number) => x0 + step * (i + 0.5);
  if (ticks.min < 0) d.line(x0, zeroY, x1, zeroY, COL.referenceLight, 1);
  if (c.p.reference) {
    const y = ax.sy(c.p.reference.value);
    d.line(x0, y, x1, y, COL.reference, 1, "4 3");
  }
  // The emphasised bar: `highlight` names an x key, or "last" for the latest period.
  const hl = c.p.highlight === "last" ? xs[xs.length - 1] : c.p.highlight;
  const labelled = new Set(
    o.barLabels === "none" ? [] : o.barLabels === "all" ? xs : ([xs[xs.length - 1], c.p.annotate?.x, hl].filter(Boolean) as string[]),
  );
  const labelFits =
    o.barLabels !== "all" || Math.max(...vals.map((v) => textWidth(fmtNum(v, c.lang, c.unit.decimals), 11, 600))) <= step - 2;
  const fi = forecastStart(xs, c.p.opts?.forecastFrom);
  const hatches: Record<string, string> = {};
  const fillOf = (color: string, i: number) => (i < fi ? color : (hatches[color] ??= hatchFill(c, color)));
  xs.forEach((x, i) => {
    const v = vals[i];
    if (v === null || v === undefined) return;
    const y = ax.sy(v);
    const neg = v < 0;
    const color = o.contextBars && hl && x !== hl ? COL.context : neg ? COL.negative : COL.positive;
    d.bar(cx(i) - bw / 2, Math.min(y, zeroY), bw, Math.abs(zeroY - y), fillOf(color, i), neg ? "bottom" : "top");
    if (i >= fi) d.rect(cx(i) - bw / 2 + 0.5, Math.min(y, zeroY) + 0.5, bw - 1, Math.abs(zeroY - y) - 1, "none", { stroke: color, sw: 1 });
    if (labelled.has(x) && (labelFits || x === hl || i === xs.length - 1)) {
      const ty = neg ? y + 14 : y - 5;
      const l = fmtNum(v, c.lang, c.unit.decimals);
      d.text(centred(c, cx(i), l, 600), ty, l, {
        anchor: "middle",
        tone: "ink",
        weight: x === hl || i === xs.length - 1 ? 600 : 400,
      });
      if (c.p.annotate?.x === x) {
        // the annotation sits in the headroom above the plot, over its column
        const w = textWidth(c.p.annotate.label, 11);
        const ax0 = Math.min(Math.max(cx(i), x0 + w / 2), x1 - w / 2);
        d.text(ax0, 12, c.p.annotate.label, { anchor: "middle", tone: "ink-2" });
        d.line(cx(i), 16, cx(i), Math.min(y, zeroY) - (neg ? 4 : 16), COL.referenceLight, 1);
      }
    }
  });
  // x labels: full, then 2-digit years, then every k-th
  const full = xs.map((x) => (c.p.formatPeriod?.(x) ?? (c.phone ? periodLabel(x, c.lang, "phone") : periodLabel(x, c.lang))) || x);
  const fits = (ls: string[]) => Math.max(...ls.map((l) => textWidth(l, 11))) <= step - 4;
  let shown = full;
  let every = 1;
  if (!fits(full)) {
    const short = xs.map((x, i) => (/^\d{4}$/.test(x) ? x.slice(2) : full[i]!));
    if (fits(short)) shown = short;
    else every = Math.ceil((Math.max(...full.map((l) => textWidth(l, 11))) + 8) / step);
  }
  shown.forEach((l, i) => {
    if ((xs.length - 1 - i) % every === 0) d.text(centred(c, cx(i), l), c.H - 8, l, { anchor: "middle" });
  });
  // over the bars, which would cover it
  if (c.p.reference) d.text(x1, besideLine(ax.sy(c.p.reference.value)), c.p.reference.label, { anchor: "end", tone: "ink-2", halo: true });
  const stops: Stop[] = xs.map((x, i) => {
    const v = vals[i] ?? null;
    return {
      x: cx(i),
      y: v === null ? zeroY : Math.min(ax.sy(v), zeroY),
      title: i >= fi ? `${tipTitle(c, x)} · ${words(c.lang).forecast}` : tipTitle(c, x),
      at: { x },
      rows: [{ label: s?.label ?? "", value: fmtVal(v, c.unit, c.lang), color: v !== null && v < 0 ? COL.negative : COL.positive }],
      band: [cx(i) - step / 2, y0 - 6, step, y1 - y0 + 6] as [number, number, number, number],
    };
  });
  return { height: c.H, els: d.els, stops, pick: "x", initial: "last" };
}

/** Labels under columns of periods: years centred under their periods for sub-annual data, else every k-th period. */
export function columnPeriodLabels(c: Ctx, xs: string[], cx: (i: number) => number, step: number, y: number) {
  const kinds = new Set(xs.map((x) => parsePeriod(x).kind));
  const sub = kinds.size === 1 && (kinds.has("Q") || kinds.has("M"));
  const label = (x: string) => (c.phone ? periodLabel(x, c.lang, "phone") : (c.p.formatPeriod?.(x) ?? periodLabel(x, c.lang))) || x;
  if (sub && !xs.every((x) => textWidth(label(x), 11) <= step - 4)) {
    const years: { year: number; i0: number; i1: number }[] = [];
    xs.forEach((x, i) => {
      const yr = parsePeriod(x).year;
      const last = years[years.length - 1];
      if (last && last.year === yr) last.i1 = i;
      else years.push({ year: yr, i0: i, i1: i });
    });
    const yTick = y - 13;
    years.forEach((g, k) => {
      const left = cx(g.i0) - step / 2;
      const w = (g.i1 - g.i0 + 1) * step;
      if (k) c.d.line(left, yTick - 6, left, yTick, COL.grid, 1);
      const full = String(g.year);
      const t = textWidth(full, 11) <= w - 4 ? full : textWidth(`’${full.slice(2)}`, 11) <= w - 2 ? `’${full.slice(2)}` : "";
      if (t) c.d.text(left + w / 2, y, t, { anchor: "middle" });
    });
    return;
  }
  const full = xs.map(label);
  const widest = Math.max(...full.map((l) => textWidth(l, 11)));
  const every = widest <= step - 4 ? 1 : Math.ceil((widest + 8) / step);
  full.forEach((l, i) => {
    if ((xs.length - 1 - i) % every === 0) c.d.text(centred(c, cx(i), l), y, l, { anchor: "middle" });
  });
}
