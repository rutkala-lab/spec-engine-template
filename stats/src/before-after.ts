// What happened after a date, against the forecast from the time before it.

import { mean } from "./basics";
import { forecast } from "./forecast";

export type BeforeAfter = {
  /** For each value after the date: the forecast and its 80% range. */
  expected: number[];
  low: number[];
  high: number[];
  /** Mean of value minus expected. */
  difference: number;
  /** How many values lie above and below the range. */
  above: number;
  below: number;
};

/** `at`: the place of the first value after the date. Null under three whole years (yearly: 8) before or 3 values after. */
export function beforeAfter(y: number[], m: number, at: number): BeforeAfter | null {
  const after = y.slice(at);
  if (at < 3 * m || after.length < 3) return null;
  const f = forecast(y.slice(0, at), m, after.length)?.forecast;
  if (!f) return null;
  const low = f.mean.map((v, i) => v - 1.2816 * f.sd[i]!);
  const high = f.mean.map((v, i) => v + 1.2816 * f.sd[i]!);
  // A series without any swing has a range without width; a rounded last digit is not outside it.
  const still = 1e-10 * Math.max(...y.map(Math.abs));
  return {
    expected: f.mean,
    low,
    high,
    difference: mean(after.map((v, i) => v - f.mean[i]!)),
    above: after.filter((v, i) => v > high[i]! + still).length,
    below: after.filter((v, i) => v < low[i]! - still).length,
  };
}
