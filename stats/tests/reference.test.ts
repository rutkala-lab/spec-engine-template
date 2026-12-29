import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { betaConvergence, correlation, decompose, dispersion, forecast, ols, quantile, sd, tPValue } from "../src/index";
import { direction } from "../src/direction";
import { rounds } from "../src/stl";
import { PANEL, SERIES } from "./series";

// The same questions answered by SciPy and statsmodels (reference.py wrote the file): two programs that share no code
// with this one.
type Line = { slope: number; intercept: number; r2: number; se: number; p: number };
type Smoothing = { mean: number[]; sd: number[]; sigma: number };
type One = {
  sd: number;
  quantiles: number[];
  line: Line;
  log?: Line;
  season?: { seasonal: number[]; trend: number[]; strength: number };
  stl?: { trend: number[]; seasonal: number[]; weights: number[] };
  smoothing: Smoothing | null;
};
type Reference = {
  t: [number, number, number][];
  series: Record<string, One>;
  pairs: { a: string; b: string; r: number }[];
  regions: { variation: number[]; spread: number[]; line: Line };
};

const names = Object.keys(SERIES).filter((n) => n !== "too short" && n !== "flat");
const smoothed = names.filter((n) => forecast(SERIES[n]!.y, SERIES[n]!.m, 3)?.forecast.method === "smoothing");
const pairs = [
  ["monthly, a wage", "monthly, trend and season"],
  ["monthly, a walk", "monthly, season only"],
  ["quarterly, a balance around zero", "quarterly, a falling rate"],
  ["yearly, a walk", "yearly, growth"],
];
if (process.env.WRITE_INPUTS) {
  const series = Object.fromEntries(names.map((n) => [n, SERIES[n]]));
  writeFileSync(join(import.meta.dirname, "inputs.json"), JSON.stringify({ series, smoothed, pairs, panel: PANEL }));
}
const ref = JSON.parse(readFileSync(join(import.meta.dirname, "reference.json"), "utf8")) as Reference;

/** Equal within one part in a hundred million; p-values, worked out by a series, within one in a million. */
function same(got: number, want: number, what: string, part = 1e-8) {
  expect(Math.abs(got - want), `${what}: ${got}, reference ${want}`).toBeLessThanOrEqual(part * Math.max(Math.abs(want), 1e-3));
}
const sameAll = (got: number[], want: number[], what: string) => {
  expect(got.length, what).toBe(want.length);
  got.forEach((v, i) => same(v, want[i]!, `${what} ${i}`));
};
function sameLine(x: number[], y: number[], want: Line, what: string) {
  const f = ols(x, y)!;
  for (const k of ["slope", "intercept", "r2", "se"] as const) same(f[k], want[k], `${what} ${k}`);
  same(f.p, want.p, `${what} p`, 1e-6);
}

describe("SciPy and statsmodels give the same", () => {
  it("p-values of Student's t", () => {
    for (const [t, df, p] of ref.t) same(tPValue(t, df), p, `t ${t}, df ${df}`, 1e-6);
  });
  it.each(names)("%s: spread, quantiles, line, season", (name) => {
    const { y, m } = SERIES[name]!;
    const want = ref.series[name]!;
    const t = y.map((_, i) => i);
    same(sd(y), want.sd, "sd");
    sameAll(
      [0.1, 0.25, 0.5, 0.9].map((q) => quantile(y, q)),
      want.quantiles,
      "quantile",
    );
    sameLine(t, y, want.line, "line");
    if (want.log) sameLine(t, y.map(Math.log), want.log, "log line");
    if (want.season) {
      const d = decompose(y, m)!;
      sameAll(d.seasonal, want.season.seasonal, "seasonal");
      sameAll(
        d.trend.filter((v) => v !== null),
        want.season.trend,
        "trend",
      );
      same(d.strength, want.season.strength, "strength");
    }
  });
  it("STL, begun with equal weights as statsmodels does", () => {
    const with3 = names.filter((n) => ref.series[n]!.stl);
    expect(with3.length).toBeGreaterThanOrEqual(5);
    for (const name of with3) {
      const { y, m } = SERIES[name]!;
      const got = rounds(y, m, null, 1e-10);
      for (const k of ["trend", "seasonal", "weights"] as const) sameAll(got[k], ref.series[name]!.stl![k], `${name} ${k}`);
    }
  });
  it("forecasts by smoothing, with their spread", () => {
    expect(smoothed.length).toBeGreaterThanOrEqual(4);
    for (const name of smoothed) {
      const { y, m } = SERIES[name]!;
      const want = ref.series[name]!.smoothing!;
      const f = forecast(y, m, m === 1 ? 3 : m)!.forecast;
      expect(f.method, name).toBe("smoothing");
      sameAll(f.mean, want.mean, `${name} mean`);
      // The range is wider than the textbook one by the factor of RULES.md, section 4.
      const wider = 1 + ((0.7 * m + 2) / y.length) * Math.max(0, direction(y, m).carryOver) ** 2;
      sameAll(
        f.sd,
        want.sd.map((v) => v * wider),
        `${name} sd`,
      );
      same(f.sigma, want.sigma, `${name} sigma`);
    }
  });
  it("correlation (its p-value: cases.test.ts)", () => {
    for (const { a, b, r } of ref.pairs) {
      const c = correlation(SERIES[a]!.y, SERIES[b]!.y)!;
      same(c.r, r, `${a} / ${b} r`);
    }
  });
  it("spread of regions and their growth", () => {
    sameAll(dispersion(PANEL), ref.regions.variation, "variation");
    sameAll(dispersion(PANEL, true), ref.regions.spread, "spread");
    const b = betaConvergence(
      PANEL.map((u) => u[0]!),
      PANEL.map((u) => u.at(-1)!),
      10,
    )!;
    same(b.beta, ref.regions.line.slope, "beta");
    same(b.p, ref.regions.line.p, "p", 1e-6);
    // By the definition of the half-life: after it, half of the gap in logarithms is left.
    const speed = Math.LN2 / b.halfLife!;
    same((1 - Math.exp(-speed * 10)) / 10, -b.beta, "half-life");
  });
});
