// Do regions or countries grow closer.

import { mean } from "./basics";
import { ols } from "./trend";

/** Coefficient of variation (sd / mean) of each period's cross-section; `absolute` gives the sd itself (rates). */
export function dispersion(panel: number[][], absolute = false): number[] {
  // panel[unit][period]
  const periods = Math.min(...panel.map((u) => u.length));
  return Array.from({ length: periods }, (_, t) => {
    const xs = panel.map((u) => u[t]!);
    const s = Math.sqrt(xs.reduce((a, x) => a + (x - mean(xs)) ** 2, 0) / xs.length);
    return absolute ? s : s / mean(xs);
  });
}

export type BetaConvergence = {
  /** Slope of average growth on log initial level; negative = poorer units grow faster. */
  beta: number;
  p: number;
  r2: number;
  /** Years to halve a gap at this speed; null when not converging. */
  halfLife: number | null;
  /** Per unit: log initial level and average yearly growth in per cent. */
  points: { initial: number; growth: number }[];
};

/** Beta convergence: average yearly growth of each unit against its starting level (positive levels only). */
export function betaConvergence(first: number[], last: number[], years: number): BetaConvergence | null {
  if (years <= 0 || first.some((v) => v <= 0) || last.some((v) => v <= 0)) return null;
  const x = first.map((v) => Math.log(v));
  const g = first.map((v, i) => Math.log(last[i]! / v) / years);
  const f = ols(x, g);
  if (!f) return null;
  return {
    beta: f.slope,
    p: f.p,
    r2: f.r2,
    // Speed λ from β = −(1 − e^(−λT)) / T; half-life = ln 2 / λ.
    halfLife: f.slope < 0 && 1 + f.slope * years > 0 ? Math.log(2) / (-Math.log(1 + f.slope * years) / years) : null,
    points: first.map((v, i) => ({ initial: v, growth: (Math.exp(g[i]!) - 1) * 100 })),
  };
}
