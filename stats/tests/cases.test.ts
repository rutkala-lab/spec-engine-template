import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { change, comparable, correlation, crossCorrelation, decompose, forecast, trend, type Correlation } from "../src/index";

// The cases of RULES.md, with answers by cases/make.py. Every product that follows the rules passes the same ones.
type Series = (number | null)[];
type Ahead = {
  method: string;
  mean: number[];
  sd: number[];
  low: number[];
  high: number[];
  mae: { smoothing: number | null; naive: number | null };
};
type Cases = {
  comparable: { name: string; y: Series; m: number; kind: "level" | "rate" | "change"; expect: Series }[];
  correlation: { name: string; a: Series; b: Series; expect: Correlation | null }[];
  crossCorrelation: {
    name: string;
    a: Series;
    b: Series;
    maxLag: number;
    leads: number | null;
    expect: ({ lag: number } & Correlation)[];
  }[];
  forecast: { name: string; y: number[]; m: number; h: number; min?: number; max?: number; expect: Ahead | null }[];
  trend: {
    name: string;
    y: Series;
    m: number;
    asLevel: boolean;
    expect: { kind: string; perPeriod: number; perYear: number; r2: number; p: number; carryOver: number };
  }[];
  seasonStrength: { name: string; y: number[]; m: number; expect: number }[];
};
const read = (f: string) => readFileSync(join(import.meta.dirname, "../cases", f), "utf8");
const cases = JSON.parse(read("cases.json")) as Cases;
const near = (v: number) => expect.closeTo(v, 7) as number;
const link = (c: Correlation) => ({
  r: near(c.r),
  n: c.n,
  independent: near(c.independent),
  p: near(c.p),
  steps: c.steps && { r: near(c.steps.r), independent: near(c.steps.independent), p: near(c.steps.p) },
});

describe("the cases of the rules", () => {
  it.each(cases.comparable)("made ready to compare: $name", ({ y, m, kind, expect: want }) => {
    expect(comparable(y, m, kind)).toEqual(want.map((v) => v && near(v)));
  });
  it.each(cases.correlation)("correlation: $name", ({ a, b, expect: want }) => {
    expect(correlation(a, b)).toEqual(want && link(want));
  });
  it.each(cases.crossCorrelation)("shifts: $name", ({ a, b, maxLag, leads, expect: want }) => {
    const all = crossCorrelation(a, b, maxLag);
    expect(all).toEqual(want.map((c) => ({ lag: c.lag, ...link(c) })));
    const best = all.reduce((x, y) => (Math.abs(y.r) > Math.abs(x.r) ? y : x));
    expect(best.lag && best.n >= 15 && best.p * all.length < 0.05 ? best.lag : null).toBe(leads);
  });
  it.each(cases.trend)("trend: $name", ({ y, m, asLevel, expect: want }) => {
    expect(trend(y, m, asLevel)).toMatchObject({
      kind: want.kind,
      perPeriod: near(want.perPeriod),
      perYear: near(want.perYear),
      r2: near(want.r2),
      p: near(want.p),
      carryOver: near(want.carryOver),
    });
  });
  it.each(cases.forecast)("forecast: $name", ({ y, m, h, min, max, expect: want }) => {
    const got = forecast(y, m, h, { min, max });
    if (!want) return expect(got).toBeNull();
    const all = (v: number[]) => v.map((x) => expect.closeTo(x, 6) as number);
    expect(got!.forecast).toMatchObject({
      method: want.method,
      mean: all(want.mean),
      sd: all(want.sd),
      low: all(want.low),
      high: all(want.high),
    });
    const { smoothing, naive } = want.mae;
    expect(got!.backtest.mae).toEqual({ smoothing: smoothing && expect.closeTo(smoothing, 6), naive: naive && expect.closeTo(naive, 6) });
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
    const found = want.map(([pair, r, independent, p, steps]) => {
      const c = correlation(change(rows[2 * pair! - 2]!, 12, false), change(rows[2 * pair! - 1]!, 12, false))!;
      expect(c, `pair ${pair}`).toMatchObject({
        r: near(r!),
        n: 108,
        independent: near(independent!),
        p: near(p!),
        steps: { p: near(steps!) },
      });
      return c.p;
    });
    expect(found.filter((p) => p < 0.05).length).toBeLessThanOrEqual(0.08 * want.length);
    expect(want.filter((w) => w[5]! < 0.05).length).toBeGreaterThanOrEqual(0.4 * want.length);
  });
});
