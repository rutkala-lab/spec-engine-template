// Opens every page at every width, refuses what did not load, and collects what axe and the own rules find.
import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "playwright";
import { knownTargets, normalize } from "./baseline.mjs";
import { SMALL, boundaryRule, focusRules, reflowRule } from "./rules.mjs";
import { TAGS, checkPages, labelOf } from "./settings.mjs";

const HEIGHT = 900;
const firstLine = (error) => String(error?.message ?? error).split("\n")[0];

/** Opens one page and gives the reason it is not fit to be judged, or null. */
async function load(page, origin, p, config, made) {
  const problems = [];
  let loading = true;
  const own = new URL(origin).origin;
  page.on("pageerror", (error) => loading && problems.push(`uncaught error: ${firstLine(error)}`));
  page.on("response", (r) => {
    const url = new URL(r.url());
    if (!loading || url.origin !== own || r.status() < 400) return;
    if (r.request().resourceType() === "document" && r.frame() === page.mainFrame()) return;
    const path = r.url().slice(own.length);
    if (!(config.ignoreResponses ?? []).some((start) => path.startsWith(start))) problems.push(`HTTP ${r.status()} ${path}`);
  });
  const response = await page.goto(origin + p.path, { waitUntil: "networkidle", timeout: 60_000 });
  const expected = p.status ?? 200;
  if (response?.status() !== expected) return `HTTP ${response?.status() ?? "no response"} (expected ${expected})`;
  if (config.prepare) await config.prepare(page, made);
  await page.locator(p.ready ?? config.ready ?? "main").first().waitFor({ state: "visible", timeout: 30_000 });
  if (typeof p.open === "function") await p.open(page, made);
  else if (p.open) {
    await page.locator(p.open).first().click();
    await page.waitForTimeout(300);
  }
  await page.waitForLoadState("networkidle");
  const text = await page.locator("body").innerText();
  for (const bad of p.failText ?? config.failText ?? []) if (text.includes(bad)) problems.push(`page shows "${bad}"`);
  for (const bad of p.failSelectors ?? config.failSelectors ?? []) if (await page.locator(bad).count()) problems.push(`page has ${bad}`);
  loading = false;
  return problems.length ? problems.join("; ") : null;
}

/**
 * axe names an element by the shortest selector that is unique at that moment, so the same element can be `.w-6` in one run
 * and `.w-6.h-6` in the next. A name that is not on the list, whose element a name on the list still selects, becomes that one.
 */
const canonical = (page, targets, known) =>
  known.length
    ? page.evaluate(
        ({ targets, known }) => {
          const select = (selector) => {
            try {
              return [...document.querySelectorAll(selector)];
            } catch {
              return [];
            }
          };
          const sets = known.map((selector) => [selector, new Set(select(selector))]);
          return targets.map((target) => {
            if (known.includes(target)) return target;
            const elements = select(target);
            return sets.find(([, set]) => elements.length && elements.every((el) => set.has(el)))?.[0] ?? target;
          });
        },
        { targets, known },
      )
    : targets;

/** What axe and the own rules find on an open page. */
async function judge(page, p, width, config, known) {
  const off = new Set(Object.keys({ ...config.off, ...p.off }));
  const label = labelOf(p);
  const add = async (list) =>
    Promise.all(
      list.map(async ({ targets, ...v }) => {
        const names = await canonical(page, targets.map(normalize), knownTargets(known, { page: label, width, rule: v.rule }));
        return { page: label, width, ...v, nodes: targets.length, targets: [...new Set(names)].sort() };
      }),
    );
  if (width === SMALL && p.small) return { found: off.has("reflow") ? [] : await add(await reflowRule(page)), unsure: [] };

  const builder = new AxeBuilder({ page }).withTags(config.tags ?? TAGS);
  const axeOff = [...off].filter((rule) => !["focus-visible", "focus-not-obscured", "reflow", "control-boundary"].includes(rule));
  if (axeOff.length) builder.disableRules(axeOff);
  const axe = await builder.analyze();
  const row = (v) => ({ rule: v.id, impact: v.impact ?? "unknown", help: v.help, helpUrl: v.helpUrl, targets: v.nodes.map((n) => n.target.flat().join(" ")) });
  const found = await add(axe.violations.map(row));
  const unsure = axe.incomplete.map((v) => ({ page: label, width, rule: v.id, nodes: v.nodes.length }));
  if (!off.has("control-boundary")) found.push(...(await add(await boundaryRule(page))));
  if (!off.has("focus-visible") || !off.has("focus-not-obscured")) {
    const maxTabs = p.maxTabs ?? config.maxTabs ?? 150;
    const focus = await focusRules(page, { maxTabs, fromHere: Boolean(p.open), off });
    found.push(...(await add(focus.found)));
    if (!focus.whole) unsure.push({ page: label, width, rule: `keyboard: only the first ${focus.stops} stops`, nodes: 0 });
  }
  return { found, unsure };
}

/** Every page at every width it asks for, and once at 320 pixels. */
export function jobsOf(pages, config) {
  const widths = config.widths ?? [1440, 390];
  return pages.flatMap((p) => [
    ...(p.widths ?? widths).map((width) => ({ p, width })),
    ...(config.off?.reflow || p.off?.reflow ? [] : [{ p: { ...p, small: true }, width: SMALL }]),
  ]);
}

export async function scan({ origin, config, known, only }) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const contextFor = (width, storageState, p) => {
    const [all, own] = [config.context, p?.context].map((c) => (typeof c === "function" ? c(width) : c));
    return browser.newContext({ viewport: { width, height: HEIGHT }, reducedMotion: "reduce", ...all, ...own, ...(storageState && { storageState }) });
  };
  const found = [];
  const unsure = [];
  const errors = [];
  try {
    let made;
    let state;
    if (config.setup) {
      const context = await contextFor((config.widths ?? [1440])[0]);
      made = await config.setup({ page: await context.newPage(), context, origin });
      state = await context.storageState({ indexedDB: true });
      await context.close();
    }
    const all = checkPages(typeof config.pages === "function" ? config.pages(made) : config.pages);
    const pages = all.filter((p) => !only.length || only.includes(labelOf(p)));
    const strangers = only.filter((name) => !all.some((p) => labelOf(p) === name));
    if (strangers.length) throw new Error(`no page is called ${strangers.join(", ")}`);

    const jobs = jobsOf(pages, config);
    const next = jobs.entries();
    const work = async () => {
      for (const [i, { p, width }] of next) {
        const context = await contextFor(width, state, p);
        try {
          const init = { ...config.init, ...p.init };
          if (Object.keys(init).length) {
            await context.addInitScript((entries) => {
              for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
            }, init);
          }
          const page = await context.newPage();
          const problem = await load(page, origin, p, config, made);
          if (problem) errors.push({ i, page: labelOf(p), width, problem });
          else {
            const result = await judge(page, p, width, config, known);
            found.push(...result.found.map((v) => ({ i, ...v })));
            unsure.push(...result.unsure.map((v) => ({ i, ...v })));
          }
        } catch (error) {
          errors.push({ i, page: labelOf(p), width, problem: firstLine(error) });
        } finally {
          await context.close();
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(config.workers ?? 4, jobs.length) }, work));
    // Several pages run at a time; the report keeps the order of the settings.
    const sorted = (list) => list.sort((a, b) => a.i - b.i).map(({ i: _, ...rest }) => rest);
    return { pages, scans: jobs.length, found: sorted(found), unsure: sorted(unsure), errors: sorted(errors) };
  } finally {
    await browser.close();
  }
}
