/**
 * Issues that only pass together are tested and brought live as one (issue 232). The later one names the earlier one in the
 * backlog (`lands_with`), and the line reads it both ways: neither goes without the other.
 */

/** With whom one goes live directly, read from both sides. */
export function partnersOf<T>(all: Iterable<readonly [T, readonly T[]]>): (one: T) => T[] {
  const with_ = new Map<T, Set<T>>();
  const add = (a: T, b: T) => void with_.set(a, (with_.get(a) ?? new Set<T>()).add(b));
  for (const [one, others] of all) for (const other of others) if (other !== one) { add(one, other); add(other, one); }
  return (one) => [...(with_.get(one) ?? [])];
}

/** The one itself and everybody who goes live with it, also behind others. */
export function knotOf<T>(one: T, partners: (one: T) => T[], found = new Set([one])): Set<T> {
  for (const x of partners(one)) if (!found.has(x)) knotOf(x, partners, found.add(x));
  return found;
}

/** Issues of a group in an order in which each one only needs what stands before it. A knot of issues that need each other stays together. */
export function units<T extends { issue: number }>(commits: T[], needs: (issue: number) => number[]): T[][] {
  const at = new Map(commits.map((c) => [c.issue, c]));
  const order = new Map(commits.map((c, i) => [c.issue, i]));
  const reach = (from: number): Set<number> => {
    const seen = new Set<number>();
    const open = [from];
    for (let n = open.pop(); n !== undefined; n = open.pop()) for (const x of needs(n)) if (at.has(x) && !seen.has(x)) { seen.add(x); open.push(x); }
    return seen;
  };
  const all = new Map(commits.map((c) => [c.issue, reach(c.issue)]));
  const out: T[][] = [];
  const placed = new Set<number>();
  // Whoever needs less stands earlier; those that need each other reach the same set.
  for (const c of [...commits].sort((a, b) => all.get(a.issue)!.size - all.get(b.issue)!.size || order.get(a.issue)! - order.get(b.issue)!)) {
    if (placed.has(c.issue)) continue;
    const knot = commits.filter((x) => x.issue === c.issue || (all.get(c.issue)!.has(x.issue) && all.get(x.issue)!.has(c.issue)));
    for (const x of knot) placed.add(x.issue);
    out.push(knot);
  }
  return out;
}
