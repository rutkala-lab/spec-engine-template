// Opens the sample pages in one browser and tries what CSS alone has to do. GitHub runs it for Chromium, Firefox and WebKit.
//   node browsers.mjs chromium|firefox|webkit [<folder of a built site> <path>...]
import assert from "node:assert/strict";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, normalize } from "node:path";

const [name = "chromium", root = import.meta.dirname, ...paths] = process.argv.slice(2);
const pages = paths.length ? paths : ["start", "start-dark", "text", "404"].map((p) => `/sample/${p}.html`);
const playwright = createRequire(`${import.meta.dirname}/../charts/package.json`)("playwright");
const TYPES = { ".html": "text/html", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const server = createServer((ask, answer) => {
  let file = join(root, normalize(decodeURIComponent(new URL(ask.url, "http://x").pathname)));
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) return answer.writeHead(404).end();
  answer.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(answer);
}).listen(0, "127.0.0.1");
await new Promise((done) => server.once("listening", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await playwright[name].launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ javaScriptEnabled: true });
  for (const path of pages) {
    const page = await context.newPage();
    const faults = [];
    page.on("request", (r) => !r.url().startsWith(origin) && !r.url().startsWith("data:") && faults.push(`asks ${r.url()}`));
    page.on("response", (r) => r.status() >= 400 && faults.push(`${r.status()} ${r.url()}`));
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(origin + path, { waitUntil: "load" });
      const seen = await page.evaluate(async () => {
        await document.fonts.ready;
        const style = (q) => getComputedStyle(document.querySelector(q));
        return {
          wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          title: style("h1").fontFamily,
          loaded: [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replaceAll('"', "")),
          menu: style(".w-menu").display !== "none",
          skip: document.querySelector(".w-skip").getBoundingClientRect().width,
        };
      });
      assert.ok(seen.wide <= 0, `${path} at ${width}: ${seen.wide} pixels too wide`);
      assert.match(seen.title, /Newsreader/);
      assert.ok(seen.loaded.includes("Newsreader") && seen.loaded.includes("Plus Jakarta Sans"), `letters: ${seen.loaded}`);
      assert.equal(seen.menu, width < 900, `menu at ${width}`);
      assert.ok(seen.skip <= 1, "the skip link is hidden");
      if (width === 390) {
        const link = page.locator(".w-menu nav a").first();
        assert.equal(await link.isVisible(), false);
        await page.locator(".w-menu > summary").click();
        assert.equal(await link.isVisible(), true, "the menu opens");
      }
    }
    await page.locator(".w-skip").focus();
    assert.ok((await page.locator(".w-skip").boundingBox()).width > 60, "the skip link shows with focus");
    await page.emulateMedia({ media: "print" });
    assert.equal(await page.locator(".w-header__end").isVisible(), false, "no menu on paper");
    assert.deepEqual(faults, []);
    await page.close();
    console.log(`${name}: ${path} is fine`);
  }
} finally {
  await browser.close();
  server.close();
}
