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

/** Change against `lag` periods earlier: in per cent (`pct`) or as a difference. The first `lag` values are null. */
export function change(xs: number[], lag: number, pct: boolean): (number | null)[] {
  return xs.map((x, i) => {
    const b = xs[i - lag];
    if (b === undefined) return null;
    if (!pct) return x - b;
    return b === 0 ? null : ((x - b) / Math.abs(b)) * 100;
  });
}
