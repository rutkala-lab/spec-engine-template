// Ranks over time, lollipop, dot plot, ranking table.

import { fmtDiff, fmtNum, fmtVal, textWidth, fitLabel } from "../format";
import { identities, lineMarks } from "../identity";
import { extent, linear, niceTicks } from "../scale";
import { COL, type Ctx, type Scene, type Stop, catLabel, drawnSeries, intervalOf, linePath, valueAt, words, xKeys } from "../scene";
import type { Series } from "../types";
import { benchmarkLine, groupColors, nameColumn } from "./bars";
import { AXIS, TOP, timeFrame } from "./frames";
import { tipTitle } from "./time-frame";

// ---------- bump (rank over time)

export function rankAt(series: Series[], x: string): Map<string, number> {
  const vals = series
    .map((s) => ({ id: s.id, v: valueAt(s, x) }))
    .filter((r): r is { id: string; v: number } => r.v !== null)
    .sort((p, q) => q.v - p.v);
  return new Map(vals.map((r, i) => [r.id, i + 1]));
}

export function drawBump(c: Ctx): Scene {
  const series = c.p.series.slice(0, 12);
  const xs = xKeys(c.p, series);
  const n = series.length;
  const ranks = xs.map((x) => rankAt(series, x));
  const last = ranks[ranks.length - 1] ?? new Map<string, number>();
  const hl = c.p.highlight;
  // With a highlight, or with more lines than colours, one line leads and the others are grey.
  const lead = hl ?? (n > 5 && !c.p.colours ? series[0]?.id : undefined);
  const ids = identities(
    c.p,
    series.map((s) => ({ id: s.id, role: lead === undefined ? undefined : s.id === lead ? "hero" : "context" })),
  );
  const marks = lineMarks(ids);
  const color = (i: number) => ids[i]!.color;
  const labels = series.map((s) => `${last.get(s.id) ?? "–"}. ${fitLabel(s, 11, c.phone ? 90 : 130, s.id === hl ? 600 : 400)}`);
  const gap = marks.some(Boolean) ? 11 : 8;
  const rightPad = Math.min(c.W * 0.34, Math.max(...labels.map((l, i) => textWidth(l, 11, series[i]!.id === hl ? 600 : 400))) + 4 + gap);
  const height = Math.max(c.H, TOP + n * (c.phone ? 22 : 26) + AXIS + 10);
  const f = timeFrame(c, xs, 1, n, { rightPad, height, zero: false, noAxis: true });
  const ry = linear(1, Math.max(2, n), f.y0 + 4, f.y1 - 4);
  const order = series.map((s, i) => ({ s, i })).sort((p, q) => (p.s.id === hl ? 1 : 0) - (q.s.id === hl ? 1 : 0));
  for (const { s, i } of order) {
    const pts = xs.map((x, k) => {
      const r = ranks[k]!.get(s.id);
      return r === undefined ? null : { x: f.px(x), y: ry(r) };
    });
    const on = !hl || s.id === hl;
    c.d.path(linePath(pts), color(i), on ? 2.5 : 1.5);
    if (xs.length <= 16) pts.forEach((p) => p && c.d.mark(p.x, p.y, on ? 4 : 3, color(i), marks[i]));
  }
  series.forEach((s, i) => {
    const r = last.get(s.id);
    if (r === undefined) return;
    const on = !hl || s.id === hl;
    c.d.text(f.x1 + gap, ry(r) + 4, labels[i]!, { tone: on ? "ink" : "ink-2", weight: s.id === hl ? 600 : 400 });
  });
  const stops = xs.map((x, k) => {
    const X = f.px(x);
    const rows = series
      .map((s, i) => ({ s, i, r: ranks[k]!.get(s.id) }))
      .filter((o) => o.r !== undefined)
      .sort((p, q) => p.r! - q.r!)
      .map((o) => ({ label: `${o.r}. ${o.s.label}`, value: fmtVal(valueAt(o.s, x), c.unit, c.lang), color: color(o.i), mark: marks[o.i] }));
    return { x: X, y: f.y0, title: tipTitle(c, x), at: { x }, rows, guide: [X, f.y0, X, f.y1] as [number, number, number, number] };
  });
  return { height, els: c.d.els, stops, pick: "x", initial: "last" };
}

// ---------- lollipop

