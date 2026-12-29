// Small measures of prices, parts, regions and rates. Each gives numbers only, and null when there is no answer.

import { mean, sd } from "./basics";

type Missing = number | null;
type Kind = "rate" | "points";
const known = (v: Missing | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** Values at the prices of the period at place `base`: value × index(base) / index. Null where either is missing. */
export function constantPrices(values: Missing[], index: Missing[], base: number): Missing[] {
  const to = index[base];
  return values.map((v, i) => {
    const at = index[i];
    return known(v) && known(at) && known(to) && at > 0 && to > 0 ? (v * to) / at : null;
  });
}

export type Pair = [first: number, last: number];
/**
 * What the change of a total is made of. When the parts miss the total by more than `tolerance` at either end, only
 * `share`: their sum by the total, at the end that misses more. Null without parts, or when a total is 0.
 */
export function changeParts(parts: Pair[], total: Pair, tolerance = 0.005): { change: number; parts: number[] } | { share: number } | null {
  if (!parts.length || ![...parts.flat(), ...total].every(known) || total.includes(0)) return null;
  const shares = ([0, 1] as const).map((end) => parts.reduce((s, p) => s + p[end], 0) / total[end]);
  const share = shares.reduce((a, b) => (Math.abs(b - 1) > Math.abs(a - 1) ? b : a));
  if (Math.abs(share - 1) > tolerance) return { share };
  return { change: total[1] - total[0], parts: parts.map(([first, last]) => last - first) };
}

/**
 * Units most like the chosen one, the nearest first. `units`: a row of indicators for each. Every indicator is put on
 * one scale (minus the mean, by the standard deviation, over the rows without gaps); the distance is the root of the
 * mean squared difference. An indicator that is the same everywhere adds nothing. Null under 3 indicators, or when the
 * chosen row has a gap.
 */
export function similar(units: Missing[][], chosen: number) {
  const own = units[chosen];
  if (!own || own.length < 3 || !own.every(known)) return null;
  const gaps = units.map((row) => own.flatMap((_, k) => (known(row[k]) ? [] : [k])));
  const whole = units.flatMap((row, unit) => (gaps[unit]!.length ? [] : [{ unit, row: row as number[] }]));
  const spread = own.map((_, k) => sd(whole.map((u) => u.row[k]!)));
  const order = whole
    .filter((u) => u.unit !== chosen)
    .map(({ unit, row }) => ({
      unit,
      distance: Math.sqrt(mean(own.map((v, k) => (spread[k] === 0 ? 0 : ((row[k]! - v) / spread[k]!) ** 2)))),
    }))
    .sort((a, b) => a.distance - b.distance || a.unit - b.unit);
  return { order, leftOut: gaps.flatMap((indicators, unit) => (indicators.length ? [{ unit, indicators }] : [])) };
}

/**
 * Gini coefficient: 0 when all have the same, near 1 when one has everything. `weights`: how many people a value
 * stands for. Null for a value or weight below zero, and when there is nothing to share out.
 */
export function gini(values: number[], weights: number[]): number | null {
  if (values.length !== weights.length || ![...values, ...weights].every((v) => known(v) && v >= 0)) return null;
  const rows = values.map((v, i) => ({ v, w: weights[i]! })).sort((a, b) => a.v - b.v);
  const people = rows.reduce((s, r) => s + r.w, 0);
  const sum = rows.reduce((s, r) => s + r.w * r.v, 0);
  if (sum <= 0) return null;
  let [before, area] = [0, 0];
  for (const { v, w } of rows) {
    area += w * (2 * before + w * v);
    before += w * v;
  }
  return Math.max(0, 1 - area / (people * sum));
}

/** The value after each of `years` years: growing by `rate` (0.02 = 2%) or, for "points", with `rate` added. */
export function scenario(last: number, rate: number, years: number, kind: Kind = "rate"): number[] {
  return Array.from({ length: years }, (_, i) => (kind === "rate" ? last * (1 + rate) ** (i + 1) : last + rate * (i + 1)));
}

/** The yearly rate that leads from the first to the last value. Null without time, or a "rate" from or to zero or less. */
export function yearlyRate(first: number, last: number, years: number, kind: Kind = "rate"): number | null {
  if (!(years > 0) || !known(first) || !known(last)) return null;
  if (kind === "points") return (last - first) / years;
  return first > 0 && last > 0 ? (last / first) ** (1 / years) - 1 : null;
}
