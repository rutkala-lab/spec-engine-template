// Heat map.

import { fitText, fmtVal, monthName, parsePeriod, periodLabel, textWidth } from "../format";
import { type Ctx, type Scene, type Stop, catLabel, centred, valueAt, xKeys } from "../scene";
import type { ChartProps } from "../types";
import { valueRamp } from "./classes";

export type HeatGrid = {
  rows: string[];
  cols: string[];
  value: (r: number, c: number) => number | null;
  rowLabel: string[];
  colLabel: string[];
};

export function heatGrid(p: ChartProps, phone = false): HeatGrid {
  const lang = p.lang;
  const s0 = p.series[0];
  const monthly = p.series.length === 1 && !!s0 && s0.points.length > 0 && s0.points.every((pt) => parsePeriod(pt.x).kind === "M");
  if (monthly && s0) {
    const years = [...new Set(s0.points.map((pt) => parsePeriod(pt.x).year))].sort();
    const m = new Map(s0.points.map((pt) => [pt.x, pt.y]));
    return {
      rows: years.map(String),
      cols: Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")),
      value: (r, c2) => m.get(`${years[r]}-${String(c2 + 1).padStart(2, "0")}`) ?? null,
      rowLabel: years.map(String),
      colLabel: Array.from({ length: 12 }, (_, i) => monthName(i + 1, lang, phone ? "roman" : "short")),
    };
  }
  const cols = xKeys(p);
  return {
    rows: p.series.map((s) => s.id),
    cols,
    value: (r, c2) => valueAt(p.series[r], cols[c2]!),
    rowLabel: p.series.map((s) => s.label),
    colLabel: cols.map((k) => catLabel(p, k, true)),
  };
}

export function drawHeatmap(c: Ctx): Scene {
  const { d } = c;
  const g = heatGrid(c.p, c.phone);
  const nums: number[] = [];
  g.rows.forEach((_, r) =>
    g.cols.forEach((__, k) => {
      const v = g.value(r, k);
      if (v !== null) nums.push(v);
    }),
  );
  const vr = valueRamp(c.p, nums, 5);
  const ramp = vr.colors;
  const cls = vr.labels;
  const rowW = Math.min(c.W * 0.3, Math.max(...g.rowLabel.map((l) => textWidth(l, 11))));
  const x0 = Math.ceil(rowW) + 8;
  const cw = (c.W - x0) / Math.max(1, g.cols.length);
  const ch = c.phone ? 20 : 22;
  const top = 2;
  const stops: Stop[] = [];
  const monthly = g.cols.length === 12 && g.cols[0] === "01";
  g.rows.forEach((row, r) => {
    const y = top + r * ch;
    d.text(x0 - 6, y + ch / 2 + 3, fitText(g.rowLabel[r]!, 11, rowW), { anchor: "end", tone: "ink-2" });
    g.cols.forEach((col, k) => {
      const v = g.value(r, k);
      const x = x0 + k * cw;
      if (v !== null) d.rect(x + 1, y + 1, cw - 2, ch - 2, ramp[vr.cls(v)]!, { rx: 2 });
      const period = monthly ? `${row}-${col}` : null;
      stops.push({
        x: x + cw,
        y: y + ch / 2,
        title: period ? periodLabel(period, c.lang, "long") : `${g.rowLabel[r]} · ${catLabel(c.p, col)}`,
        at: period ? { x: period } : { x: col, series: row },
        rows: [
          {
            label: c.p.series.length === 1 ? (c.p.series[0]?.label ?? "") : g.rowLabel[r]!,
            value: v === null ? "–" : `${fmtVal(v, c.unit, c.lang)} (${cls[vr.cls(v)]})`,
            color: v === null ? undefined : ramp[vr.cls(v)],
          },
        ],
        outline: [x, y, cw, ch],
      });
    });
  });
  const ay = top + g.rows.length * ch + 14;
  const lw = Math.max(...g.colLabel.map((l) => textWidth(l, 11)));
  const every = Math.ceil((lw + 4) / cw);
  g.colLabel.forEach((l, k) => {
    if (k % every === 0) d.text(centred(c, x0 + (k + 0.5) * cw, l), ay, l, { anchor: "middle" });
  });
  return { height: ay + 6, els: d.els, stops, pick: "xy", nav: { kind: "grid", cols: g.cols.length } };
}
