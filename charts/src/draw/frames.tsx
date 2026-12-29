// Axes, bands and stops shared by areas, stacks, ranks and box plots.

import { fmtVal, parsePeriod, periodLabel, textWidth, fitLabel } from "../format";
import { lineMarks, type Identity } from "../identity";
import { niceTicks, periodPositions, spread, timeTicks } from "../scale";
import { type Ctx, type Stop, catLabel, drawYAxis, makeYAxis, valueAt, type Dot } from "../scene";
import type { Series } from "../types";
import { tipTitle } from "./time-frame";

export const TOP = 14;

export const AXIS = 26;

const isPeriod = (x: string) => parsePeriod(x).kind !== "X";

/** Label of an x key: a period (short on phones) or a category. */
export function xLabel(c: Ctx, x: string, short = false): string {
  if (isPeriod(x)) return c.phone ? periodLabel(x, c.lang, "phone") : (c.p.formatPeriod?.(x) ?? periodLabel(x, c.lang));
  return catLabel(c.p, x, short);
}

/** As much of the label of an x key as fits `max` pixels (see fitLabel). */
export function xFit(c: Ctx, x: string, max: number): string {
  return fitLabel({ label: xLabel(c, x), short: xLabel(c, x, true) }, 11, max);
}

// ---------- frames

type TimeFrame = { xs: string[]; px: (x: string) => number; x0: number; x1: number; y0: number; y1: number; sy: (v: number) => number };

/** Continuous time axis (areas, bump): y ticks with labels, x ticks by year/period. */
export function timeFrame(
  c: Ctx,
  xs: string[],
  lo: number,
  hi: number,
  o: { rightPad: number; height: number; zero?: boolean; noAxis?: boolean },
) {
  const y0 = TOP;
  const y1 = o.height - AXIS;
  const ticks = niceTicks(o.zero === false ? lo : Math.min(0, lo), o.zero === false ? hi : Math.max(0, hi), c.phone ? 3 : 4);
  const ax = makeYAxis(c, ticks, y0, y1);
  const x0 = o.noAxis ? 4 : Math.ceil(ax.labelW + 10);
  const x1 = c.W - o.rightPad;
  const ts = periodPositions(xs);
  const t0 = ts[0] ?? 0;
  const t1 = ts[ts.length - 1] ?? 1;
  const pos = new Map(xs.map((x, i) => [x, ts[i]!]));
  const px = (x: string) => x0 + (((pos.get(x) ?? 0) - t0) / (t1 - t0 || 1)) * (x1 - x0);
  if (!o.noAxis) drawYAxis(c, ax, x0, x1);
  const tk = timeTicks(xs, c.phone ? 3 : 6, c.lang, c.phone, c.p.formatPeriod);
  tk.forEach((t, i) => {
    const x = x0 + ((t.t - t0) / (t1 - t0 || 1)) * (x1 - x0);
    const last = i === tk.length - 1 && x > x1 - textWidth(t.label, 11) / 2;
    c.d.text(last ? x1 : x, o.height - 8, t.label, { anchor: last ? "end" : "middle" });
  });
  const f: TimeFrame = { xs, px, x0, x1, y0, y1, sy: ax.sy };
  return f;
}

type BandFrame = {
  xs: string[];
  step: number;
  cx: (i: number) => number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  sy: (v: number) => number;
};

/** Band axis (stacked columns, combo): zero-based y ticks, one slot per x, thinned labels. */
export function bandFrame(c: Ctx, xs: string[], lo: number, hi: number, height: number): BandFrame {
  const y0 = TOP + 6;
  const y1 = height - AXIS;
  const ticks = niceTicks(Math.min(0, lo), Math.max(0, hi), c.phone ? 3 : 4);
  const ax = makeYAxis(c, ticks, y0, y1);
  const x0 = Math.ceil(ax.labelW + 10);
  const x1 = c.W - 4;
  drawYAxis(c, ax, x0, x1);
  const step = (x1 - x0) / Math.max(1, xs.length);
  const room = c.phone ? 46 : 56;
  const every = Math.max(1, Math.ceil(xs.length / Math.max(1, Math.floor((x1 - x0) / room))));
  xs.forEach((x, i) => {
    if ((xs.length - 1 - i) % every) return;
    c.d.text(x0 + step * (i + 0.5), height - 8, xFit(c, x, step * every - 4), { anchor: "middle", tone: "ink-2" });
  });
  return { xs, step, cx: (i) => x0 + step * (i + 0.5), x0, x1, y0, y1, sy: ax.sy };
}

export function timeStops(
  c: Ctx,
  f: TimeFrame,
  series: Series[],
  ids: Identity[],
  yOf: (s: Series, i: number, x: string) => number | null,
): Stop[] {
  return f.xs.map((x) => {
    const X = f.px(x);
    const marks = lineMarks(ids);
    const dots: Dot[] = [];
    const rows = series.map((s, i) => {
      const y = yOf(s, i, x);
      if (y !== null) dots.push({ x: X, y, color: ids[i]!.color, mark: marks[i] });
      return { label: s.label, value: fmtVal(valueAt(s, x), c.unit, c.lang), color: ids[i]!.color, mark: marks[i] };
    });
    return { x: X, y: dots[0]?.y ?? f.y0, title: tipTitle(c, x), at: { x }, rows, guide: [X, f.y0, X, f.y1], dots };
  });
}

/** End labels on the right of a time chart, spread so they never collide. */
export function endLabels(c: Ctx, f: TimeFrame, items: { label: string; y: number }[], gap = 6) {
  const ys = spread(
    items.map((i) => i.y + 4),
    13,
    f.y0,
    f.y1 + 4,
  );
  items.forEach((it, i) => c.d.text(f.x1 + gap, ys[i]!, it.label, { tone: "ink-2" }));
}
