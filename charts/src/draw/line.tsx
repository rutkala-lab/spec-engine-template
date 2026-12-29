// Lines over time: one with its target band, or one highlighted among others.

import { fitLabel, fmtNum, fmtVal, textWidth } from "../format";
import { type Identity, identities, lineMarks } from "../identity";
import { spread } from "../scale";
import { COL, type Ctx, type Scene, drawnSeries, intervalOf, seriesPath, valueAt, besideLine } from "../scene";
import type { Series } from "../types";
import { annotate, drawBandBetween, drawMarks, drawSeriesLine, forecastMarker, nameGap, timeFrame, timeStops } from "./time-frame";

// ---------- line + band

export function drawLineBand(c: Ctx): Scene {
  const series = drawnSeries(c.p).slice(0, 5);
  const iv = intervalOf(c.p);
  const band = c.p.band;
  const ref = c.p.reference;
  const f = timeFrame(c, iv ? [...series, iv.lower, iv.upper] : series, {
    rightPad: 8,
    extra: [...(band ?? []), ...(ref ? [ref.value] : [])],
    height: c.H,
  });
  const { d } = c;
  if (band) {
    const ya = f.sy(Math.max(band[0], band[1]));
    const yb = f.sy(Math.min(band[0], band[1]));
    d.rect(f.x0, ya, f.x1 - f.x0, yb - ya, COL.band);
    d.line(f.x0, ya, f.x1, ya, COL.bandEdge, 1, "3 3");
    d.line(f.x0, yb, f.x1, yb, COL.bandEdge, 1, "3 3");
  }
  if (ref) {
    const y = f.sy(ref.value);
    d.line(f.x0, y, f.x1, y, COL.reference, 1, "4 3");
    d.text(f.x0 + 4, besideLine(y), ref.label, { tone: "ink-2" });
  }
  if (iv) drawBandBetween(c, f, iv.lower, iv.upper);
  forecastMarker(c, f);
  const ids = identities(c.p, series);
  const colors = ids.map((i) => i.color);
  series.forEach((s, i) => drawSeriesLine(c, f, s, colors[i]!, i === 0 ? 2.25 : 2));
  // end values
  const ends = series
    .map((s, i) => {
      const last = [...s.points].reverse().find((pt) => pt.y !== null);
      return last ? { i, x: f.px(last.x), y: f.sy(last.y!), v: last.y!, s } : null;
    })
    .filter((e): e is NonNullable<typeof e> => !!e);
  const ly = spread(
    ends.map((e) => (e.y - 10 < f.y0 + 4 ? e.y + 18 : e.y - 9)),
    14,
    f.y0 + 8,
    f.y1 - 2,
  );
  ends.forEach((e, k) => {
    if (!lineMarks(ids)[e.i]) d.circle(e.x, e.y, 3.5, colors[e.i]!);
    const label = fmtVal(e.v, e.s.unit ?? c.unit, c.lang);
    d.text(e.x - nameGap(ids, 5), ly[k]!, ends.length > 1 ? `${fitLabel(e.s, 12, 100, 600)} ${label}` : label, {
      anchor: "end",
      tone: "ink",
      weight: 600,
      size: 12,
      halo: ends.length > 1,
    });
  });
  annotate(c, f, series[0], colors[0]!, ly[ends.findIndex((e) => e.i === 0)]);
  drawMarks(c, f, series, ids);
  return { height: c.H, els: d.els, stops: timeStops(c, f, series, ids), pick: "x", initial: "last" };
}

// ---------- highlight line

/**
 * The emphasised series: the one with role "hero", else the `highlight` id. Without either, the first series is the
 * hero only when no series carries a role (a plain list of lines); series that all say "series" are equals (-1).
 */
export function heroIndex(c: Ctx, series: Series[] = c.p.series): number {
  const i = series.findIndex((s) => s.role === "hero");
  if (i >= 0) return i;
  const h = series.findIndex((s) => s.id === c.p.highlight);
  if (h >= 0) return h;
  return series.some((s) => s.role) ? -1 : 0;
}

/** The hero and the lines with role "series" have a colour of their own; the others are grey. */
export function highlightIdentities(p: Ctx["p"], series: Series[], hero: number): Identity[] {
  return identities(
    p,
    series.map((s, i) => ({ id: s.id, role: i === hero ? "hero" : s.role === "series" ? "series" : "context" })),
  );
}

