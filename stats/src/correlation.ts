// Do two series move together.

import { flat, mean } from "./basics";
import { tPValue } from "./student";

export type Correlation = {
  r: number;
  /** Pairs where both values exist. */
  n: number;
  /** How many independent pairs they are worth, at most n: neighbours that resemble each other count for less. */
  independent: number;
  /** Two-sided p-value of "no link", from the independent pairs. */
  p: number;
};

/**
 * Bartlett's correction (rule in ../RULES.md): n / (1 + 2 Σ w(k) · ra(k) · rb(k)) over every shift k, where ra and rb
 * say how much each series resembles itself k periods later, and w(k) is the share of pairs that have a pair k later.
 * da and db: distances from the mean, null where there is no pair.
 */
function independentPairs(da: (number | null)[], db: (number | null)[], n: number, saa: number, sbb: number): number {
  let sum = 0;
  for (let k = 1; k < da.length; k++) {
    let [a, b, couples] = [0, 0, 0];
    for (let i = 0; i + k < da.length; i++) {
      const [a0, a1, b0, b1] = [da[i], da[i + k], db[i], db[i + k]];
      if (typeof a0 !== "number" || typeof a1 !== "number" || typeof b0 !== "number" || typeof b1 !== "number") continue;
      a += a0 * a1;
      b += b0 * b1;
      couples++;
    }
    sum += (couples / n) * (a / saa) * (b / sbb);
  }
  const share = 1 + 2 * sum;
  return share > 1 ? n / share : n;
}

/**
 * Pearson correlation of the pairs where both values exist; null with fewer than 4 pairs or a series that does not
 * change. The place in the list is the time, so keep a period without a value as null.
 */
export function correlation(a: (number | null)[], b: (number | null)[]): Correlation | null {
  const at: number[] = [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (typeof a[i] === "number" && typeof b[i] === "number") at.push(i);
  const n = at.length;
  if (n < 4) return null;
  const xs = at.map((i) => a[i]!);
  const ys = at.map((i) => b[i]!);
  if (flat(xs) || flat(ys)) return null;
  const mx = mean(xs);
  const my = mean(ys);
  const da = Array<number | null>(at.at(-1)! + 1).fill(null);
  const db = [...da];
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  at.forEach((place, i) => {
    const dx = (da[place] = xs[i]! - mx);
    const dy = (db[place] = ys[i]! - my);
    sxy += dx * dy;
    sxx += dx ** 2;
    syy += dy ** 2;
  });
  const r = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
  const independent = independentPairs(da, db, n, sxx, syy);
  const t = Math.abs(r) === 1 ? Infinity : r * Math.sqrt((independent - 2) / (1 - r * r));
  return { r, n, independent, p: independent <= 2 ? 1 : tPValue(t, independent - 2) };
}

/**
 * Correlation of a with b shifted: lag k > 0 pairs a at t with b at t + k (a leads b by k periods), k < 0 the
 * reverse. Lags from −maxLag to +maxLag. The strongest of many lags is often strong by chance: before you name one,
 * multiply its p by the number of lags.
 */
export function crossCorrelation(a: (number | null)[], b: (number | null)[], maxLag: number): ({ lag: number } & Correlation)[] {
  const out: ({ lag: number } & Correlation)[] = [];
  for (let k = -maxLag; k <= maxLag; k++) {
    const shifted = a.map((_, i) => b[i + k] ?? null);
    const c = correlation(a, shifted);
    if (c) out.push({ lag: k, ...c });
  }
  return out;
}
