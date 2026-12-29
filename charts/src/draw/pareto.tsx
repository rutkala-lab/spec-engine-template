// Pareto: parts from the largest, as shares of the whole, with the cumulative share as a line.

import { fmtNum, fmtVal, textWidth } from "../format";
import {
  COL,
  type Ctx,
  PCT_UNIT,
  type Scene,
  type Stop,
  catFit,
  catLabel,
  centred,
  drawYAxis,
  linePath,
  makeYAxis,
  valueAt,
  xKeys,
} from "../scene";
import type { ChartProps } from "../types";

export type ParetoRow = { key: string; label: string; value: number; share: number; cumulative: number };

/** Parts of series[0] from the largest (or in key order with opts.sort "data"), their share and cumulative share. */
export function paretoRows(p: ChartProps): ParetoRow[] {
  const s = p.series[0];
  const keys = xKeys(p, s ? [s] : []).filter((k) => (valueAt(s, k) ?? 0) > 0);
  const sorted = p.opts?.sort === "data" ? keys : keys.slice().sort((a, b) => (valueAt(s, b) ?? 0) - (valueAt(s, a) ?? 0));
  const total = sorted.reduce((a, k) => a + (valueAt(s, k) ?? 0), 0) || 1;
  let acc = 0;
  return sorted.map((key) => {
    const value = valueAt(s, key) ?? 0;
    const share = (value / total) * 100;
    acc += share;
    return { key, label: catLabel(p, key), value, share, cumulative: Math.min(100, acc) };
  });
}

export function drawPareto(c: Ctx): Scene {
  const { d } = c;
  const rows = paretoRows(c.p);
  const pl = c.lang === "pl";
  const ticks = { values: c.phone ? [0, 50, 100] : [0, 25, 50, 75, 100], step: 25, min: 0, max: 100 };
  const y0 = 18;
  const y1 = c.H - 28;
  const pc = { ...c, unit: PCT_UNIT };
  const ax = makeYAxis(pc, ticks, y0, y1);
  const x0 = Math.ceil(ax.labelW + 10);
  const x1 = c.W - 8;
  drawYAxis(pc, ax, x0, x1);
  const n = Math.max(1, rows.length);
  const step = (x1 - x0) / n;
  const bw = Math.max(3, Math.min(step * 0.68, 56));
  const cx = (i: number) => x0 + step * (i + 0.5);
  // The 80 % line: the Pareto reading aid ("how many parts make four fifths").
  const y80 = ax.sy(80);
  d.line(x0, y80, x1, y80, COL.reference, 1, "4 3");
  d.text(x1, y80 - 5, "80%", { anchor: "end", tone: "ink-2" });
  rows.forEach((rw, i) => d.bar(cx(i) - bw / 2, ax.sy(rw.share), bw, ax.sy(0) - ax.sy(rw.share), COL.series(1), "top"));
  const pts = rows.map((rw, i) => ({ x: cx(i), y: ax.sy(rw.cumulative) }));
  d.path(linePath(pts), COL.ink, 2);
  // Cumulative labels where they fit; always the first point past 80 % and the last one.
  const first80 = rows.findIndex((rw) => rw.cumulative >= 80);
  const lw = Math.max(0, ...rows.map((rw) => textWidth(`${fmtNum(rw.cumulative, c.lang, 0)}%`, 11, 600)));
  const every = Math.max(1, Math.ceil((lw + 6) / step));
  const always = [first80, rows.length - 1];
  const crowds = (i: number) => always.some((k) => k !== i && Math.abs(k - i) < every);
  pts.forEach((pt, i) => {
    d.circle(pt.x, pt.y, 3.5, COL.ink);
    if (always.includes(i) || (i % every === 0 && !crowds(i))) {
      const t = `${fmtNum(rows[i]!.cumulative, c.lang, 0)}%`;
      const half = textWidth(t, 11, 600) / 2;
      d.text(Math.min(Math.max(pt.x, x0 + half), x1 - half), pt.y - 8, t, {
        anchor: "middle",
        tone: "ink",
        weight: i === first80 ? 600 : 400,
      });
    }
  });
  // Category labels, thinned; short forms when the full ones do not fit.
  const labels = rows.map((rw, i) => catFit(c.p, rw.key, Math.min(step * every - 4, 2 * (c.W - cx(i)))));
  rows.forEach((_, i) => {
    if ((rows.length - 1 - i) % every === 0)
      d.text(centred(c, cx(i), labels[i]!), c.H - 8, labels[i]!, { anchor: "middle", tone: "ink-2" });
  });
  const stops: Stop[] = rows.map((rw, i) => ({
    x: cx(i),
    y: ax.sy(rw.cumulative),
    title: rw.label,
    at: { x: rw.key },
    rows: [
      { label: c.p.series[0]?.label ?? "", value: fmtVal(rw.value, c.unit, c.lang), color: COL.series(1) },
      { label: pl ? "Udział" : "Share", value: `${fmtNum(rw.share, c.lang, 1)}%` },
      { label: pl ? "Narastająco" : "Cumulative", value: `${fmtNum(rw.cumulative, c.lang, 1)}%`, color: COL.ink },
    ],
    band: [cx(i) - step / 2, y0 - 8, step, y1 - y0 + 8] as [number, number, number, number],
  }));
  return { height: c.H, els: d.els, stops, pick: "x" };
}