export function drawLineHighlight(c: Ctx): Scene {
  const series = drawnSeries(c.p);
  const iv = intervalOf(c.p);
  const hero = heroIndex(c, series);
  const ids = highlightIdentities(c.p, series, hero);
  const colors = ids.map((i) => i.color);
  const lastOf = (s: Series) => [...s.points].reverse().find((pt) => pt.y !== null);
  const labels = series.map((s) => {
    const l = lastOf(s);
    return { name: s.label, val: l ? fmtNum(l.y, c.lang, c.unit.decimals) : "" };
  });
  const showEnds = c.p.opts?.endLabels !== false;
  // Context (grey) series may go unlabelled at the line ends (opts.contextLabels = false): the legend names them.
  const labelled = (i: number) => showEnds && (c.p.opts?.contextLabels !== false || i === hero || colors[i] !== COL.context);
  const maxLabel = c.W * (c.phone ? 0.36 : 0.3);
  const fullW = Math.max(0, ...labels.map((l, i) => (labelled(i) ? textWidth(`${l.name} ${l.val}`, 11, i === hero ? 600 : 400) : 0)));
  const labelW = showEnds ? Math.min(fullW, maxLabel) : 0;
  const gap = nameGap(ids, 6);
  const f = timeFrame(c, iv ? [...series, iv.lower, iv.upper] : series, {
    rightPad: showEnds ? labelW + 6 + gap : 8,
    extra: [...(c.p.band ?? []), ...(c.p.reference ? [c.p.reference.value] : [])],
    height: c.H,
  });
  const { d } = c;
  if (c.p.band) {
    const ya = f.sy(Math.max(...c.p.band));
    const yb = f.sy(Math.min(...c.p.band));
    d.rect(f.x0, ya, f.x1 - f.x0, yb - ya, COL.band);
    d.line(f.x0, ya, f.x1, ya, COL.bandEdge, 1, "3 3");
    d.line(f.x0, yb, f.x1, yb, COL.bandEdge, 1, "3 3");
  }
  if (c.p.reference) {
    const y = f.sy(c.p.reference.value);
    d.line(f.x0, y, f.x1, y, COL.reference, 1, "4 3");
    d.text(f.x0 + 4, besideLine(y), c.p.reference.label, { tone: "ink-2" });
  }
  if (iv) drawBandBetween(c, f, iv.lower, iv.upper);
  forecastMarker(c, f);
  const o = c.p.opts ?? {};
  const k = o.weight === "thin" ? 0.7 : o.weight === "thick" ? 1.5 : 1;
  const heroOn = series.some((s) => s.role === "hero") || !!c.p.highlight;
  // Shaded area under the hero or every series (opts.fill), drawn first and light.
  if (o.fill)
    series.forEach((s, i) => {
      if (o.fill === "hero" && !(heroOn && i === hero)) return;
      const pts = f.xs.map((x) => {
        const v = valueAt(s, x);
        return v === null ? null : { x: f.px(x), y: f.sy(v) };
      });
      const line = seriesPath(c, pts);
      const xsOn = pts.filter((p): p is { x: number; y: number } => !!p);
      if (!line || xsOn.length < 2) return;
      const base = f.y1;
      d.path(`${line}L${xsOn[xsOn.length - 1]!.x} ${base}L${xsOn[0]!.x} ${base}Z`, "none", 0, {
        fill: colors[i]!,
        opacity: o.fill === "all" ? 0.08 : 0.14,
      });
    });
  // Grey context lines first, coloured equals next, the hero last and on top.
  const rank = (i: number) => (i === hero ? 2 : colors[i] === COL.context ? 0 : 1);
  const order = series.map((_, i) => i).sort((a, b) => rank(a) - rank(b));
  for (const i of order)
    drawSeriesLine(
      c,
      f,
      series[i]!,
      colors[i]!,
      (i === hero ? 2.5 : colors[i] === COL.context ? 1.25 : heroOn ? 1.75 : 2) * k,
      o.contextDash && colors[i] === COL.context && (heroOn || series.length > 1) ? "4 3" : undefined,
    );
  // Least-squares trend of the hero (or the first series), dashed.
  if (o.trendLine) {
    const s0 = series[hero] ?? series[0];
    const pts = s0 ? f.xs.map((x, i) => ({ i, v: valueAt(s0, x) })).filter((p): p is { i: number; v: number } => p.v !== null) : [];
    if (pts.length >= 3) {
      const n = pts.length;
      const mx = pts.reduce((a, p) => a + p.i, 0) / n;
      const my = pts.reduce((a, p) => a + p.v, 0) / n;
      const b = pts.reduce((a, p) => a + (p.i - mx) * (p.v - my), 0) / (pts.reduce((a, p) => a + (p.i - mx) ** 2, 0) || 1);
      const a0 = my - b * mx;
      const i0 = pts[0]!.i;
      const i1 = pts[n - 1]!.i;
      d.line(f.px(f.xs[i0]!), f.sy(a0 + b * i0), f.px(f.xs[i1]!), f.sy(a0 + b * i1), COL.ink, 1.25, "6 4");
    }
  }
  // Value labels on the hero (or every series without a hero): last, min and max, or every point.
  if (o.valueLabels) {
    const targets = heroOn ? [hero] : series.map((_, i) => i).filter((i) => colors[i] !== COL.context);
    for (const i of targets) {
      const s0 = series[i];
      if (!s0) continue;
      const pts = s0.points.filter((p) => p.y !== null) as { x: string; y: number }[];
      if (!pts.length) continue;
      let pick: { x: string; y: number }[] = [];
      if (o.valueLabels === "last") pick = [pts[pts.length - 1]!];
      else if (o.valueLabels === "minmax") {
        const mx = pts.reduce((a, p) => (p.y > a.y ? p : a));
        const mn = pts.reduce((a, p) => (p.y < a.y ? p : a));
        pick = mx === mn ? [mx] : [mx, mn];
      } else if (pts.length <= 24) pick = pts;
      for (const p of pick) {
        const X = f.px(p.x);
        const Y = f.sy(p.y);
        const low = o.valueLabels === "minmax" && p.y === Math.min(...pts.map((q) => q.y)) && pick.length > 1;
        d.circle(X, Y, 3, colors[i]!);
        d.text(Math.min(Math.max(X, f.x0 + 14), f.x1 - 14), low ? Y + 15 : Y - 7, fmtNum(p.y, c.lang, c.unit.decimals), {
          anchor: "middle",
          tone: "ink",
          weight: 600,
        });
      }
    }
  }
  const dense = Math.max(...series.map((s) => s.points.length)) > 40;
  const everyPoint = !!c.p.opts?.markers && !dense;
  // Points only where they can be told apart (up to 40 periods); denser series keep the plain line.
  if (everyPoint)
    series.forEach((s, i) =>
      s.points.forEach((pt) => {
        if (pt.y !== null && !lineMarks(ids)[i]) d.circle(f.px(pt.x), f.sy(pt.y), i === hero ? 3.5 : 2.5, colors[i]!);
      }),
    );
  const heroS = series[hero] ?? series[0];
  const heroC = colors[hero] ?? colors[0] ?? COL.series(1);
  // Shapes tell the coloured lines apart; on every point with `markers`, else a few along the line.
  if (!showEnds) {
    annotate(c, f, heroS, heroC);
    drawMarks(c, f, series, ids, everyPoint);
    return { height: c.H, els: d.els, stops: timeStops(c, f, series, ids), pick: "x", initial: "last" };
  }
  const shown = series.map((_, i) => i).filter((i) => labelled(i) && lastOf(series[i]!));
  const ly = spread(
    shown.map((i) => f.sy(lastOf(series[i]!)!.y!) + 4),
    13,
    f.y0 + 4,
    f.y1 + 4,
  );
  shown.forEach((i, k) => {
    const s = series[i]!;
    const val = labels[i]!.val;
    const weight = i === hero ? 600 : 400;
    const name = fitLabel(s, 11, labelW - textWidth(` ${val}`, 11, weight) + 0.5, weight);
    d.text(f.x1 + gap, ly[k]!, `${name} ${val}`, { tone: i === hero ? "ink" : "ink-2", weight });
  });
  annotate(c, f, heroS, heroC);
  drawMarks(c, f, series, ids, everyPoint);
  return { height: c.H, els: d.els, stops: timeStops(c, f, series, ids), pick: "x", initial: "last" };
}
