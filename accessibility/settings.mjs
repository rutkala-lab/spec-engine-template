// The settings of a product: read, checked, and refused when something in them would be skipped silently (ACC-09).
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
export const OWN_RULES = ["focus-visible", "focus-not-obscured", "reflow", "control-boundary"];

const SHARED = ["ready", "failText", "failSelectors", "init", "off", "maxTabs", "context"];
const PAGE = new Set([...SHARED, "path", "name", "status", "widths", "open"]);
const ALL = new Set([
  ...SHARED,
  ...["root", "spa", "api", "fixtures", "ignoreResponses", "widths", "tags", "blocking", "setup", "prepare", "pages", "workers"],
]);

function refuseUnknown(object, known, where) {
  const unknown = Object.keys(object).filter((k) => !known.has(k));
  if (unknown.length) throw new Error(`${where}: unknown setting ${unknown.join(", ")}`);
}

function refuseBareOff(off, where) {
  for (const [rule, reason] of Object.entries(off ?? {})) {
    if (typeof reason !== "string" || !reason.trim()) throw new Error(`${where}: the rule ${rule} is switched off without a reason`);
  }
}

export const labelOf = (page) => page.name ?? page.path;

/** Checks the list of pages; it can depend on what `setup` made, so it is checked after it. */
export function checkPages(pages) {
  if (!Array.isArray(pages) || !pages.length) throw new Error("the settings name no page");
  const seen = new Set();
  for (const page of pages) {
    const label = labelOf(page);
    if (typeof page.path !== "string" || !page.path) throw new Error(`page ${label ?? "without a name"}: no path`);
    refuseUnknown(page, PAGE, `page ${label}`);
    refuseBareOff(page.off, `page ${label}`);
    if (page.widths && !page.widths.length) throw new Error(`page ${label}: no width`);
    for (const width of page.widths ?? [0]) {
      // Known faults are found by name and width, so two pages of one name would share them.
      if (seen.has(`${label} ${width}`) || seen.has(`${label} 0`)) throw new Error(`two pages are called ${label}: give one a name`);
      seen.add(`${label} ${width}`);
    }
  }
  return pages;
}

export function checkSettings(config) {
  if (!config || typeof config !== "object") throw new Error("the settings have no default export");
  refuseUnknown(config, ALL, "settings");
  refuseBareOff(config.off, "settings");
  if (config.widths && !config.widths.length) throw new Error("settings: no width");
  if (typeof config.pages !== "function") checkPages(config.pages);
  return config;
}

/** Reads the settings file; the list of known faults stands beside it. */
export async function readSettings(path) {
  const file = resolve(path);
  if (!existsSync(file)) throw new Error(`no settings file: ${path}`);
  const config = checkSettings((await import(pathToFileURL(file).href)).default);
  return { config, baseline: join(dirname(file), "a11y-baseline.json") };
}
