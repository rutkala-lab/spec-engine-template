// Areas, stacked areas, columns with a line.

import { fitLabel, fmtNum, fmtVal, textWidth } from "../format";
import { type Identity, identities, identityColors, lineMarks } from "../identity";
import { extent } from "../scale";
import { COL, type Ctx, PCT_UNIT, type Scene, defId, linePath, seriesPath, valueAt, xKeys, besideLine } from "../scene";
import type { Series } from "../types";
import { bandFrame, endLabels, timeFrame, timeStops } from "./frames";
import { drawBandBetween, drawMarks, nameGap, tipTitle } from "./time-frame";

// ---------- area

/** area `opts.range`: the series "lo" and "hi" drawn as a band (null when either is missing). */
export function areaRange(p: Ctx["p"]): { lo: Series; hi: Series } | null {
  if (!p.opts?.range) return null;
  const lo = p.series.find((s) => s.id === "lo");
  const hi = p.series.find((s) => s.id === "hi");
  return lo && hi ? { lo, hi } : null;
}

/** area `opts.surplus`: the level that splits surplus from deficit (reference, else zero). */
export function surplusBase(p: Ctx["p"]): number {
  return p.reference?.value ?? 0;
}

/** Colours and shapes of the lines of an area chart; the line above and below a surplus is ink. */
export function areaIdentities(p: Ctx["p"], series: Series[]): Identity[] {
  return identities(p, series).map((id, i) => (p.opts?.surplus && i === 0 ? { color: COL.ink } : id));
}

export function drawArea(c: Ctx): Scene {
  const o = c.p.opts ?? {};
  const rg = areaRange(c.p);
  const series = (rg ? c.p.series.filter((s) => s !== rg.lo && s !== rg.hi) : c.p.series).slice(0, 3);
  const all = rg ? [...series, rg.lo, rg.hi] : series;
  const xs = xKeys(c.p, all);
  const base = o.surplus ? surplusBase(c.p) : 0;
  const [lo, hi] = extent(all.flatMap((s) => s.points.map((p) => p.y)).concat(o.surplus ? [base] : []));
  const ids = areaIdentities(c.p, series);
  const colors = ids.map((i) => i.color);
  const marks = lineMarks(ids);
  const lastOf = (s: Series) => [...s.points].reverse().find((p) => p.y !== null);
  const labels = series.map((s) => {
    const l = lastOf(s);
    return `${fitLabel(s, 11, c.phone ? 70 : 110)} ${fmtNum(l?.y, c.lang, c.unit.decimals)}`;
  });
  const gap = nameGap(ids, 6);
  const rightPad = c.phone || o.endLabels === false ? 8 : Math.min(c.W * 0.3, Math.max(...labels.map((l) => textWidth(l, 11))) + 4 + gap);
  const f = timeFrame(c, xs, lo, hi, { rightPad, height: c.H });
  const zero = f.sy(Math.max(lo > 0 ? lo * 0 : 0, Math.min(0, hi)));
  if (rg) drawBandBetween(c, f, rg.lo, rg.hi);
  const baseY = f.sy(base);
  series.forEach((s, i) => {
    const pts = xs.map((x) => {
      const v = valueAt(s, x);
      return v === null ? null : { x: f.px(x), y: f.sy(v) };
    });
    const valid = pts.filter((p): p is { x: number; y: number } => !!p);
    if (valid.length > 1 && o.surplus && i === 0) {
      // surplus above the base in div-positive, deficit below in div-negative (one area, clipped twice)
      const area = `${seriesPath(c, pts)}L${valid[valid.length - 1]!.x} ${baseY}L${valid[0]!.x} ${baseY}Z`;
      const parts: [string, number, number, string][] = [
        [defId("zc-clip"), f.y0 - 20, baseY - f.y0 + 20, COL.positive],
        [defId("zc-clip"), baseY, f.y1 - baseY + 20, COL.negative],
      ];
      for (const [id, y, h, fill] of parts)
        c.d.add((key) => (
          <g key={key}>
            <defs>
              <clipPath id={id}>
                <rect x={f.x0 - 2} y={y} width={f.x1 - f.x0 + 4} height={Math.max(0, h)} />
              </clipPath>
            </defs>
            <path d={area} fill={fill} fillOpacity={0.55} clipPath={`url(#${id})`} />
          </g>
        ));
      c.d.line(f.x0, baseY, f.x1, baseY, COL.reference, 1);
      if (c.p.reference) c.d.text(f.x0 + 4, besideLine(baseY), c.p.reference.label, { tone: "ink-2" });
    } else if (valid.length > 1 && !rg) {
      const area = `${seriesPath(c, pts)}L${valid[valid.length - 1]!.x} ${zero}L${valid[0]!.x} ${zero}Z`;
      const strong = o.areaFill === "strong";
      c.d.path(area, "none", 0, { fill: colors[i], opacity: strong ? (series.length > 1 ? 0.3 : 0.42) : series.length > 1 ? 0.12 : 0.16 });
    }
    const hero = series.some((s) => s.role) ? series[i]!.role === "hero" : i === 0;
    c.d.path(seriesPath(c, pts), colors[i]!, o.surplus && i === 0 ? 1.5 : hero ? 2.5 : colors[i] === COL.context ? 1.25 : 2);
    if (o.markers && xs.length <= 40) pts.forEach((p) => p && !marks[i] && c.d.circle(p.x, p.y, hero ? 3.5 : 2.5, colors[i]!));
  });
  if (c.p.reference && !o.surplus) {
    const y = f.sy(c.p.reference.value);
    c.d.line(f.x0, y, f.x1, y, COL.reference, 1, "4 3");
    c.d.text(f.x0 + 4, besideLine(y), c.p.reference.label, { tone: "ink-2" });
  }
  if (!c.phone && o.endLabels !== false)
    endLabels(
      c,
      f,
      series.map((s, i) => ({ label: labels[i]!, y: f.sy(lastOf(s)?.y ?? 0) })),
      gap,
    );
  drawMarks(c, f, series, ids, !!o.markers && xs.length <= 40);
  const stops = timeStops(c, f, series, ids, (s, _i, x) => {
    const v = valueAt(s, x);
    return v === null ? null : f.sy(v);
  });
  if (o.surplus)
    stops.forEach((st, k) => {
      const v = valueAt(series[0], xs[k]!);
      if (v !== null && st.rows[0]) st.rows[0].color = v >= base ? COL.positive : COL.negative;
    });
  if (rg)
    stops.forEach((st, k) => {
      const x = xs[k]!;
      st.rows.push({ label: rg.lo.label, value: fmtVal(valueAt(rg.lo, x), c.unit, c.lang), color: COL.band });
      st.rows.push({ label: rg.hi.label, value: fmtVal(valueAt(rg.hi, x), c.unit, c.lang), color: COL.band });
    });
  return { height: c.H, els: c.d.els, stops, pick: "x", initial: "last" };
}

