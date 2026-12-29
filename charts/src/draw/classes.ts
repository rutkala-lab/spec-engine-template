// Classes and colours of values: ramps, legends and the classes of maps.

import { decimalsOf, fmtNum, withUnit } from "../format";
import { identityColors } from "../identity";
import { mapOf } from "../regions";
import { classOf, niceStep, quantileBreaks } from "../scale";
import { divergingColors, rampColors } from "../scene";
import type { ChartProps, Series, Unit } from "../types";

// ---------- binned ramps (tile map, heatmap)

export function breaksFor(p: ChartProps, values: number[], classes: number): number[] {
  if (p.breaks && p.breaks.length === classes - 1) return p.breaks;
  return quantileBreaks(values, classes);
}

export function classLabels(breaks: number[], unit: Unit, lang: "pl" | "en"): string[] {
  const f = (v: number) => fmtNum(v, lang, decimalsOf(v));
  const u = (s: string) => withUnit(s, unit.symbol === "%" ? "%" : "");
  const out = [`< ${u(f(breaks[0]!))}`];
  for (let i = 1; i < breaks.length; i++) out.push(u(`${f(breaks[i - 1]!)}–${f(breaks[i]!)}`));
  out.push(`≥ ${u(f(breaks[breaks.length - 1]!))}`);
  return out;
}

/** Symmetric thresholds around `reference` (or the rounded mean) for a diverging ramp of 4 or 5 classes. */
export function divergingBreaks(p: ChartProps, values: number[], classes: number): number[] {
  if (p.breaks && p.breaks.length === classes - 1) return p.breaks;
  const v = values.filter((x) => Number.isFinite(x));
  const mean = v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
  const spreadAll = v.length ? Math.max(...v) - Math.min(...v) : 1;
  const step = niceStep(spreadAll || 1, 10) / 2 || 1;
  const centre = p.reference?.value ?? Number((Math.round(mean / step) * step).toFixed(6));
  const m = Math.max(step, ...v.map((x) => Math.abs(x - centre)));
  const offs = classes === 5 ? [0.2, 0.6] : [0.5];
  const out: number[] = [];
  let last = 0;
  for (const k of offs) {
    let o = Math.max(step, Math.round((k * m) / step) * step);
    if (o <= last) o = last + step;
    last = o;
    out.push(o);
  }
  const at = (o: number) => Number((centre + o).toFixed(6));
  return classes === 5 ? [at(-out[1]!), at(-out[0]!), at(out[0]!), at(out[1]!)] : [at(-out[0]!), centre, at(out[0]!)];
}

/** A value ramp (sequential, or diverging by `opts.ramp`): colours, class labels, class of a value, dark classes. */
export type ValueRamp = { colors: string[]; labels: string[]; cls: (v: number) => number; dark: (k: number) => boolean; breaks: number[] };

export function valueRamp(p: ChartProps, values: number[], classes: number): ValueRamp {
  if (p.opts?.ramp === "diverging") {
    const breaks = divergingBreaks(p, values, classes);
    return {
      colors: divergingColors(classes),
      labels: classLabels(breaks, p.unit, p.lang),
      cls: (v) => classOf(v, breaks),
      dark: (k) => k === 0 || k === classes - 1,
      breaks,
    };
  }
  const breaks = breaksFor(p, values, classes);
  return {
    colors: rampColors(classes),
    labels: classLabels(breaks, p.unit, p.lang),
    cls: (v) => classOf(v, breaks),
    dark: (k) => k >= Math.floor(classes / 2),
    breaks,
  };
}

/**
 * Classes of a map: the value ramp, or with `opts.ramp: "categorical"` one series colour per class.
 * The class of a region is its Category.group, else its value as a class key; a category keyed by the class key
 * gives the class label.
 */
export type MapClasses = {
  colors: string[];
  labels: string[];
  /** Class index of a region; -1 = no data. */
  of: (geo: string, v: number | null) => number;
  dark: (k: number) => boolean;
  categorical: boolean;
};

export function mapClasses(p: ChartProps, values: Map<string, number | null>): MapClasses {
  if (p.opts?.ramp === "categorical") {
    const keyOf = (geo: string, v: number | null): string | null =>
      p.categories?.find((k) => k.key === geo)?.group ?? (v === null ? null : String(v));
    const keys: string[] = [];
    for (const t of mapOf(p).regions) {
      const k = keyOf(t.key, values.get(t.key) ?? null);
      if (k !== null && !keys.includes(k)) keys.push(k);
    }
    keys.sort((a, b) => a.localeCompare(b, p.lang, { numeric: true }));
    return {
      colors: identityColors(
        p,
        keys.map((id) => ({ id })),
      ),
      labels: keys.map((k) => p.categories?.find((q) => q.key === k)?.label ?? k),
      of: (geo, v) => {
        const k = keyOf(geo, v);
        return k === null ? -1 : keys.indexOf(k);
      },
      dark: () => false,
      categorical: true,
    };
  }
  const nums = [...values.values()].filter((v): v is number => v !== null);
  const r = valueRamp(p, nums, 4);
  return { colors: r.colors, labels: r.labels, of: (_g, v) => (v === null ? -1 : r.cls(v)), dark: r.dark, categorical: false };
}

/** tile-map `opts.mini`: the history series of a region (series id = geography key). */
export function miniSeries(p: ChartProps, geo: string): Series | undefined {
  return p.opts?.mini ? p.series.find((s, i) => i > 0 && s.id === geo) : undefined;
}
