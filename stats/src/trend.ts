// Least squares: a line through points, and the trend of a series over time.

import { mean } from "./basics";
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

/** Simple regression of y on x; null with fewer than 3 points or constant x. */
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
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const sse = Math.max(0, syy - slope * sxy);
  const r2 = syy === 0 ? 1 : 1 - sse / syy;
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
  r2: number;
  p: number;
  /** Fitted values, same length as the input. */
  fitted: number[];
};

/**
 * Trend over time by least squares. Levels that are all positive are fitted on a log scale, so the result is an
 * average growth rate; rates, balances and anything that can be zero or negative get a straight line.
 */
export function trend(y: number[], m: number, asLevel: boolean): Trend | null {
  const t = y.map((_, i) => i);
  const log = asLevel && y.every((v) => v > 0);
  const f = ols(t, log ? y.map((v) => Math.log(v)) : y);
  if (!f) return null;
  const fitted = t.map((i) => (log ? Math.exp(f.intercept + f.slope * i) : f.intercept + f.slope * i));
  return log
    ? { kind: "log", perPeriod: Math.exp(f.slope) - 1, perYear: Math.exp(f.slope * m) - 1, r2: f.r2, p: f.p, fitted }
    : { kind: "linear", perPeriod: f.slope, perYear: f.slope * m, r2: f.r2, p: f.p, fitted };
}
