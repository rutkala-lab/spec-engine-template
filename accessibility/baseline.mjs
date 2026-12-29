// The list of known faults: page + width + rule + the elements known to fail, each entry with its Bug.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

/**
 * An element without its position: `:nth-child(3)` becomes `:nth-child(n)`, so the same component repeated once more for a
 * new row of data is the same element, and a growing list does not fail the check. The numbers that React gives to names
 * (`_r_1a_`, `:r1a:`) are positions too.
 */
export const normalize = (target) =>
  target.replace(/:nth-(child|of-type|last-child|last-of-type)\(\d+\)/g, ":nth-$1(n)").replace(/_r_[0-9a-z]+_/g, "_r_n_").replace(/\\?:r[0-9a-z]+\\?:/g, ":rn:");

const targetsOf = (entry) => [...new Set((entry?.targets ?? []).map(normalize))];
const key = (x) => JSON.stringify([x.page, x.width, x.rule]);
const order = (a, b) => a.page.localeCompare(b.page) || b.width - a.width || a.rule.localeCompare(b.rule);

export const readBaseline = (file) => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")).known ?? []) : []);
export const knownTargets = (known, x) => targetsOf(known.find((k) => key(k) === key(x)));

/** `blocking` holds weights (serious) and names of rules (control-boundary). */
export function compare({ found, errors, known, blocking }) {
  const blocks = (v) => blocking.includes(v.impact) || blocking.includes(v.rule);
  const faults = found.filter(blocks);
  const entries = new Map(known.map((k) => [key(k), targetsOf(k)]));
  const fresh = faults
    .map((v) => ({ ...v, unknown: v.targets.filter((t) => !entries.get(key(v))?.includes(t)) }))
    .filter((v) => v.unknown.length);
  const unread = (k) => errors.some((e) => e.page === k.page && (e.width === undefined || e.width === k.width));
  const now = new Map(faults.map((v) => [key(v), v.targets]));
  const fixed = known
    .filter((k) => !unread(k))
    .map((k) => ({ ...k, gone: targetsOf(k).filter((t) => !now.get(key(k))?.includes(t)) }))
    .filter((k) => k.gone.length);
  return { faults, fresh, fixed, noBug: known.filter((k) => !k.bug), blocks };
}

/** Today's faults as the new list; an entry keeps the Bug of the same page and rule. `kept` are entries of pages that were left out. */
export function writeBaseline(file, faults, known, kept = []) {
  const bug = (v) => known.find((k) => k.page === v.page && k.rule === v.rule && k.bug)?.bug ?? "";
  const list = faults
    .map((v) => ({ page: v.page, width: v.width, rule: v.rule, impact: v.impact, bug: bug(v), targets: v.targets }))
    .concat(kept)
    .sort(order);
  writeFileSync(file, JSON.stringify({ known: list }, null, 2) + "\n");
  return list.length;
}
