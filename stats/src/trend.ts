// Least squares: a line through points, and the trend of a series over time.

import { flat, mean } from "./basics";
import { direction, solve, table } from "./direction";
import { tPValue } from "./student";

export type Fit = {
  slope: number;
  intercept: number;
  /** Share of the variance of y explained (0..1). */
  r2: number;
  n: number;
  /** Standard error of the slope. */
  se: number;
  /** Two-sided p-value of "slope = 0". */
  p: number;
};

/**
 * Simple regression of y on x; null with fewer than 3 points or constant x. When y never changes the line explains
 * nothing and has no direction: slope 0, r2 0, p 1.
 */
export function ols(x: number[], y: number[]): Fit | null {
  const n = Math.min(x.length, y.length);
  if (n < 3) return null;
  const mx = mean(x.slice(0, n));
  const my = mean(y.slice(0, n));
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (x[i]! - mx) ** 2;
    sxy += (x[i]! - mx) * (y[i]! - my);
    syy += (y[i]! - my) ** 2;
  }
  if (sxx === 0) return null;
  if (flat(y.slice(0, n))) return { slope: 0, intercept: my, r2: 0, n, se: 0, p: 1 };
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const sse = Math.max(0, syy - slope * sxy);
  const r2 = 1 - sse / syy;
  const se = Math.sqrt(sse / (n - 2) / sxx);
  const p = se === 0 ? 0 : tPValue(slope / se, n - 2);
  return { slope, intercept, r2, n, se, p };
}

export type Trend = {
  /** `log`: fitted on log(y), growth is a rate per period; `linear`: growth is a difference per period. */
  kind: "log" | "linear";
  /** Per period: a rate (0.004 = 0.4%) for `log`, units of y for `linear`. */
  perPeriod: number;
  /** Per `m` periods (a year): compounded for `log`. */
  perYear: number;
  /** Share of the swings that the line explains (0..1); the season is not part of it. */
  r2: number;
  /** Two-sided p-value of "no direction"; values may carry on from one period to the next (direction.ts). */
  p: number;
  /** How much of a deviation the next period was taken to keep, 0 to 1. */
  carryOver: number;
  /** The line at every period of the input, also one without a value. */
  fitted: number[];
};

/**
 * Trend over time; null is a period without a value and keeps its place. Least squares with the season taken out (from two whole years on), so a series that ends in its
 * high season does not seem to grow. Levels that are all positive are fitted on a log scale, so the pace is an average
 * growth rate; rates, balances and anything that can be zero or negative get a straight line.
 */
export function trend(y: (number | null)[], m: number, asLevel: boolean): Trend | null {
  const at = y.flatMap((v, t) => (v === null ? [] : [t]));
  const known = at.map((t) => y[t]!);
  if (known.length < 3) return null;
  const log = asLevel && known.every((v) => v > 0);
  const v = log ? known.map((x) => Math.log(x)) : known;
  const still = flat(known);
  const slope = still ? 0 : solve(table(at, m), v).b[0]!;
  const [middle, centre] = [mean(v), mean(at)];
  const line = y.map((_, t) => middle + slope * (t - centre));
  const off = (from: number[]) => v.reduce((s, x, i) => s + (x - from[i]!) ** 2, 0);
  const r2 = still ? 0 : Math.max(0, 1 - off(at.map((t) => line[t]!)) / off(v.map(() => middle)));
  const d = still ? { slope: 0, p: 1, carryOver: 1 } : direction(log ? y.map((x) => (x === null ? null : Math.log(x))) : y, m);
  // The two ways to draw the line disagree on up or down: nothing can be told.
  const p = slope * d.slope < 0 ? 1 : d.p;
  const fitted = log ? line.map(Math.exp) : line;
  return log
    ? { kind: "log", perPeriod: Math.exp(slope) - 1, perYear: Math.exp(slope * m) - 1, r2, p, carryOver: d.carryOver, fitted }
    : { kind: "linear", perPeriod: slope, perYear: slope * m, r2, p, carryOver: d.carryOver, fitted };
}
