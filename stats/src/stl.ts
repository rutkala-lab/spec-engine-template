// The season by a method that one odd value does not upset: STL in its robust form (Cleveland and others, 1990).

import { quantile } from "./basics";
import { loess } from "./loess";

export type Stl = {
  /** One number for each value; the three add up to the series. */
  trend: number[];
  seasonal: number[];
  residual: number[];
  /** How much each value counted: 1 fully, 0 not at all. */
  weights: number[];
  /** Strength of the season 0 to 1, as in `decompose`, but each value counts by its weight. */
  strength: number;
  /** The series without its season. */
  adjusted: number[];
};

const YEARS = 7;
const average = (x: number[], over: number) =>
  Array.from({ length: x.length - over + 1 }, (_, i) => x.slice(i, i + over).reduce((a, b) => a + b, 0) / over);
const odd = (x: number) => 2 * Math.floor(Math.ceil(x) / 2) + 1;
const middle = (x: number[]) => quantile(x, 0.5);

/** The further a value lies from what was expected, the less it counts; from six times the usual miss on, nothing. */
function weigh(off: number[], small: number): number[] {
  const limit = Math.max(6 * middle(off), small);
  return off.map((r) => (r <= 0.001 * limit ? 1 : r <= 0.999 * limit ? (1 - (r / limit) ** 2) ** 2 : 0));
}

/**
 * First weights, from medians only: the middle of the year around a value, the usual growth and the middle of each
 * month. Without them one odd value among three or four years pulls the first round so far that its month never recovers.
 */
function start(y: number[], m: number, small: number): number[] {
  const n = y.length;
  const growth = middle(y.slice(m).map((v, i) => v - y[i]!)) / m;
  const rest = y.map((v, i) => {
    const from = Math.max(0, Math.min(n - m, i - Math.floor(m / 2)));
    return v - middle(y.slice(from, from + m)) - growth * (i - from - (m - 1) / 2);
  });
  const month = Array.from({ length: m }, (_, j) => middle(rest.filter((_, i) => i % m === j)));
  return weigh(
    rest.map((v, i) => Math.abs(v - month[i % m]!)),
    small,
  );
}

/** STL itself: 15 rounds of new weights, two passes in each. `counts`: the weights to begin with (null: all count). */
export function rounds(y: number[], m: number, counts: number[] | null, small: number) {
  const n = y.length;
  const begun = counts !== null;
  let trend: number[] = new Array<number>(n).fill(0);
  let seasonal: number[] = [];
  for (let round = 0; round <= 15; round++) {
    if (round > 0)
      counts = weigh(
        y.map((v, i) => Math.abs(v - trend[i]! - seasonal[i]!)),
        small,
      );
    for (let pass = 0; pass < 2; pass++) {
      const cycle = new Array<number>(n + 2 * m);
      for (let j = 0; j < m; j++) {
        const places = Array.from({ length: Math.ceil((n - j) / m) }, (_, k) => j + k * m);
        const own = places.map((i) => y[i]! - trend[i]!);
        // A mean of the years near by, not a line through them: with three or four years a line fits any noise.
        const smooth = loess(own, YEARS, counts && places.map((i) => counts![i]!), {
          ends: true,
          sloped: false,
          without: begun ? middle(own) : null,
        });
        smooth.forEach((v, k) => (cycle[j + k * m] = v));
      }
      const low = loess(average(average(average(cycle, m), m), 3), odd(m));
      seasonal = y.map((_, i) => cycle[i + m]! - low[i]!);
      trend = loess(
        y.map((v, i) => v - seasonal[i]!),
        odd((1.5 * m) / (1 - 1.5 / YEARS)),
        counts,
      );
    }
  }
  return { trend, seasonal, weights: counts! };
}

/** Season, trend and rest of a series with m periods in a year; null under three whole years or without a season. */
export function stl(y: number[], m: number): Stl | null {
  if (m < 2 || y.length < 3 * m) return null;
  const still = 1e-10 * Math.max(...y.map(Math.abs));
  // A miss below a hundredth of the usual spread is never odd; without this a series without noise loses good values.
  const small = Math.max(still, 0.01 * (quantile(y, 0.75) - quantile(y, 0.25)));
  const { trend, seasonal, weights } = rounds(y, m, start(y, m, small), small);
  const residual = y.map((v, i) => v - trend[i]! - seasonal[i]!);
  const all = weights.reduce((a, b) => a + b, 0);
  const spread = (x: number[]) => {
    const centre = x.reduce((s, v, i) => s + weights[i]! * v, 0) / all;
    return x.reduce((s, v, i) => s + weights[i]! * (v - centre) ** 2, 0) / all;
  };
  const around = spread(y.map((v, i) => v - trend[i]!));
  const strength = Math.sqrt(around) <= still ? 0 : Math.max(0, 1 - spread(residual) / around);
  return { trend, seasonal, residual, weights, strength, adjusted: y.map((v, i) => v - seasonal[i]!) };
}
