// The parts that need no browser.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { compare, knownTargets, normalize, readBaseline, writeBaseline } from "../baseline.mjs";
import { annotations } from "../report.mjs";
import { jobsOf } from "../scan.mjs";
import { serve } from "../server.mjs";
import { checkSettings } from "../settings.mjs";

const site = fileURLToPath(new URL("./site", import.meta.url));
const blocking = ["serious", "critical"];
const fault = { page: "/", width: 390, rule: "color-contrast", impact: "serious", nodes: 1, targets: [".a"], help: "h", helpUrl: "u" };
const listed = { page: "/", width: 390, rule: "color-contrast", impact: "serious", bug: "x#1", targets: [".a"] };

test("a position in a row is no part of the name", () => {
  assert.equal(normalize("ul > li:nth-child(3) > a:nth-last-of-type(12)"), "ul > li:nth-child(n) > a:nth-last-of-type(n)");
  assert.equal(normalize("#radix-_r_g_ > [aria-labelledby=\"_r_1a_\"] > #\\:r3\\:"), "#radix-_r_n_ > [aria-labelledby=\"_r_n_\"] > #:rn:");
  assert.deepEqual(knownTargets([{ ...listed, targets: ["li:nth-child(1)", "li:nth-child(2)"] }], fault), ["li:nth-child(n)"]);
});

test("a fault blocks unless its element is on the list for the same page, width and rule", () => {
  const fresh = (known) => compare({ found: [fault], errors: [], known, blocking }).fresh.length;
  assert.equal(fresh([]), 1);
  assert.equal(fresh([listed]), 0);
  assert.equal(fresh([{ ...listed, width: 1440 }]), 1);
  assert.equal(fresh([{ ...listed, targets: [".b"] }]), 1);
});

test("a light fault is reported, and blocks when the settings name its rule", () => {
  const light = { ...fault, rule: "control-boundary", impact: "moderate" };
  assert.equal(compare({ found: [light], errors: [], known: [], blocking }).fresh.length, 0);
  assert.equal(compare({ found: [light], errors: [], known: [], blocking: [...blocking, "control-boundary"] }).fresh.length, 1);
});

test("an entry without a Bug and one that no longer fails are named; a page that did not load proves nothing", () => {
  const known = [{ ...listed, bug: "" }];
  assert.equal(compare({ found: [fault], errors: [], known, blocking }).noBug.length, 1);
  assert.deepEqual(compare({ found: [], errors: [], known, blocking }).fixed[0].gone, [".a"]);
  assert.equal(compare({ found: [], errors: [{ page: "/", width: 390, problem: "x" }], known, blocking }).fixed.length, 0);
});

test("a new list keeps the Bug of the same page and rule, and the entries that were left out", () => {
  const file = join(mkdtempSync(join(tmpdir(), "a11y-")), "list.json");
  assert.deepEqual(readBaseline(file), []);
  const other = { ...listed, page: "/other" };
  writeBaseline(file, [{ ...fault, width: 1440 }, { ...fault, rule: "new-rule" }], [listed], [other]);
  assert.deepEqual(readBaseline(file).map((k) => [k.page, k.width, k.rule, k.bug]), [["/", 1440, "color-contrast", "x#1"], ["/", 390, "new-rule", ""], ["/other", 390, "color-contrast", "x#1"]]);
  assert.ok(readFileSync(file, "utf8").endsWith("}\n"));
});

test("settings that would leave something out silently are refused", () => {
  const page = { path: "/" };
  const refused = (config, words) => assert.throws(() => checkSettings(config), words);
  refused(undefined, /no default export/);
  refused({ pages: [] }, /name no page/);
  refused({ pages: [page], failtext: [] }, /unknown setting failtext/);
  refused({ pages: [{ ...page, widht: 3 }] }, /unknown setting widht/);
  refused({ pages: [page], off: { reflow: "" } }, /reflow is switched off without a reason/);
  refused({ pages: [{ ...page, off: { reflow: true } }] }, /without a reason/);
  refused({ pages: [page, page] }, /two pages are called \//);
  refused({ pages: [{ name: "x" }] }, /no path/);
  refused({ pages: [page], widths: [] }, /no width/);
  checkSettings({ pages: [page, { ...page, name: "menu", widths: [390], off: { reflow: "a map" } }] });
});

test("every page is also opened at 320 pixels, unless that rule is off", () => {
  const widths = (config) => jobsOf(config.pages, config).map((j) => j.width);
  assert.deepEqual(widths({ pages: [{ path: "/" }] }), [1440, 390, 320]);
  assert.deepEqual(widths({ pages: [{ path: "/", widths: [768], off: { reflow: "a map" } }] }), [768]);
});

test("a message cannot break out of its line", () => {
  const found = [{ ...fault, targets: ["a\n::error::b"], help: "100%" }];
  const outcome = compare({ found, errors: [], known: [], blocking });
  for (const row of annotations({ result: { errors: [] }, outcome })) assert.ok(!row.includes("\n"), row);
});

test("the server answers like a static host", async () => {
  const get = async (config, path) => {
    const server = await serve({ root: site, ...config });
    try {
      const r = await fetch(server.origin + path);
      return [r.status, (await r.text()).match(/<h1>(.*?)<\/h1>/)?.[1] ?? null];
    } finally {
      server.close();
    }
  };
  assert.deepEqual(await get({}, "/"), [200, "Good"]);
  assert.deepEqual(await get({}, "/focus?x=1"), [200, "Focus"]);
  assert.deepEqual(await get({}, "/nothing"), [404, "Not found"]);
  assert.deepEqual(await get({}, "/deep/nothing"), [404, "Not found below"]);
  assert.deepEqual(await get({ spa: true }, "/nothing"), [200, "Good"]);
  assert.deepEqual(await get({ api: "/api/" }, "/api/data.json"), [503, null]);
  assert.deepEqual(await get({}, "/%2e%2e/parts.test.mjs"), [404, "Not found"]);
  await assert.rejects(serve({ root: "not-built" }), /no build to check/);
  await assert.rejects(serve({ root: site, fixtures: { "/x": "gone.json" } }), /which is not there/);
});
