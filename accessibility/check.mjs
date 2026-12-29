// Accessibility check of a website: node check.mjs --config <a11y.config.mjs> [options]. How to use it: README.md.
import { appendFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { compare, readBaseline, writeBaseline } from "./baseline.mjs";
import { annotations, summary } from "./report.mjs";
import { scan } from "./scan.mjs";
import { serve } from "./server.mjs";
import { TAGS, labelOf, readSettings } from "./settings.mjs";

const { values: args } = parseArgs({
  options: {
    config: { type: "string" },
    origin: { type: "string", default: "" },
    report: { type: "string", default: "a11y-report.json" },
    only: { type: "string", multiple: true, default: [] },
    "update-baseline": { type: "boolean", default: false },
  },
});
if (!args.config) throw new Error("say which settings: --config <a11y.config.mjs>");

const { config, baseline } = await readSettings(args.config);
const tags = config.tags ?? TAGS;
const server = args.origin ? null : await serve(config);
const origin = args.origin ? args.origin.replace(/\/$/, "") : server.origin;
try {
  const list = readBaseline(baseline);
  const wanted = (k) => !args.only.length || args.only.includes(k.page);
  const known = list.filter(wanted);
  const result = await scan({ origin, config, known, only: args.only });
  const outcome = compare({ found: result.found, errors: result.errors, known, blocking: config.blocking ?? ["serious", "critical"] });
  const exceptions = [["every page", config], ...result.pages.map((p) => [labelOf(p), p])].flatMap(([where, x]) => Object.entries(x.off ?? {}).map(([rule, why]) => [where, rule, why]));
  writeFileSync(args.report, JSON.stringify({ tags, pages: result.pages, errors: result.errors, violations: result.found, undecided: result.unsure }, null, 2) + "\n");
  const text = summary({ result, outcome, tags, exceptions });
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
  if (args["update-baseline"]) {
    if (result.errors.length) {
      console.log("::error title=a11y baseline::not written: some pages did not load");
      process.exitCode = 1;
    } else {
      const n = writeBaseline(baseline, outcome.faults, known, list.filter((k) => !wanted(k)));
      console.log(`${n} known faults written to ${baseline}; give every entry its Bug`);
    }
  } else {
    for (const row of annotations({ result, outcome })) console.log(row);
    if (outcome.fresh.length || result.errors.length || outcome.noBug.length) process.exitCode = 1;
  }
} finally {
  server?.close();
}
