import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { change, correlation, crossCorrelation, decompose, trend, type Correlation } from "../src/index";

// The cases of RULES.md, with answers by cases/make.py. Every product that follows the rules passes the same ones.
type Series = (number | null)[];
type Cases = {
  correlation: { name: string; a: Series; b: Series; expect: Correlation | null }[];
  crossCorrelation: { name: string; a: Series; b: Series; maxLag: number; expect: ({ lag: number } & Correlation)[] }[];
  trend: {
    name: string;
    y: number[];
    m: number;
    asLevel: boolean;
    expect: { kind: string; perYear: number; r2: number; p: number; carryOver: number };
  }[];
  seasonStrength: { name: string; y: number[]; m: number; expect: number }[];
};
const read = (f: string) => readFileSync(join(import.meta.dirname, "../cases", f), "utf8");
const cases = JSON.parse(read("cases.json")) as Cases;
const near = (v: number) => expect.closeTo(v, 7) as number;
const link = (c: Correlation) => ({ r: near(c.r), n: c.n, independent: near(c.independent), p: near(c.p) });

describe("the cases of the rules", () => {
  it.each(cases.correlation)("correlation: $name", ({ a, b, expect: want }) => {
    expect(correlation(a, b)).toEqual(want && link(want));
  });
  it.each(cases.crossCorrelation)("shifts: $name", ({ a, b, maxLag, expect: want }) => {
    expect(crossCorrelation(a, b, maxLag)).toEqual(want.map((c) => ({ lag: c.lag, ...link(c) })));
  });
  it.each(cases.trend)("trend: $name", ({ y, m, asLevel, expect: want }) => {
    expect(trend(y, m, asLevel)).toMatchObject({
      kind: want.kind,
      perYear: near(want.perYear),
      r2: near(want.r2),
      p: near(want.p),
      carryOver: near(want.carryOver),
    });
  });
  it.each(cases.seasonStrength)("season: $name", ({ y, m, expect: want }) => {
    expect(decompose(y, m)!.strength).toBeCloseTo(want, 7);
  });
  it("200 unrelated pairs: about one in twenty looks linked, not every second", () => {
    const lines = (f: string) =>
      read(f)
        .trim()
        .split("\n")
        .map((l) => l.split(",").map(Number));
    const rows = lines("unrelated-monthly.csv");
    const want = lines("unrelated-monthly.expected.csv").slice(1);
    expect(rows.length).toBe(2 * want.length);
    const found = want.map(([pair, r, independent, p]) => {
      const c = correlation(change(rows[2 * pair! - 2]!, 12, false), change(rows[2 * pair! - 1]!, 12, false))!;
      expect(c, `pair ${pair}`).toEqual(link({ r: r!, n: 108, independent: independent!, p: p! }));
      return c.p;
    });
    expect(found.filter((p) => p < 0.05).length).toBeLessThanOrEqual(0.08 * want.length);
    expect(want.filter((w) => w[4]! < 0.05).length).toBeGreaterThanOrEqual(0.4 * want.length);
  });
});
