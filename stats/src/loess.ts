// A line drawn through the neighbours of one place, near ones counting most (loess), as in the STL program of 1990.

/**
 * The smooth value at place `at` (1-based) from the values y at places left..right; null when all of them count for
 * nothing. `reach`: how many values a window holds; `counts`: how much each value counts, 0 to 1.
 */
function local(
  y: number[],
  reach: number,
  at: number,
  left: number,
  right: number,
  counts: number[] | null,
  sloped: boolean,
): number | null {
  const n = y.length;
  let h = Math.max(at - left, right - at);
  if (reach > n) h += Math.floor((reach - n) / 2);
  const w: number[] = [];
  let all = 0;
  for (let j = left; j <= right; j++) {
    const r = Math.abs(j - at);
    let v = r <= 0.001 * h ? 1 : r <= 0.999 * h ? (1 - (r / h) ** 3) ** 3 : 0;
    if (counts) v *= counts[j - 1]!;
    w.push(v);
    all += v;
  }
  if (all <= 0) return null;
  const share = w.map((v) => v / all);
  if (sloped && h > 0) {
    const centre = share.reduce((s, v, i) => s + v * (left + i), 0);
    const spread = share.reduce((s, v, i) => s + v * (left + i - centre) ** 2, 0);
    if (Math.sqrt(spread) > 0.001 * (n - 1)) share.forEach((v, i) => (share[i] = v * (((at - centre) / spread) * (left + i - centre) + 1)));
  }
  return share.reduce((s, v, i) => s + v * y[left + i - 1]!, 0);
}

/** The whole smooth curve; with `ends`, one place before the first and one after the last value as well.
 * `without`: what stands where no value near by counts (else the value itself). */
export function loess(
  y: number[],
  reach: number,
  counts: number[] | null = null,
  { ends = false, sloped = true, without = null as number | null } = {},
): number[] {
  const n = y.length;
  const out: number[] = [];
  let [left, right] = [1, Math.min(reach, n)];
  for (let at = 1; at <= n; at++) {
    if (at > Math.floor((reach + 1) / 2) && right < n) [left, right] = [left + 1, right + 1];
    out.push(local(y, reach, at, left, right, counts, sloped) ?? without ?? y[at - 1]!);
  }
  if (!ends) return out;
  const before = local(y, reach, 0, 1, Math.min(reach, n), counts, sloped) ?? without ?? out[0]!;
  const after = local(y, reach, n + 1, Math.max(1, n - reach + 1), n, counts, sloped) ?? without ?? out[n - 1]!;
  return [before, ...out, after];
}
