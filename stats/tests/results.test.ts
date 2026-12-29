import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as stats from "../src/index";
import { PANEL, SERIES } from "./series";

const file = join(import.meta.dirname, "results.json");
const src = join(import.meta.dirname, "../src");

/** Ten digits: enough to see a changed method, too few to see how one machine rounds a logarithm. */
const short = (_: string, v: unknown) =>
  typeof v === "number" ? (Number.isFinite(v) ? Number((Math.abs(v) < 1e-9 ? 0 : v).toPrecision(10)) : String(v)) : v;

function results(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const all = Object.entries(SERIES);
  for (const [name, { y, m }] of all) {
    out[`basics: ${name}`] = [stats.mean(y), stats.sd(y), stats.variance(y), [0, 0.1, 0.25, 0.5, 0.9, 1].map((q) => stats.quantile(y, q))];
    out[`change: ${name}`] = [stats.change(y, 1, true), stats.change(y, m, false)];
    // What a flat series gives is in "a flat series" below: rounding decides it.
    if (name !== "flat") out[`trend: ${name}`] = [stats.trend(y, m, true), stats.trend(y, m, false)];
    out[`season: ${name}`] = stats.decompose(y, m);
    out[`stl: ${name}`] = stats.stl(y, m);
    out[`forecast: ${name}`] = stats.forecast(y, m, m === 1 ? 3 : m);
  }
  for (const [a, sa] of all)
    for (const [b, sb] of all)
      if (a < b && sa.m === sb.m) {
        const [da, db] = [stats.change(sa.y, sa.m, false), stats.change(sb.y, sb.m, false)];
        out[`correlation: ${a} / ${b}`] = [stats.correlation(da, db), stats.crossCorrelation(da, db, Math.min(12, Math.max(2, sa.m)))];
      }
  out["spread of regions"] = [stats.dispersion(PANEL), stats.dispersion(PANEL, true)];
  out["regions grow closer"] = stats.betaConvergence(
    PANEL.map((u) => u[0]!),
    PANEL.map((u) => u.at(-1)!),
    10,
  );
  return JSON.parse(JSON.stringify(out, short)) as Record<string, unknown>;
}

describe("a change is seen", () => {
  it("gives the stored results; a wanted change: npm run results", () => {
    const now = results();
    if (process.env.UPDATE_RESULTS)
      writeFileSync(
        file,
        `{\n${Object.entries(now)
          .map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`)
          .join(",\n")}\n}\n`,
      );
    const stored = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const names = new Set([...Object.keys(stored), ...Object.keys(now)]);
    expect([...names].filter((k) => JSON.stringify(stored[k]) !== JSON.stringify(now[k]))).toEqual([]);
  });
});

describe("the shared part stays shared", () => {
  const files = readdirSync(src);
  const read = (f: string) => readFileSync(join(src, f), "utf8");
  it("names no product, needs no package, and no file is longer than 500 lines", () => {
    for (const f of files) {
      expect(read(f), f).not.toMatch(/zohelo|my-?house/i);
      for (const from of read(f).matchAll(/from "([^"]+)"/g)) expect(from[1], f).toMatch(/^\.\//);
      expect(read(f).split("\n").length, f).toBeLessThanOrEqual(500);
    }
  });
});
