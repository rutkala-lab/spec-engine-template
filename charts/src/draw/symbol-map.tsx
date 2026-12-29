// Map with circles whose area follows the value; a second series can colour the regions.

import { fmtNum, fmtVal, textWidth } from "../format";
import { byKey, mapOf, regionValues } from "../regions";
import { classOf } from "../scale";
import { COL, type Ctx, type Scene, type Stop, r, rampColors } from "../scene";
import type { ChartProps, Series } from "../types";
import { breaksFor, classLabels } from "./classes";

// ---------- symbol map

/** Circle radius with the area proportional to |value| (the largest value gets `rMax`). */
export function symbolRadius(v: number, vMax: number, rMax: number): number {
  return vMax > 0 ? rMax * Math.sqrt(Math.abs(v) / vMax) : 0;
}

/** The sized series (first whose id is not "rate") and the optional rate series that colours the regions. */
export function symbolSeries(p: ChartProps): { size: Series | undefined; rate: Series | undefined } {
  return { size: p.series.find((s) => s.id !== "rate"), rate: p.series.find((s) => s.id === "rate") };
}

/** Largest 1, 2 or 5 × 10ⁿ not above x. */
function niceBelow(x: number): number {
  const e = Math.pow(10, Math.floor(Math.log10(x)));
  const m = x / e;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * e;
}

/** 2–3 rounded legend values: the largest round value under the maximum, then about a third and a tenth of it. */
export function symbolLegendValues(vMax: number): number[] {
  if (!(vMax > 0)) return [];
  const top = niceBelow(vMax);
  const out = [top, niceBelow(top / 2.5), niceBelow(top / 8)];
  return out.filter((v, i) => out.indexOf(v) === i);
}

/** Compact value for circle labels: "5,5 mln", "830 tys." / "5.5m". */
function compact(v: number, unit: ChartProps["unit"], lang: "pl" | "en"): string {
  const a = Math.abs(v);
  if (a >= 1e6) return `${fmtNum(v / 1e6, lang, Number.isInteger(v / 1e6) ? 0 : 1)} ${lang === "pl" ? "mln" : "m"}`;
  if (a >= 1e4) return `${fmtNum(v / 1e3, lang, 0)} ${lang === "pl" ? "tys." : "k"}`;
  return fmtNum(v, lang, unit.decimals);
}

export function drawSymbolMap(c: Ctx): Scene {
  const { d } = c;
  const pl = c.lang === "pl";
  const map = mapOf(c.p);
  const { size, rate } = symbolSeries(c.p);
  const values = regionValues(size);
  const rates = regionValues(rate);
  const ramp = !!c.p.opts?.ramp && !!rate;
  const rateNums = [...rates.values()].filter((v): v is number => v !== null);
  const breaks = ramp ? breaksFor(c.p, rateNums, 4) : [];
  const colors = rampColors(4);
  const cls = ramp ? classLabels(breaks, rate?.unit ?? c.unit, c.lang) : [];
  const maxH = c.p.height ?? (c.phone ? 320 : 400);
  const k = Math.min(c.W / map.box.width, maxH / map.box.height);
  const w = map.box.width * k;
  const h = map.box.height * k;
  const ox = (c.W - w) / 2;
  const oy = 2;
  const hl = c.p.highlight;
  const regions = byKey(map);
  d.add((key) => (
    <g key={key} transform={`translate(${ox.toFixed(1)} ${oy}) scale(${k.toFixed(4)})`}>
      {regions.map(({ key: g, path }) => {
        const v = rates.get(g) ?? null;
        const ci = ramp && v !== null ? classOf(v, breaks) : -1;
        return (
          <path
            key={g}
            d={path}
            fill={ci < 0 ? COL.muted : colors[ci]}
            stroke={g === hl ? COL.ink : ramp ? COL.surface : COL.lineStrong}
            strokeWidth={g === hl ? 2.5 : 1}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
        );
      })}
    </g>
  ));
  const nums = [...values.values()].filter((v): v is number => v !== null);
  const vMax = Math.max(0, ...nums.map(Math.abs));
  const rMax = Math.max(12, Math.min(w, h) * 0.085);
  const fill = ramp ? COL.reference : COL.series(1);
  const tiles = new Map(map.regions.map((t) => [t.key, t]));
  const items = regions
    .map(({ key: g, center: [cx0, cy0] }) => {
      const v = values.get(g) ?? null;
      return { g, x: ox + cx0 * k, y: oy + cy0 * k, v, rad: v === null ? 0 : symbolRadius(v, vMax, rMax) };
    })
    .sort((a, b) => b.rad - a.rad); // small circles on top
  for (const it of items) {
    if (it.rad <= 0) continue;
    d.add((key) => (
      <circle
        key={key}
        cx={r(it.x)}
        cy={r(it.y)}
        r={r(it.rad)}
        fill={fill}
        fillOpacity={ramp ? 0.85 : 0.72}
        stroke={it.g === hl ? COL.ink : COL.surface}
        strokeWidth={it.g === hl ? 2 : 1}
      />
    ));
  }
  for (const it of items) {
    if (it.v === null) continue;
    const t = compact(it.v, c.unit, c.lang);
    if (textWidth(t, 11, 600) <= it.rad * 2 - 4)
      d.text(it.x, it.y + 4, t, { anchor: "middle", tone: ramp ? "inverse" : "ink", weight: 600 });
  }
  // legend: nested reference circles under the map
  const lv = symbolLegendValues(vMax);
  let height = oy + h + 6;
  if (lv.length) {
    const rl = symbolRadius(lv[0]!, vMax, rMax);
    const base = height + 2 * rl + 4;
    const cx = 4 + rl;
    lv.forEach((v) => {
      const rad = symbolRadius(v, vMax, rMax);
      d.add((key) => <circle key={key} cx={r(cx)} cy={r(base - rad)} r={r(rad)} fill="none" stroke={COL.reference} strokeWidth={1} />);
      const ty = base - 2 * rad;
      d.line(cx, ty, cx + rl + 10, ty, COL.referenceLight, 1);
      const label = `${compact(v, c.unit, c.lang)}${c.unit.symbol && c.unit.symbol !== "%" ? ` ${c.unit.symbol}` : ""}`;
      d.text(cx + rl + 14, ty + 4, label, { tone: "ink-2" });
    });
    height = base + 6;
  }
  const stops: Stop[] = [];
  for (const it of items.slice().sort((a, b) => a.g.localeCompare(b.g))) {
    const t = tiles.get(it.g);
    const rv = rates.get(it.g) ?? null;
    const ci = ramp && rv !== null ? classOf(rv, breaks) : -1;
    const box = Math.max(it.rad, 12);
    stops.push({
      x: it.x,
      y: it.y,
      title: c.p.categories?.find((q) => q.key === it.g)?.label ?? (pl ? t?.name_pl : t?.name_en) ?? it.g,
      at: { x: it.g },
      rows: [
        { label: size?.label ?? "", value: fmtVal(it.v, c.unit, c.lang), color: fill },
        ...(rate
          ? [
              {
                label: rate.label,
                value: `${fmtVal(rv, rate.unit ?? c.unit, c.lang)}${ci >= 0 ? ` (${cls[ci]})` : ""}`,
                color: ci >= 0 ? colors[ci] : undefined,
              },
            ]
          : []),
      ],
      outline: [it.x - box, it.y - box, box * 2, box * 2],
    });
  }
  return { height, els: d.els, stops, pick: "xy", nav: { kind: "spatial" } };
}
