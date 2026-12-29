// Stacked columns and bars.

import { fmtNum, fmtVal, textWidth } from "../format";
import { identityColors } from "../identity";
import { COL, type Ctx, PCT_UNIT, type Scene, type Stop, catLabel, valueAt, xKeys } from "../scene";
import type { Series } from "../types";
import { horizontalFrame } from "./bars";
import { bandFrame } from "./frames";
import { tipTitle } from "./time-frame";

// ---------- stacked columns

/** Stacked parts per x: absolute, or shares of the x total with `opts.percent` (100% stacking). */
export function stackedParts(p: Ctx["p"]) {
  const series = p.series.slice(0, 6);
  const xs = xKeys(p, series);
  const pct = !!p.opts?.percent;
  const totals = xs.map((x) => series.reduce((a, s) => a + Math.max(0, valueAt(s, x) ?? 0), 0));
  const part = (s: Series, i: number) => {
    const v = Math.max(0, valueAt(s, xs[i]!) ?? 0);
    return pct ? (totals[i] ? (v / totals[i]!) * 100 : 0) : v;
  };
  return { series, xs, pct, totals, part };
}

export function drawStackedColumns(c: Ctx): Scene {
  if (c.p.opts?.horizontal) return drawStackedBarsH(c);
  const { series, xs, pct, totals, part } = stackedParts(c.p);
  const f = pct ? bandFrame({ ...c, unit: PCT_UNIT }, xs, 0, 100, c.H) : bandFrame(c, xs, 0, Math.max(...totals, 0) * 1.08, c.H);
  const colors = identityColors(c.p, series);
  const o = c.p.opts ?? {};
  const bw = Math.max(3, Math.min(f.step * (o.barWidth === "narrow" ? 0.44 : 0.68), o.barWidth === "narrow" ? 32 : 56));
  const stops: Stop[] = [];
  const labelAll = xs.length <= 16;
  const segLabels = o.barLabels === "all";
  xs.forEach((x, i) => {
    const cx = f.cx(i);
    let acc = 0;
    series.forEach((s, j) => {
      const v = part(s, i);
      if (!v) return;
      const yTop = f.sy(acc + v);
      const yBot = f.sy(acc);
      c.d.rect(cx - bw / 2, yTop, bw, Math.max(0, yBot - yTop - (j ? 0 : 0)), colors[j]!);
      if (j > 0) c.d.line(cx - bw / 2, yBot, cx + bw / 2, yBot, COL.surface, 2);
      // Segment labels (opts.barLabels "all") where the segment is tall and wide enough to hold them.
      if (segLabels && yBot - yTop >= 16) {
        const l = pct ? `${fmtNum(v, c.lang, 0)}%` : fmtNum(valueAt(s, x), c.lang, c.unit.decimals);
        const tw = textWidth(l, 11);
        // ink on a small surface plate: readable on every series colour (white on series-3 would fail 4.5:1)
        if (tw <= bw - 6) {
          c.d.rect(cx - tw / 2 - 2, (yTop + yBot) / 2 - 7, tw + 4, 14, COL.surface, { rx: 2 });
          c.d.text(cx, (yTop + yBot) / 2 + 4, l, { anchor: "middle", tone: "ink" });
        }
      }
      acc += v;
    });
    if (!pct && o.totals !== false && o.barLabels !== "none" && (labelAll || i === xs.length - 1)) {
      const l = fmtNum(totals[i], c.lang, c.unit.decimals);
      if (textWidth(l, 11, 600) <= f.step + 4) c.d.text(cx, f.sy(totals[i]!) - 5, l, { anchor: "middle", tone: "ink", weight: 600 });
    }
    stops.push({
      x: cx,
      y: f.sy(pct ? 100 : totals[i]!),
      title: tipTitle(c, x),
      at: { x },
      rows: stackRows(c, series, colors, x, i, part, pct, totals[i]!),
      band: [cx - f.step / 2, f.y0 - 8, f.step, f.y1 - f.y0 + 8],
    });
  });
  return { height: c.H, els: c.d.els, stops, pick: "x", initial: "last" };
}

function stackRows(
  c: Ctx,
  series: Series[],
  colors: string[],
  x: string,
  i: number,
  part: (s: Series, i: number) => number,
  pct: boolean,
  total: number,
): Stop["rows"] {
  return [
    ...series
      .map((s, j) => ({
        label: s.label,
        value: pct ? `${fmtNum(part(s, i), c.lang, 1)}% (${fmtVal(valueAt(s, x), c.unit, c.lang)})` : fmtVal(valueAt(s, x), c.unit, c.lang),
        color: colors[j],
      }))
      .reverse(),
    { label: c.lang === "pl" ? "Razem" : "Total", value: fmtVal(total, c.unit, c.lang) },
  ];
}

/** stacked-columns `opts.horizontal`: one stacked bar per category row, the total (or 100%) at the end. */
function drawStackedBarsH(c: Ctx): Scene {
  const { series, xs, pct, totals, part } = stackedParts(c.p);
  const colors = identityColors(c.p, series);
  const rowH = c.phone ? 28 : 25;
  const barH = c.phone ? 18 : 17;
  const totLabels = totals.map((t) => fmtNum(t, c.lang, c.unit.decimals));
  const valW = pct ? 0 : Math.max(0, ...totLabels.map((l) => textWidth(l, 11, 600))) + 6;
  const f = pct
    ? horizontalFrame(c, xs, 0, 100, rowH, { unit: PCT_UNIT })
    : horizontalFrame(c, xs, 0, Math.max(0, ...totals), rowH, { rightPad: valW });
  const stops: Stop[] = [];
  xs.forEach((x, i) => {
    const y = f.rowY(i) + (rowH - barH) / 2;
    let acc = 0;
    series.forEach((s, j) => {
      const v = part(s, i);
      if (!v) return;
      const a = f.sx(acc);
      const b = f.sx(acc + v);
      c.d.rect(a, y, Math.max(0, b - a - (j < series.length - 1 ? 2 : 0)), barH, colors[j]!, { rx: 1 });
      acc += v;
    });
    if (!pct) c.d.text(f.sx(acc) + 4, y + barH / 2 + 4, totLabels[i]!, { tone: "ink", weight: 600 });
    stops.push({
      x: f.sx(acc),
      y: y + barH / 2,
      title: catLabel(c.p, x),
      at: { x },
      rows: stackRows(c, series, colors, x, i, part, pct, totals[i]!),
      band: [0, f.rowY(i), c.W, rowH],
    });
  });
  return { height: f.height, els: c.d.els, stops, pick: "y" };
}
