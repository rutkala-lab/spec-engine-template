import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Chart, Legend, buildScene, legendItems, toTable, type ChartSample } from "../src/index";
import { CHART_SAMPLES, EXTRA_VARIANT_SAMPLES, VARIANT_SAMPLES } from "../src/samples";

const src = join(import.meta.dirname, "../src");
const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => /\.(tsx?|css)$/.test(f));
const read = (f: string) => readFileSync(join(src, f), "utf8");

describe("theme", () => {
  const css = read("theme.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const [light, dark] = css
    .split(':where([data-theme="dark"])')
    .map((b) => Object.fromEntries([...b.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!]))) as [
    Record<string, string>,
    Record<string, string>,
  ];

  it("gives every name the charts use, in light and in dark", () => {
    const used = new Set(
      files.filter((f) => f !== "theme.css").flatMap((f) => [...read(f).matchAll(/var\(--([\w-]+)\)/g)].map((m) => m[1]!)),
    );
    for (const i of [1, 2, 3, 4, 5]) used.add(`series-${i}`).add(`seq-${i}`);
    expect([...used].filter((n) => !(n in light))).toEqual([]);
    expect(Object.keys(light).filter((n) => !(n in dark) && !/^(font|radius)/.test(n))).toEqual([]);
  });

  it("keeps every tone of text readable: 4.5 to 1 on its ground", () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    for (const [name, t] of Object.entries({ light, dark })) {
      for (const ink of ["ink", "ink-2", "ink-3", "ink-muted"])
        expect(ratio(t[ink]!, t.surface!), `${name} ${ink}`).toBeGreaterThanOrEqual(4.5);
      for (const seq of ["seq-4", "seq-5"]) expect(ratio(t["on-inverse"]!, t[seq]!), `${name} text on ${seq}`).toBeGreaterThanOrEqual(4.5);
      for (const mark of ["series-1", "series-context", "series-reference", "div-negative"])
        expect(ratio(t[mark]!, t.surface!), `${name} ${mark}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("the library belongs to no product", () => {
  it("names no product, and only maps/ and samples/ know a country's regions", () => {
    for (const f of files) {
      expect(read(f), f).not.toMatch(/zohelo|\bzt-|my-?house/i);
      if (!/^(maps|samples)/.test(f)) expect(read(f), f).not.toMatch(/PL-\d\d": \[|from ".*maps\/poland"/);
    }
  });

  it("a chart brings its own style sheet", () => {
    expect(read("Chart.tsx")).toMatch(/^import "\.\/chart\.css";$/m);
  });

  it("no file is longer than 500 lines, except lists of samples and outlines", () => {
    for (const f of files) if (!/^(maps|samples)/.test(f)) expect(read(f).split("\n").length, f).toBeLessThanOrEqual(501);
  });
});

/**
 * Every sample as one short sum per drawing. A change of the code that alters any chart, table, legend or value at the
 * pointer names the samples here. When the change is wanted: npm run drawings, and say in README.md, Versions, what
 * looks different.
 */
describe("drawings", () => {
  const all: Record<string, ChartSample> = { ...CHART_SAMPLES, ...VARIANT_SAMPLES, ...EXTRA_VARIANT_SAMPLES };
  const sum = (s: ChartSample) => {
    const h = createHash("sha256");
    for (const lang of ["pl", "en"] as const)
      for (const width of [320, 640, 1100]) {
        const p = { ...s, lang, width };
        h.update(renderToStaticMarkup(createElement(Chart, p)).replace(/zc-[a-z]+-\d+/g, "id"));
        h.update(JSON.stringify([buildScene(p, width).stops.map(({ at: _, ...seen }) => seen), toTable(p)]));
        h.update(renderToStaticMarkup(createElement(Legend, { items: legendItems(p) })));
      }
    return h.digest("hex").slice(0, 16);
  };
  const now = Object.fromEntries(Object.entries(all).map(([k, s]) => [k, sum(s)]));
  const store = join(import.meta.dirname, "drawings.json");
  if (process.env.UPDATE_DRAWINGS) writeFileSync(store, JSON.stringify(now, null, 2) + "\n");

  it("are the ones that were approved", () => {
    expect(now).toEqual(JSON.parse(readFileSync(store, "utf8")));
  });
});
