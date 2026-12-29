// How sure the direction of a series is, when each value may carry on from the one before (rule in ../RULES.md).

import { mean } from "./basics";
import { tPValue } from "./student";

/** Least squares of y on the columns of rows, by the normal equations: coefficients, residuals, (X'X)⁻¹ at [0][0]. */
function solve(rows: number[][], y: number[]) {
  const k = rows[0]!.length;
  // [X'X | X'y | first unit vector]
  const a = Array.from({ length: k }, (_, i) => [
    ...Array.from({ length: k }, (_, j) => rows.reduce((s, r) => s + r[i]! * r[j]!, 0)),
    rows.reduce((s, r, t) => s + r[i]! * y[t]!, 0),
    i === 0 ? 1 : 0,
  ]);
  for (let c = 0; c < k; c++) {
    let best = c;
    for (let i = c + 1; i < k; i++) if (Math.abs(a[i]![c]!) > Math.abs(a[best]![c]!)) best = i;
    [a[c], a[best]] = [a[best]!, a[c]!];
    for (let i = 0; i < k; i++) {
      if (i === c) continue;
      const f = a[i]![c]! / a[c]![c]!;
      for (let j = c; j < k + 2; j++) a[i]![j]! -= f * a[c]![j]!;
    }
  }
  const b = a.map((r, i) => r[k]! / r[i]!);
  return { b, inverse: a[0]![k + 1]! / a[0]![0]!, e: y.map((v, t) => v - rows[t]!.reduce((s, x, i) => s + x * b[i]!, 0)) };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const square = (xs: number[]) => sum(xs.map((x) => x * x));

export type Direction = {
  /** Change a period by this rule; it can differ a little from the least-squares line. */
  slope: number;
  /** Two-sided p-value of "no direction". */
  p: number;
  /** How much of a deviation the next period is taken to keep: 0 nothing, 1 all of it (a random walk). */
  carryOver: number;
};

/**
 * Direction of y with m periods in a year; the season is taken out when there are two whole years. Needs 3 values more
 * than it has to estimate, else p is 1.
 */
export function direction(y: number[], m: number): Direction {
  const n = y.length;
  const middle = (n - 1) / 2;
  const seasons = m > 1 && n >= 2 * m ? m - 1 : 0;
  const rows = y.map((_, t) => [t - middle, 1, ...Array.from({ length: seasons }, (_, j) => (t % m === j ? 1 : 0))]);
  const k = 2 + seasons;
  if (n < k + 3) return { slope: 0, p: 1, carryOver: 1 };
  const centre = mean(y);
  const v = y.map((x) => x - centre);

  // 1. How much is carried over: from the residuals, corrected for its known bias, then the upper end of its range.
  const { e } = solve(rows, v);
  const before = square(e.slice(0, -1));
  const seen = before === 0 ? 1 : sum(e.slice(1).map((x, t) => x * e[t]!)) / before;
  const likely = Math.max(-0.99, Math.min(1, (n * seen + 2) / (n - 4)));
  const upper = likely + 2 * Math.sqrt((1 - likely * likely) / n);
  const carryOver = n < 15 || upper > 1 - (1 + 12 / n) / Math.sqrt(n) ? 1 : upper;

  // 2. The slope and its error, once the part carried over is taken out of every value.
  const carried = (now: number, was: number) => now - carryOver * was;
  const rows2 = rows.slice(1).map((r, t) => r.map((x, i) => carried(x, rows[t]![i]!)));
  const v2 = v.slice(1).map((x, t) => carried(x, v[t]!));
  let widen = 1;
  let fit: ReturnType<typeof solve>;
  if (carryOver === 1) {
    fit = solve(
      rows2.map((r) => r.filter((_, i) => i !== 1)),
      v2,
    );
    // Growth that carries on makes the error larger (Newey and West).
    const count = n - 1;
    const all = square(fit.e);
    let reach = 1;
    while (reach ** 3 < count) reach++;
    let more = 0;
    for (let j = 1; j <= reach && all > 0; j++) more += (1 - j / (reach + 1)) * (sum(fit.e.slice(j).map((x, t) => x * fit.e[t]!)) / all);
    widen = Math.max(1, 1 + 2 * more);
  } else {
    const first = Math.sqrt(1 - carryOver ** 2);
    fit = solve([rows[0]!.map((x) => x * first), ...rows2], [v[0]! * first, ...v2]);
  }
  const free = fit.e.length - fit.b.length;
  const error = Math.sqrt((square(fit.e) / free) * fit.inverse * widen);
  const slope = fit.b[0]!;
  return { slope, p: slope === 0 ? 1 : tPValue(slope / error, free), carryOver };
}
