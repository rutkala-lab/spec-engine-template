// Writes gallery.html: every sample as it looks, light and dark. For the eyes; nothing depends on it.
//   npm run gallery [-- <file>]
import { readFileSync, writeFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({
  root: import.meta.dirname,
  server: { middlewareMode: true, ws: false },
  appType: "custom",
  logLevel: "error",
});
const { Chart, Legend, legendItems } = await vite.ssrLoadModule("/src/index.ts");
const S = await vite.ssrLoadModule("/src/samples.ts");
await vite.close();

const css = ["theme.css", "chart.css"].map((f) => readFileSync(new URL(`src/${f}`, import.meta.url), "utf8")).join("\n");
const card = (name, s) =>
  h(
    "figure",
    { key: name },
    h("figcaption", null, h("b", null, name), " ", s.ariaLabel),
    h("div", { className: "zc-legend" }, h(Legend, { items: legendItems(s) })),
    h(Chart, { ...s, width: 460 }),
  );
const samples = Object.entries({ ...S.CHART_SAMPLES, ...S.VARIANT_SAMPLES, ...S.EXTRA_VARIANT_SAMPLES });
const wall = (theme) => h("main", { "data-theme": theme }, ...samples.map(([k, s]) => card(`${s.type}: ${k}`, s)));
const page = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Charts</title><style>${css}
body{margin:0;font:13px/18px var(--font-sans)} main{display:grid;grid-template-columns:repeat(auto-fill,492px);gap:12px;padding:12px;background:var(--surface-muted);color:var(--ink)}
figure{margin:0;padding:16px;background:var(--surface);border:1px solid var(--line-strong);border-radius:8px} figcaption{margin-bottom:8px;color:var(--ink-2)}</style>
${renderToStaticMarkup(h("div", null, wall("light"), wall("dark")))}</html>`;
const out = process.argv[2] ?? "gallery.html";
writeFileSync(out, page);
console.log(`${samples.length} samples in ${out}`);
