// Do two series move together.

import { mean } from "./basics";
import { tPValue } from "./student";

export type Correlation = { r: number; n: number; p: number };

/** Pearson correlation of the pairs where both values exist; null with fewer than 4 pairs or a constant series. */
export function correlation(a: (number | null)[], b: (number | null)[]): Correlation | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (typeof x === "number" && typeof y === "number") {
      xs.push(x);
      ys.push(y);
    }
  }
  const n = xs.length;
  if (n < 4) return null;
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    syy += (ys[i]! - my) ** 2;
  }
  if (sxx === 0 || syy === 0) return null;
  const r = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
  const t = Math.abs(r) === 1 ? Infinity : r * Math.sqrt((n - 2) / (1 - r * r));
  return { r, n, p: tPValue(t, n - 2) };
}

/**
 * Correlation of a with b shifted: lag k > 0 pairs a at t with b at t + k (a leads b by k periods), k < 0 the
 * reverse. Lags from −maxLag to +maxLag.
 */
export function crossCorrelation(a: (number | null)[], b: (number | null)[], maxLag: number): { lag: number; r: number; n: number }[] {
  const out: { lag: number; r: number; n: number }[] = [];
  for (let k = -maxLag; k <= maxLag; k++) {
    const shifted = a.map((_, i) => b[i + k] ?? null);
    const c = correlation(a, shifted);
    if (c) out.push({ lag: k, r: c.r, n: c.n });
  }
  return out;
}
