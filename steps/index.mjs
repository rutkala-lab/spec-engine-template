// A scenario check as a list of steps. How to write one: README.md.
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { openProduct } from "./product.mjs";
import { VERBS, compared, isPositive, verbOf, wordsOf } from "./verbs.mjs";

/** The settings of the product: steps.config.mjs, or proof/steps.config.mjs, in the folder of the check or in one above it. */
async function settings(from) {
  for (let folder = resolve(from); ; folder = dirname(folder)) {
    const file = ["steps.config.mjs", "proof/steps.config.mjs"].map((name) => join(folder, name)).find(existsSync);
    if (file) {
      const config = (await import(pathToFileURL(file).href)).default;
      const known = ["root", "app", "start", "language"];
      const unknown = Object.keys(config).filter((k) => !known.includes(k));
      if (unknown.length) throw new Error(`steps.config.mjs: unknown setting ${unknown.join(", ")}; there are ${known.join(", ")}`);
      if (!config.app) throw new Error("steps.config.mjs: `app` names the folder of the application");
      return { ...config, root: resolve(dirname(file), config.root ?? "..") };
    }
    if (folder === dirname(folder)) throw new Error(`no steps.config.mjs above ${from}`);
  }
}

/** What is wrong with the text of a check, before anything runs: a slip must never look like a failed case. */
export function faultsOf(cases) {
  const faults = [];
  const names = new Set();
  if (!Array.isArray(cases) || !cases.length) return ["a check is a list of cases"];
  for (const c of cases) {
    const where = c?.case ?? "a case without a name";
    const say = (text) => faults.push(`${where}: ${text}`);
    if (!/^S-\S+ \S/.test(c?.case ?? "")) say("`case` is the number of the scenario and a few words");
    if (names.has(c?.case)) say("two cases have this name");
    names.add(c?.case);
    const extra = Object.keys(c ?? {}).filter((k) => !["case", "given", "then"].includes(k));
    if (extra.length) say(`unknown ${extra.join(", ")}`);
    if (!Array.isArray(c?.then) || (c.given !== undefined && !Array.isArray(c.given))) {
      say("`given` and `then` are lists of steps");
      continue;
    }
    for (const [part, steps] of [["given", c.given ?? []], ["then", c.then]]) {
      for (const [i, step] of steps.entries()) {
        const at = `${part}, step ${i + 1}`;
        const verb = verbOf(step);
        if (!verb) say(`${at}: names no step or two: ${JSON.stringify(step)}; there are ${Object.keys(VERBS).join(", ")}`);
        else {
          const { options = [], value } = VERBS[verb];
          const known = [verb, ...options, ...(value ? [...compared, "keep"] : [])];
          const unknown = Object.keys(step).filter((k) => !known.includes(k));
          if (unknown.length) say(`${at}: ${verb} does not know ${unknown.join(", ")}`);
          const empty = known.filter((k) => k in step && step[k] === undefined);
          if (empty.length) say(`${at}: ${empty.join(", ")} has no value`);
          if (verb === "start" && part === "then") say(`${at}: a page opens under \`given\`, so that a wrong address is not taken for a missing feature`);
        }
      }
    }
    // Something that is not there passes on an empty page too.
    if (!c.then.some(isPositive)) say("`then` needs a step that says what is there; `gone` and `not` alone also pass on an empty page");
  }
  return faults;
}

/** Cases that run at the same time. */
const TOGETHER = 3;

const short = (value) => {
  const text = typeof value === "string" ? JSON.stringify(value) : (JSON.stringify(value) ?? String(value));
  return text.length > 600 ? `${text.slice(0, 600)}…` : text;
};

/** Runs steps one after another; the first that fails gives { at, step, expected, found }. */
async function walk(steps, visit) {
  for (const [i, step] of steps.entries()) {
    try {
      const miss = await VERBS[verbOf(step)].run(visit, step);
      if (miss) return { at: i + 1, step, ...miss };
    } catch (error) {
      return { at: i + 1, step, found: wordsOf(error) };
    }
  }
  return null;
}

const told = (miss, errors) => [
  `  step ${miss.at}: ${short(miss.step)}`,
  ...("expected" in miss ? [`  expected ${short(miss.expected)}`] : []),
  `  found    ${short(miss.found)}`,
  ...(errors.length ? [`  the page wrote: ${errors.at(-1).slice(0, 300)}`] : []),
];

/**
 * Runs the cases and prints them the way the assembly line reads them. When a step under `given` fails, the case could not
 * be tried at all: the check then ends as broken, because "failed" would look like a feature that is not built yet.
 */
export async function check(cases, { from = dirname(resolve(process.argv[1])), say = console.log } = {}) {
  const faults = faultsOf(cases);
  if (faults.length) {
    say(faults.map((f) => `Error: ${f}`).join("\n"));
    return (process.exitCode = 2);
  }
  let product;
  let failed = 0;
  const broken = [];
  try {
    product = await openProduct(await settings(from));
    // A few at once: each has a page and a storage of its own. They are printed in the order of the check.
    const results = [];
    const next = cases.entries();
    const worker = async () => {
      for (const [i, c] of next) {
        const visit = await product.visit();
        const no = await walk(c.given ?? [], visit);
        results[i] = { no, miss: no ?? (await walk(c.then, visit)), errors: visit.errors };
        await visit.close();
      }
    };
    await Promise.all(Array.from({ length: Math.min(TOGETHER, cases.length) }, worker));
    for (const [i, { no, miss, errors }] of results.entries()) {
      if (no) broken.push([`Error: ${cases[i].case}: what stands under \`given\` does not work`, ...told(no, errors)].join(" | ").replace(/ {2,}/g, " "));
      else {
        say(`${miss ? "FAILED" : "ok"} ${cases[i].case}`);
        if (!miss) continue;
        failed += 1;
        say(told(miss, errors).join("\n"));
      }
    }
  } catch (error) {
    broken.push(`Error: ${error?.message ?? error}`);
  } finally {
    await product?.close();
  }
  if (broken.length) {
    say(broken.join("\n"));
    return (process.exitCode = 2);
  }
  say(`${cases.length} cases, ${failed} failed`);
  return (process.exitCode = failed ? 1 : 0);
}
