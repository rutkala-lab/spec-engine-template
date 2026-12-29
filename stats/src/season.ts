// The season of a series (classical additive decomposition).

import { mean, variance } from "./basics";

export type Decomposition = {
  /** Centred moving average; null at both ends. */
  trend: (number | null)[];
  /** One effect per position in the season (length m), summing to zero. Position of observation i is i mod m. */
  seasonal: number[];
  residual: (number | null)[];
  /** Strength of seasonality 0..1: 1 − Var(residual) / Var(seasonal + residual). */
  strength: number;
  /** y minus the seasonal effect. */
  adjusted: number[];
};

/** Classical additive decomposition for a season of length m; null with fewer than two full seasons. */
export function decompose(y: number[], m: number): Decomposition | null {
  const n = y.length;
  if (m < 2 || n < 2 * m) return null;
  const half = Math.floor(m / 2);
  const tr: (number | null)[] = y.map((_, i) => {
    if (i < half || i >= n - half) return null;
    let s = 0;
    if (m % 2 === 0) {
      for (let k = -half; k <= half; k++) s += y[i + k]! * (k === -half || k === half ? 0.5 : 1);
      return s / m;
    }
    for (let k = -half; k <= half; k++) s += y[i + k]!;
    return s / m;
  });
  const sums = Array.from({ length: m }, () => ({ s: 0, c: 0 }));
  y.forEach((v, i) => {
    const t = tr[i];
    if (t === null || t === undefined) return;
    const b = sums[i % m]!;
    b.s += v - t;
    b.c += 1;
  });
  const raw = sums.map((b) => (b.c ? b.s / b.c : 0));
  const centre = mean(raw);
  const seasonal = raw.map((v) => v - centre);
  const residual = y.map((v, i) => (tr[i] === null ? null : v - tr[i]! - seasonal[i % m]!));
  const r = residual.filter((v): v is number => v !== null);
  const sr = y.flatMap((v, i) => (tr[i] === null ? [] : [v - tr[i]!]));
  const vsr = variance(sr);
  // What is left around the trend of a straight line is only rounding, and no season.
  const still = Math.sqrt(vsr) <= 1e-10 * Math.max(...y.map(Math.abs));
  const strength = still ? 0 : Math.max(0, Math.min(1, 1 - variance(r) / vsr));
  return { trend: tr, seasonal, residual, strength, adjusted: y.map((v, i) => v - seasonal[i % m]!) };
}
