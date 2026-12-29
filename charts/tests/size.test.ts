// What a page loads when it uses one part of the library. Built with Vite as in a product, without React, compressed.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { build, type Rollup } from "vite";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");

async function bundle(code: string): Promise<{ js: string; css: string; kB: number }> {
  const entry = "virtual:page";
  const out = (await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [{ name: "page", resolveId: (id) => (id === entry ? `\0${entry}` : null), load: (id) => (id === `\0${entry}` ? code : null) }],
    build: { write: false, rollupOptions: { input: entry, preserveEntrySignatures: "strict", external: [/^react/] } },
  })) as Rollup.RollupOutput;
  const js = out.output.flatMap((o) => (o.type === "chunk" ? [o.code] : [])).join("\n");
  const css = out.output.flatMap((o) => (o.type === "asset" ? [String(o.source)] : [])).join("\n");
  return { js, css, kB: gzipSync(js).length / 1000 };
}
const from = (file: string) => JSON.stringify(join(root, "src", file));

describe("a page loads only what it uses", () => {
  it.each([
    ["fmtNum", 1],
    ["Legend", 1],
    ["VARIANTS", 9],
    ["toTable", 12],
    ["Chart", 52],
  ])("%s alone stays under %d kB", async (name, limit) => {
    expect((await bundle(`export { ${name} } from ${from("index.ts")};`)).kB).toBeLessThan(limit);
  });

  it("a map comes without the chart", async () => {
    const map = await bundle(`export { POLAND } from ${from("maps/poland.ts")};`);
    expect(map.js).not.toContain("zc-plot");
    expect(map.kB).toBeLessThan(10);
  });

  it("the chart comes with its style sheet and without a map", async () => {
    const chart = await bundle(`export { Chart } from ${from("index.ts")};`);
    expect(chart.css).toContain(".zc-plot");
    expect(chart.js).not.toContain("PL-14");
  });

  it("both package files say that only style sheets have an effect of their own", () => {
    for (const p of ["package.json", "../package.json"])
      expect(JSON.parse(readFileSync(join(root, p), "utf8")).sideEffects, p).toEqual(["*.css"]);
  });
});
