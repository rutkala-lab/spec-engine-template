// Basic measures of a list of numbers.

export const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Sample variance (n − 1). */
export function variance(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1);
}

export const sd = (xs: number[]): number => Math.sqrt(variance(xs));

/** Linear-interpolated quantile, q in 0..1. */
export function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

/**
 * All values equal, but for the last digits that a computer rounds. Such a series has no direction, no season and no
 * link with another one.
 */
export function flat(xs: number[]): boolean {
  if (!xs.length) return true;
  let [lo, hi] = [Infinity, -Infinity];
  for (const x of xs) [lo, hi] = [Math.min(lo, x), Math.max(hi, x)];
  return hi - lo <= 1e-10 * Math.max(Math.abs(lo), Math.abs(hi));
}

/**
 * Change against `lag` periods earlier: in per cent (`pct`) or as a difference. Null for the first `lag` periods and
 * where either value is missing.
 */
export function change(xs: (number | null)[], lag: number, pct: boolean): (number | null)[] {
  return xs.map((x, i) => {
    const b = xs[i - lag];
    if (x === null || b === undefined || b === null) return null;
    if (!pct) return x - b;
    return b === 0 ? null : ((x - b) / Math.abs(b)) * 100;
  });
}

/**
 * A series made ready to be compared with another one (RULES.md, section 3, step 1). The numbers alone don't show what
 * they are, so the caller says it. "level": an amount, such as wages or people, becomes its change against a year ago in
 * per cent. "rate": a share or a rate, such as unemployment, or an amount that can be below zero, becomes the
 * difference. "change": already a change against a year ago, such as inflation or GDP growth, stays as it is.
 */
export function comparable(xs: (number | null)[], m: number, kind: "level" | "rate" | "change"): (number | null)[] {
  return kind === "change" ? [...xs] : change(xs, m, kind === "level");
}
