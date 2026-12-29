// Planted faults on small pages, found in a real browser through the same command that a product uses.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

/** Runs the check with these settings (program text) and gives its exit code, its words and its report. */
async function run(settings, { list, args = [] } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "a11y-"));
  const file = (name) => join(folder, name);
  writeFileSync(file("a11y.config.mjs"), `export default { root: ${JSON.stringify(here("./site"))}, widths: [1000], ${settings} };`);
  if (list) writeFileSync(file("a11y-baseline.json"), JSON.stringify({ known: list }));
  const command = [here("../check.mjs"), "--config", file("a11y.config.mjs"), "--report", file("report.json"), ...args];
  const { code, words } = await new Promise((done) =>
    execFile(process.execPath, command, { env: { ...process.env, GITHUB_STEP_SUMMARY: "" } }, (error, out, err) => done({ code: error?.code ?? 0, words: out + err })),
  );
  let report = null;
  try {
    report = JSON.parse(readFileSync(file("report.json"), "utf8"));
  } catch {
    // refused before the first page
  }
  const targets = (rule) => (report?.violations ?? []).filter((v) => v.rule === rule).flatMap((v) => v.targets).sort();
  return { code, words, report, targets, list: () => JSON.parse(readFileSync(file("a11y-baseline.json"), "utf8")).known };
}