// ---------- stacked area

export function drawStackedArea(c: Ctx): Scene {
  const series = c.p.series.slice(0, 6);
  const xs = xKeys(c.p, series);
  const pct = !!c.p.opts?.percent;
  const totals = xs.map((x) => series.reduce((a, s) => a + Math.max(0, valueAt(s, x) ?? 0), 0) || 1);
  const part = (s: Series, i: number) => {
    const v = Math.max(0, valueAt(s, xs[i]!) ?? 0);
    return pct ? (v / totals[i]!) * 100 : v;
  };
  const cum = xs.map((_, i) => {
    let acc = 0;
    return series.map((s) => {
      const a = acc;
      acc += part(s, i);
      return [a, acc] as [number, number];
    });
  });
  const hi = pct ? 100 : Math.max(0, ...cum.map((r) => r[r.length - 1]?.[1] ?? 0));
  const colors = identityColors(c.p, series);
  const labels = series.map((s) => fitLabel(s, 11, c.phone ? 60 : 120));
  const rightPad = c.phone ? 8 : Math.min(c.W * 0.28, Math.max(...labels.map((l) => textWidth(l, 11))) + 10);
  const f = timeFrame(pct ? { ...c, unit: PCT_UNIT } : c, xs, 0, hi, { rightPad, height: c.H });
  series.forEach((_, j) => {
    const top = xs.map((x, i) => ({ x: f.px(x), y: f.sy(cum[i]![j]![1]) }));
    const bottom = xs.map((x, i) => ({ x: f.px(x), y: f.sy(cum[i]![j]![0]) })).reverse();
    const d = `${linePath(top)}L${linePath(bottom).slice(1)}Z`;
    c.d.path(d, COL.surface, 1, { fill: colors[j] });
  });
  if (!c.phone) {
    const last = xs.length - 1;
    const items = series
      .map((_, j) => ({
        label: labels[j]!,
        y: f.sy((cum[last]![j]![0] + cum[last]![j]![1]) / 2),
        h: f.sy(cum[last]![j]![0]) - f.sy(cum[last]![j]![1]),
      }))
      .filter((it) => it.h > 3);
    endLabels(c, f, items);
  }
  const stops = xs.map((x, i) => {
    const X = f.px(x);
    const total = cum[i]![series.length - 1]?.[1] ?? 0;
    const value = (s: Series) =>
      pct ? `${fmtNum(part(s, i), c.lang, 1)}% (${fmtVal(valueAt(s, x), c.unit, c.lang)})` : fmtVal(valueAt(s, x), c.unit, c.lang);
    return {
      x: X,
      y: f.sy(total),
      title: tipTitle(c, x),
      at: { x },
      rows: [
        ...series.map((s, j) => ({ label: s.label, value: value(s), color: colors[j] })).reverse(),
        { label: c.lang === "pl" ? "Razem" : "Total", value: fmtVal(pct ? totals[i] : total, c.unit, c.lang) },
      ],
      guide: [X, f.y0, X, f.y1] as [number, number, number, number],
    };
  });
  return { height: c.H, els: c.d.els, stops, pick: "x", initial: "last" };
}