export function drawLollipop(c: Ctx): Scene {
  const s = c.p.series[0];
  const keys = xKeys(c.p, s ? [s] : []).sort((a, b) => (valueAt(s, b) ?? -Infinity) - (valueAt(s, a) ?? -Infinity));
  const rowH = c.phone ? 28 : 24;
  const top = 6;
  const { names: nm, w: nameW } = nameColumn(c, keys, c.phone ? 0.36 : 0.3, (k) => k === c.p.opts?.benchmark);
  const vals = keys.map((k) => valueAt(s, k));
  const labels = vals.map((v) => fmtNum(v, c.lang, c.unit.decimals));
  const valW = Math.max(...labels.map((l) => textWidth(l, 11, 600)));
  const x0 = nameW + 10;
  const x1 = c.W - valW - 14;
  const [lo, hi] = extent(vals.concat(c.p.reference ? [c.p.reference.value] : []));
  const sx = linear(Math.min(0, lo), Math.max(0, hi), x0, x1);
  const hl = c.p.highlight;
  const bm = c.p.opts?.benchmark && keys.includes(c.p.opts.benchmark) ? c.p.opts.benchmark : undefined;
  const stops: Stop[] = [];
  keys.forEach((k, i) => {
    const y = top + i * rowH + rowH / 2;
    const v = vals[i];
    const color = k === bm && k !== hl ? COL.context : (hl ? k === hl : true) ? COL.series(1) : COL.context;
    c.d.text(x0 - 8, y + 4, nm[i]!, { anchor: "end", tone: "ink", weight: k === bm ? 600 : 400 });
    if (v !== null && v !== undefined) {
      c.d.line(sx(0), y, sx(v), y, COL.lineStrong, 2);
      c.d.circle(sx(v), y, 6, color);
      c.d.text(sx(v) + (v >= 0 ? 11 : -11), y + 4, labels[i]!, {
        anchor: v >= 0 ? "start" : "end",
        tone: "ink",
        weight: k === hl || k === bm ? 600 : 400,
      });
    }
    stops.push({
      x: v === null || v === undefined ? x0 : sx(v),
      y,
      title: catLabel(c.p, k),
      at: { x: k },
      rows: [{ label: s?.label ?? "", value: fmtVal(v, c.unit, c.lang), color }],
      band: [0, y - rowH / 2, c.W, rowH],
    });
  });
  const yb = top + keys.length * rowH;
  if (bm) benchmarkLine(c, sx, valueAt(s, bm), top - 2, yb);
  if (lo < 0) c.d.line(sx(0), top, sx(0), yb, COL.reference, 1);
  if (c.p.reference) {
    const x = sx(c.p.reference.value);
    c.d.line(x, top - 2, x, yb, COL.reference, 1, "3 3");
    c.d.text(Math.min(Math.max(x, x0 + 40), c.W - 40), yb + 14, c.p.reference.label, { anchor: "middle", tone: "ink-2" });
  }
  return { height: yb + (c.p.reference ? 22 : 4), els: c.d.els, stops, pick: "y" };
}

// ---------- dot plot

export function drawDotPlot(c: Ctx): Scene {
  const series = drawnSeries(c.p).slice(0, 3);
  const iv = intervalOf(c.p);
  const last = series[series.length - 1];
  const keys = xKeys(c.p, series).sort((a, b) => (valueAt(last, b) ?? -Infinity) - (valueAt(last, a) ?? -Infinity));
  const colors = groupColors(c.p, series);
  const rowH = c.phone ? 30 : 26;
  const top = 8;
  const { names: nm, w: nameW } = nameColumn(c, keys, c.phone ? 0.34 : 0.28);
  const all = (iv ? [...series, iv.lower, iv.upper] : series).flatMap((s) => keys.map((k) => valueAt(s, k)));
  const [lo, hi] = extent(all);
  const ticks = niceTicks(lo > 0 && lo < (hi - lo) * 0.6 ? 0 : lo, hi, c.phone ? 3 : 5);
  const x0 = nameW + 14;
  const x1 = c.W - 10;
  const sx = linear(ticks.min, ticks.max, x0, x1);
  const yb = top + keys.length * rowH;
  ticks.values.forEach((t) => {
    c.d.line(sx(t), top - 4, sx(t), yb, COL.grid, 1);
    c.d.text(sx(t), yb + 14, fmtNum(t, c.lang, Math.max(0, -Math.floor(Math.log10(ticks.step || 1)))), { anchor: "middle" });
  });
  const stops: Stop[] = [];
  keys.forEach((k, i) => {
    const y = top + i * rowH + rowH / 2;
    c.d.text(x0 - 10, y + 4, nm[i]!, { anchor: "end", tone: "ink" });
    const vs = series.map((s) => valueAt(s, k)).filter((v): v is number => v !== null);
    if (vs.length > 1) c.d.line(sx(Math.min(...vs)), y, sx(Math.max(...vs)), y, COL.referenceLight, 2);
    // error bar of the interval (opts.interval) behind the dots
    const lo = iv ? valueAt(iv.lower, k) : null;
    const hi = iv ? valueAt(iv.upper, k) : null;
    if (lo !== null && hi !== null) {
      c.d.line(sx(lo), y, sx(hi), y, COL.reference, 1.5);
      c.d.line(sx(lo), y - 5, sx(lo), y + 5, COL.reference, 1.5);
      c.d.line(sx(hi), y - 5, sx(hi), y + 5, COL.reference, 1.5);
    }
    series.forEach((s, j) => {
      const v = valueAt(s, k);
      if (v !== null) c.d.circle(sx(v), y, 6, colors[j]!);
    });
    stops.push({
      x: sx(Math.max(...vs, hi ?? -Infinity, vs.length ? -Infinity : ticks.min)),
      y,
      title: catLabel(c.p, k),
      at: { x: k },
      rows: [
        ...series.map((s, j) => ({ label: s.label, value: fmtVal(valueAt(s, k), c.unit, c.lang), color: colors[j] })),
        ...(iv
          ? [
              {
                label: words(c.lang).interval,
                value: lo === null || hi === null ? "–" : `${fmtNum(lo, c.lang, c.unit.decimals)}–${fmtVal(hi, c.unit, c.lang)}`,
                color: COL.reference,
              },
            ]
          : []),
      ],
      band: [0, y - rowH / 2, c.W, rowH],
    });
  });
  return { height: yb + 22, els: c.d.els, stops, pick: "y" };
}