test("rules", { concurrency: 3 }, async (t) => {
  await Promise.all([
    t.test("a good page passes with nothing found", async () => {
      const r = await run(`pages: [{ path: "/" }]`);
      assert.equal(r.code, 0, r.words);
      // The field shows focus with the ring of the browser, so not even a remark.
      assert.deepEqual(r.report.violations, []);
    }),
    t.test("weak contrast blocks; on the list with a Bug it passes, without a Bug it does not", async () => {
      const pages = `pages: [{ path: "/contrast" }]`;
      const first = await run(pages);
      assert.equal(first.code, 1);
      assert.deepEqual(first.targets("color-contrast"), [".weak"]);
      assert.match(first.words, /::error title=a11y color-contrast::/);
      const entry = { page: "/contrast", width: 1000, rule: "color-contrast", impact: "serious", targets: [".weak"] };
      assert.equal((await run(pages, { list: [{ ...entry, bug: "x#1" }] })).code, 0);
      assert.equal((await run(pages, { list: [{ ...entry, bug: "" }] })).code, 1);
      const written = await run(pages, { args: ["--update-baseline"] });
      assert.equal(written.code, 0, written.words);
      assert.deepEqual(written.list(), [{ page: "/contrast", width: 1000, rule: "color-contrast", impact: "serious", bug: "", targets: [".weak"] }]);
    }),
    t.test("one page can be opened in another appearance", async () => {
      const r = await run(`pages: [{ path: "/contrast" }, { path: "/contrast", name: "dark", context: { colorScheme: "dark" } }]`);
      const by = (page) => r.report.violations.filter((v) => v.page === page && v.rule === "color-contrast").flatMap((v) => v.targets);
      assert.deepEqual(by("/contrast"), [".weak"]);
      assert.deepEqual(by("dark"), ["#dark"]);
    }),
    t.test("focus: no ring, a shadow that is always there and an element off the screen are found; other signs pass", async () => {
      const r = await run(`pages: [{ path: "/focus" }]`);
      assert.deepEqual(r.targets("focus-visible"), ["#away", "#none", "#shadow"]);
      assert.deepEqual(r.targets("focus-text-cursor"), ["#field"]);
      assert.equal(r.code, 1);
    }),
    t.test("covered: what lies completely under something painted, or whose sign of focus does; named after what covers", async () => {
      const r = await run(`pages: [{ path: "/covered" }]`);
      assert.deepEqual(r.targets("focus-not-obscured"), ["#bar"]);
      assert.deepEqual(r.report.violations[0].about, ["#under", "#edge"]);
      assert.match(r.words, /new elements: #bar\. It covers 2, such as #under, #edge\./);
      assert.deepEqual(r.targets("focus-visible"), []);
    }),
    t.test("small screen: sideways scroll blocks, cut off is reported, a named exception is kept", async () => {
      const wide = await run(`pages: [{ path: "/wide" }]`);
      assert.deepEqual(wide.targets("reflow"), ["#wide"]);
      assert.equal(wide.code, 1);
      const cut = await run(`pages: [{ path: "/cut" }]`);
      assert.deepEqual(cut.targets("reflow-cut"), ["#wide"]);
      assert.equal(cut.code, 0, cut.words);
      const off = await run(`pages: [{ path: "/wide", off: { reflow: "a drawing" } }]`);
      assert.equal(off.code, 0, off.words);
      assert.match(off.words, /\/wide: reflow, because a drawing/);
    }),
    t.test("fields: only a weak edge is found, and it blocks where the settings ask for it", async () => {
      const r = await run(`pages: [{ path: "/fields" }]`);
      assert.deepEqual(r.targets("control-boundary"), ["#weak"]);
      assert.equal(r.code, 0, r.words);
      assert.equal((await run(`pages: [{ path: "/fields" }], blocking: ["serious", "critical", "control-boundary"]`)).code, 1);
    }),
    t.test("an opened menu is walked through from where it was opened, and a part with its own root too", async () => {
      const r = await run(`pages: [{ path: "/menu", open: "#open" }, { path: "/shadow" }]`);
      const by = (page) => r.report.violations.filter((v) => v.page === page && v.rule === "focus-visible").flatMap((v) => v.targets);
      assert.deepEqual(by("/menu"), ["#item"]);
      assert.equal(by("/shadow").length, 1);
    }),
    t.test("a page that opens with a modal dialog is walked through inside it, not behind it", async () => {
      const r = await run(`pages: [{ path: "/dialog" }]`);
      assert.deepEqual(r.targets("focus-not-obscured"), []);
      assert.deepEqual(r.targets("focus-visible"), ["#quiet"]);
    }),
    t.test("more stops than allowed are named, not passed over", async () => {
      const r = await run(`pages: [{ path: "/focus" }], maxTabs: 2`);
      assert.match(r.words, /only the first 2 stops/);
    }),
  ]);
});

test("pages and state", { concurrency: 3 }, async (t) => {
  await Promise.all([
    t.test("a page that did not load is refused with the reason", async () => {
      const r = await run(`failText: ["Something went wrong"], pages: ["/broken", "/missing", "/error", "/nothing"].map((path) => ({ path }))`);
      assert.equal(r.code, 1);
      assert.deepEqual(
        r.report.errors.filter((e) => e.width === 1000).map((e) => [e.page, e.problem]),
        [["/broken", "uncaught error: planted"], ["/missing", "HTTP 404 /nothing.png"], ["/error", 'page shows "Something went wrong"'], ["/nothing", "HTTP 404 (expected 200)"]],
      );
      assert.deepEqual(r.report.violations, []);
      assert.equal((await run(`pages: [{ path: "/nothing", status: 404 }]`)).code, 0);
    }),
    t.test("state made once reaches every page, settings and answers from files too", async () => {
      const r = await run(`
        api: "/api/", fixtures: { "/api/data.json": ${JSON.stringify(here("./data.json"))} },
        setup: async ({ page, origin }) => { await page.goto(origin + "/stored"); await page.evaluate(() => localStorage.setItem("who", "made once")); return { path: "/stored" }; },
        pages: (made) => [
          { path: made.path, open: async (page) => { await page.getByText("made once").waitFor({ timeout: 2000 }); await page.getByText("from a file").waitFor({ timeout: 2000 }); } },
          { path: made.path, name: "own setting", init: { who: "own" }, open: async (page) => page.getByText("own", { exact: true }).waitFor({ timeout: 2000 }) },
        ]`);
      assert.equal(r.code, 0, r.words);
    }),
    t.test("no build, no such page and wrong settings are refused", async () => {
      assert.notEqual((await run(`pages: []`)).code, 0);
      assert.notEqual((await run(`pages: [{ path: "/" }], root: "nowhere"`)).code, 0);
      const r = await run(`pages: [{ path: "/" }]`, { args: ["--only", "/typo"] });
      assert.notEqual(r.code, 0);
      assert.match(r.words, /no page is called \/typo/);
    }),
  ]);
});