// ---------- combo (columns + line, one axis)

export function drawCombo(c: Ctx): Scene {
  const [a, b] = c.p.series;
  const xs = xKeys(c.p, c.p.series.slice(0, 2));
  const [lo, hi] = extent([...xs.map((x) => valueAt(a, x)), ...xs.map((x) => valueAt(b, x))]);
  const o = c.p.opts ?? {};
  const ref = c.p.reference;
  const f = bandFrame(c, xs, Math.min(lo, ref?.value ?? lo), Math.max(hi, ref?.value ?? hi) * 1.06, c.H);
  const bw = Math.max(3, Math.min(f.step * (o.barWidth === "narrow" ? 0.4 : 0.62), o.barWidth === "narrow" ? 28 : 48));
  const zero = f.sy(0);
  // Columns in series-1 and the line in ink by default; `contextBars` greys the columns so the line leads, and
  // `lineColour: "series"` puts the line in series-2.
  const barColor = o.contextBars ? COL.context : COL.series(1);
  const lineColor = o.lineColour === "series" ? COL.series(2) : COL.ink;
  if (ref) {
    const y = f.sy(ref.value);
    c.d.line(f.x0, y, f.x1, y, COL.reference, 1, "4 3");
    c.d.text(f.x1, besideLine(y), ref.label, { anchor: "end", tone: "ink-2" });
  }
  const labelAll =
    o.barLabels === "all" && Math.max(...xs.map((x) => textWidth(fmtNum(valueAt(a, x), c.lang, c.unit.decimals), 11))) <= f.step - 2;
  xs.forEach((x, i) => {
    const v = valueAt(a, x);
    if (v === null) return;
    const y = f.sy(v);
    c.d.bar(f.cx(i) - bw / 2, Math.min(y, zero), bw, Math.abs(zero - y), barColor, v < 0 ? "bottom" : "top");
    if (labelAll || (o.barLabels === "last" && i === xs.length - 1))
      c.d.text(f.cx(i), v < 0 ? y + 14 : y - 5, fmtNum(v, c.lang, c.unit.decimals), { anchor: "middle", tone: "ink-2" });
  });
  const pts = xs.map((x, i) => {
    const v = valueAt(b, x);
    return v === null ? null : { x: f.cx(i), y: f.sy(v) };
  });
  c.d.path(seriesPath(c, pts), lineColor, o.weight === "thick" ? 3 : o.weight === "thin" ? 1.5 : 2);
  if (o.markers !== false && xs.length <= 24) pts.forEach((p) => p && c.d.circle(p.x, p.y, 3.5, lineColor));
  // The line's last value, named, at the right (opts.endLabels; default on).
  const lastI = pts
    .map((p, i) => (p ? i : -1))
    .filter((i) => i >= 0)
    .pop();
  if (o.endLabels !== false && lastI !== undefined) {
    const p = pts[lastI]!;
    const l = fmtNum(valueAt(b, xs[lastI]!), c.lang, c.unit.decimals);
    c.d.text(Math.min(p.x, f.x1 - textWidth(l, 11, 600) / 2), p.y - 9, l, { anchor: "middle", tone: "ink", weight: 600 });
  }
  const stops = xs.map((x, i) => ({
    x: f.cx(i),
    y: Math.min(f.sy(valueAt(a, x) ?? 0), pts[i]?.y ?? f.y1),
    title: tipTitle(c, x),
    at: { x },
    rows: [
      { label: a?.label ?? "", value: fmtVal(valueAt(a, x), c.unit, c.lang), color: barColor },
      { label: b?.label ?? "", value: fmtVal(valueAt(b, x), c.unit, c.lang), color: lineColor },
    ],
    band: [f.cx(i) - f.step / 2, f.y0 - 8, f.step, f.y1 - f.y0 + 8] as [number, number, number, number],
  }));
  return { height: c.H, els: c.d.els, stops, pick: "x", initial: "last" };
}
