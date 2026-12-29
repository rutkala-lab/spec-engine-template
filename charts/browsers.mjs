// Every sample in a real browser: labels that are cut, covered or small, the value at the pointer, the menu "one level
// down" by finger and by keyboard, errors.   npm run browsers -- chromium firefox webkit
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import * as playwright from "playwright";
import { build } from "vite";

const here = import.meta.dirname;
const dir = mkdtempSync(join(tmpdir(), "charts-"));
const inter = join(here, "node_modules/@fontsource-variable/inter");
writeFileSync(
  join(dir, "main.tsx"),
  `import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import "${inter}/wght.css";
import { Chart } from "${here}/src/index";
import * as S from "${here}/src/samples";
import "${here}/src/theme.css";
const q = new URLSearchParams(location.search);
const lang = q.get("lang") as "pl" | "en", width = Number(q.get("width"));
const all = { ...S.CHART_SAMPLES, ...S.VARIANT_SAMPLES, ...S.EXTRA_VARIANT_SAMPLES };
const taken: string[] = [];
const down = () => ["One", "Two"].map((label) => ({ label, go: (key: string) => void taken.push(label + " " + key) }));
Object.assign(window, { taken });
document.fonts.load('11px "Inter Variable"').then(() => createRoot(document.getElementById("root")!).render(
  Object.entries(all).map(([id, s]) => h("div", { key: id, id, className: "sample", style: { width, margin: "0 0 60px" } }, h(Chart, { ...s, lang, down }))),
));`,
);
writeFileSync(
  join(dir, "index.html"),
  `<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0}html:root{--font-sans:"Inter Variable",sans-serif}</style><div id="root"></div><script type="module" src="./main.tsx"></script>`,
);
await build({
  root: dir,
  base: "./",
  logLevel: "error",
  esbuild: { jsx: "automatic" },
  resolve: { alias: { react: join(here, "node_modules/react"), "react-dom": join(here, "node_modules/react-dom") } },
});
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  try {
    const body = readFileSync(join(dir, "dist", path === "/" ? "index.html" : path));
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "text/html" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, ok));
const url = `http://localhost:${server.address().port}/`;

/** Runs in the page. The browser measures the letters, not the library. */
const labels = () =>
  [...document.querySelectorAll(".sample")].flatMap((box) => {
    const svg = box.querySelector("svg.zc-plot");
    const [W, H] = [Number(svg.getAttribute("width")), Number(svg.getAttribute("height"))];
    const texts = [...svg.querySelectorAll("text")]
      .filter((t) => t.textContent.trim())
      .map((t) => {
        const b = t.getBBox();
        const size = parseFloat(getComputedStyle(t).fontSize);
        const y = Number(t.getAttribute("y"));
        return { t: t.textContent, size, x0: b.x, x1: b.x + b.width, y0: y - size * 0.73, y1: y };
      });
    return texts.flatMap((a, i) => [
      ...(a.size < 11 ? [`${box.id}: small ${a.t}`] : []),
      ...(a.x0 < -1 || a.x1 > W + 1 || a.y0 < -1 || a.y1 > H + 1 ? [`${box.id}: cut ${a.t}`] : []),
      ...texts
        .slice(i + 1)
        .filter((b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.5)
        .map((b) => `${box.id}: ${a.t} covers ${b.t}`),
    ]);
  });

async function check(name) {
  const faults = [];
  const browser = await playwright[name].launch();
  const open = async (width, lang, touch) => {
    const context = await browser.newContext({ viewport: { width: Math.max(width, 320), height: 900 }, hasTouch: touch });
    const page = await context.newPage();
    page.on("pageerror", (e) => faults.push(`error: ${e.message}`));
    await page.goto(`${url}?width=${width}&lang=${lang}`);
    await page.waitForSelector(".sample svg.zc-plot");
    await page.evaluate(() => document.fonts.ready);
    if (!(await page.evaluate(() => document.fonts.check('11px "Inter Variable"')))) faults.push("Inter is not loaded");
    return page;
  };
  for (const width of [300, 360, 768, 1100])
    for (const lang of ["pl", "en"]) {
      const page = await open(width, lang, false);
      faults.push(...(await page.evaluate(labels)).map((f) => `${width} ${lang} ${f}`));
      await page.context().close();
    }
  for (const touch of [false, true]) {
    const page = await open(touch ? 360 : 760, "en", touch);
    const ids = await page.evaluate(() => [...document.querySelectorAll(".sample")].map((e) => e.id));
    for (const id of ids) {
      const sample = page.locator(`[id="${id}"]`);
      const svg = sample.locator("svg.zc-plot");
      await svg.scrollIntoViewIfNeeded();
      const size = await svg.boundingBox();
      const position = { x: size.width * 0.3, y: Math.min(size.height * 0.4, size.height - 2) };
      const say = (what) => faults.push(`${touch ? "finger" : "mouse"} ${id}: ${what}`);
      if (!touch) {
        await svg.hover({ position });
        if (!(await sample.locator(".zc-tip strong").count())) say("no value at the pointer");
      }
      await (touch ? svg.tap({ position }) : svg.click({ position }));
      const items = sample.locator("[role=menuitem]");
      if (!(await items.count())) {
        // squares that stand for the rest of a whole have no step
        if (!id.startsWith("waffle")) say("no menu");
        continue;
      }
      const before = await page.evaluate(() => window.taken.length);
      await (touch ? items.nth(1).tap() : items.nth(1).click());
      if ((await page.evaluate(() => window.taken.length)) !== before + 1) say("the step was not taken once");
      if (await items.count()) say("the menu stays open");
    }
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      faults.push(`the page is wider than the ${touch ? "phone" : "window"}`);
    await page.context().close();
  }
  const page = await open(760, "en", false);
  const columns = page.locator('[id="columns"]');
  await columns.locator("svg.zc-plot").focus();
  for (const key of ["ArrowLeft", "Enter", "ArrowDown", "Enter"]) await page.keyboard.press(key);
  const taken = await page.evaluate(() => window.taken.join());
  if (!/^Two \d{4}$/.test(taken)) faults.push(`keyboard: ${taken || "nothing"} taken`);
  await browser.close();
  console.log(
    `${name} ${browser.version()}: ${faults.length ? `${faults.length} faults\n  ${faults.slice(0, 40).join("\n  ")}` : "no faults"}`,
  );
  return faults.length;
}

const names = process.argv.slice(2);
let bad = 0;
for (const name of names.length ? names : ["chromium", "firefox", "webkit"]) bad += await check(name);
server.close();
rmSync(dir, { recursive: true });
process.exit(bad ? 1 : 0);