// ---------- ranking table

export function drawRankingTable(c: Ctx): Scene {
  const [cur, prev] = c.p.series;
  const keys = xKeys(c.p, cur ? [cur] : []).sort((a, b) => (valueAt(cur, b) ?? -Infinity) - (valueAt(cur, a) ?? -Infinity));
  const prevRank = prev ? rankAt([...keys.map((k) => ({ id: k, label: k, points: [{ x: "p", y: valueAt(prev, k) }] }))], "p") : null;
  const rowH = 28;
  const head = 22;
  const pl = c.lang === "pl";
  const rankW = 26;
  const moveW = prev ? 34 : 0;
  const vals = keys.map((k) => valueAt(cur, k));
  const valLabels = vals.map((v) => fmtVal(v, c.unit, c.lang));
  const valW = Math.max(textWidth(pl ? "Wartość" : "Value", 11), ...valLabels.map((l) => textWidth(l, 12, 600)));
  const chg = keys.map((k) => {
    const a = valueAt(prev, k);
    const b = valueAt(cur, k);
    return prev && a !== null && b !== null ? fmtDiff(b - a, c.unit, c.lang) : "";
  });
  const chgW = prev && !c.phone ? Math.max(textWidth(pl ? "Zmiana" : "Change", 11), ...chg.map((l) => textWidth(l, 11))) + 12 : 0;
  const { names: nm, w: nameW } = nameColumn(c, keys, c.phone ? 0.34 : 0.26, (k) => k === c.p.highlight);
  const xName = rankW + moveW + 6;
  const xBar = xName + nameW + 12;
  const xVal = c.W - chgW - 4;
  const barMax = Math.max(24, xVal - valW - 12 - xBar);
  const [lo, hi] = extent(vals);
  const sx = linear(Math.min(0, lo), Math.max(0, hi), 0, barMax);
  const t = { tone: "muted" as const };
  c.d.text(0, 14, "#", t);
  c.d.text(xName, 14, pl ? "Nazwa" : "Name", t);
  c.d.text(xVal, 14, pl ? "Wartość" : "Value", { ...t, anchor: "end" });
  if (chgW) c.d.text(c.W - 2, 14, pl ? "Zmiana" : "Change", { ...t, anchor: "end" });
  c.d.line(0, head, c.W, head, COL.line, 1);
  const stops: Stop[] = [];
  keys.forEach((k, i) => {
    const y = head + i * rowH;
    const mid = y + rowH / 2 + 4;
    const rank = i + 1;
    c.d.text(0, mid, String(rank), { tone: "ink", weight: 600 });
    const pr = prevRank?.get(k);
    if (pr !== undefined) {
      const mv = pr - rank;
      c.d.text(rankW, mid, mv > 0 ? `▲${mv}` : mv < 0 ? `▼${-mv}` : "■", { tone: "ink-3" });
    }
    c.d.text(xName, mid, nm[i]!, { tone: "ink", weight: k === c.p.highlight ? 600 : 400 });
    const v = vals[i];
    if (v !== null && v !== undefined) {
      const a = sx(Math.min(0, v));
      const b = sx(Math.max(0, v));
      c.d.bar(
        xBar + a,
        y + 8,
        b - a,
        rowH - 16,
        k === c.p.highlight || !c.p.highlight ? COL.series(1) : COL.context,
        v < 0 ? "left" : "right",
      );
    }
    c.d.text(xVal, mid, valLabels[i]!, { anchor: "end", tone: "ink", weight: 600, size: 12 });
    if (chgW) c.d.text(c.W - 2, mid, chg[i]!, { anchor: "end", tone: "ink-2" });
    c.d.line(0, y + rowH, c.W, y + rowH, COL.line, 1);
    stops.push({
      x: xVal,
      y: y + rowH / 2,
      title: `${rank}. ${catLabel(c.p, k)}`,
      at: { x: k },
      rows: [
        { label: cur?.label ?? "", value: valLabels[i]!, color: COL.series(1) },
        ...(prev ? [{ label: prev.label, value: fmtVal(valueAt(prev, k), c.unit, c.lang) }] : []),
        ...(pr !== undefined ? [{ label: pl ? "Poprzednie miejsce" : "Previous rank", value: String(pr) }] : []),
      ],
      band: [0, y, c.W, rowH],
    });
  });
  return { height: head + keys.length * rowH + 2, els: c.d.els, stops, pick: "y" };
}
