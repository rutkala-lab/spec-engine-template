/**
 * How many issues go live at once, by one rule for what stores nothing and for what needs the stored tables (issue 236,
 * 31 Dec 2026): a red group halves the size, every green group doubles it. Before, the first was back at full size after
 * each fault and the second stayed small for good.
 *
 * While the fault of a red group is looked for, only its own issues are taken, half of them each time. That one of them is
 * wrong is known, so a green half does not make the next group larger.
 */
export class Size {
  private among: Set<number> | undefined;

  /** `now`: how many go together. `most`: the size never grows over it. */
  constructor(private now: number, private readonly most: number) {}

  /** Is the fault of a red group looked for? */
  get looking(): boolean { return this.among !== undefined; }

  /** With how many a job that knows nothing of this one should go on. */
  get next(): number { return this.among?.size ? Math.ceil(this.among.size / 2) : this.now; }

  /** The first group of these units, which stand in an order in which each only needs what is before it. A unit is never cut. */
  choose<T extends { issue: number }>(units: T[][], needs: (issue: number) => number[]): T[][] {
    const has = new Set(units.flat().map((x) => x.issue));
    const known = units.filter((unit) => unit.some((x) => this.among?.has(x.issue)));
    const inside = new Set(known.flat().map((x) => x.issue));
    // The search ends when nothing of it is left, or when something new stands before it.
    if (!known.length || [...inside].some((n) => needs(n).some((x) => has.has(x) && !inside.has(x)))) this.among = undefined;
    const from = this.among ? known : units;
    const room = this.among ? Math.ceil(inside.size / 2) : this.now;
    const taken: T[][] = [];
    let count = 0;
    for (const unit of from) {
      if (count && count + unit.length > room) break;
      taken.push(unit);
      count += unit.length;
    }
    return taken;
  }

  /** This group is red, and nobody in it could be blamed yet. */
  red(issues: number[]): void {
    if (!this.among) this.now = Math.max(1, Math.ceil(issues.length / 2));
    this.among = new Set(issues);
  }

  /** This one is asked again alone before it is blamed. */
  again(issues: number[]): void { this.among = new Set(issues); }

  /** The issue that broke the group is found and goes back. */
  found(): void { this.among = undefined; }

  green(issues: number[]): void {
    if (!this.among) {
      this.now = Math.min(this.most, this.now * 2);
      return;
    }
    for (const n of issues) this.among.delete(n);
    if (!this.among.size) this.among = undefined;
  }
}
