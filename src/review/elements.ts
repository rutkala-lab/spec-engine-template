import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { fault } from './rules.js';
import { requirementIds } from './tree.js';

/** The standard elements of one product type, one platform, or of every product (`elements/*.json`). */
export interface Element {
  id: string; group: string; name: string; level: 'mandatory' | 'to consider';
  /** `always`, or the kind of product it applies to */
  when: string;
  meaning: string;
  evidence: { where: string; quote: string; link: string }[];
}
export interface ElementSet { set: string; title: string; checked: string; note: string; elements: Element[] }

export interface Comparison { covered: string[]; elsewhere: string[]; without: string[]; faults: string[] }

const FOLDER = join(import.meta.dirname, '../../../elements');

/** The core set belongs to every product, so nobody has to name it. */
export function loadSets(names: string[], folder = FOLDER): ElementSet[] {
  const known = readdirSync(folder).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -'.json'.length));
  return [...new Set(['core', ...names])].map((name) => {
    if (!known.includes(name)) throw new Error(`no such set of elements: ${name} (there are ${known.join(', ')})`);
    return JSON.parse(readFileSync(join(folder, `${name}.json`), 'utf8')) as ElementSet;
  });
}

/**
 * `elements.md` of a product, one line for each element:
 * `- BI-01 | DAT-01, DAT-03`, `- BI-04 | from other-product | KPI-01 | DAT-01` (another
 * product of ours brings it by KPI-01, and DAT-01 of this one connects it),
 * `- CORE-12 | does not apply | reason` or `- BI-30 | not needed | reason`.
 */
export function compareElements(sets: ElementSet[], text: string, spec: string): Comparison {
  const elements = new Map(sets.flatMap((s) => s.elements).map((e) => [e.id, e]));
  const inSpec = new Set(requirementIds(spec));
  const answered = new Set<string>();
  const result: Comparison = { covered: [], elsewhere: [], without: [], faults: [] };
  const add = (detail: string) => result.faults.push(fault('B-14', detail));
  for (const line of text.replace(/<!--[\s\S]*?-->/g, '').split('\n').filter((l) => l.startsWith('- '))) {
    const [id = '', what = '', ...rest] = line.slice(2).split('|').map((x) => x.trim());
    const reason = rest.join('|').trim();
    const element = elements.get(id);
    if (!element) { add(`no such element in the sets of this product: ${id}`); continue; }
    if (answered.has(id)) add(`${id} has two lines`);
    answered.add(id);
    const title = `${id} ${element.name}`;
    if (what === 'does not apply' || what === 'not needed') {
      if (what === 'does not apply' && element.when === 'always') add(`${title} applies to every product of this type: it is covered or "not needed"`);
      if (!reason) add(`${title}: "${what}" without a reason`);
      result.without.push(`${title} | ${what} | ${reason}`);
      continue;
    }
    if (/^from [\w.-]+$/.test(what)) {
      if (!requirementIds(rest[0] ?? '').length) add(`${title}: "${what}" without the requirement over there`);
      const own = (rest[1] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
      if (!own.length) add(`${title}: "${what}" without the requirement that connects it here`);
      for (const r of own) if (!inSpec.has(r)) add(`${title}: ${r} is not a requirement of the specification`);
      result.elsewhere.push(`${title} | ${what} | ${reason}`);
      continue;
    }
    const requirements = what.split(',').map((x) => x.trim()).filter(Boolean);
    if (!requirements.length) add(`${title} names no requirement`);
    const unknown = requirements.filter((r) => !inSpec.has(r));
    for (const r of unknown) add(`${title}: ${r} is not a requirement of the specification`);
    if (requirements.length && !unknown.length) result.covered.push(title);
  }
  for (const e of elements.values()) {
    if (answered.has(e.id)) continue;
    if (e.level === 'mandatory') add(`missing: ${e.id} ${e.name}. ${e.meaning}`);
    else result.without.push(`${e.id} ${e.name} | to consider, no answer`);
  }
  return result;
}

/** What the owner sees before he approves: the count, and by name everything the product goes without. */
export function printComparison(c: Comparison): void {
  console.log(`${c.covered.length} standard elements are covered, ${c.elsewhere.length} come from another product (the requirement there is not opened by this script), the product goes without ${c.without.length}`);
  for (const w of [...c.elsewhere, ...c.without]) console.log(`  ${w}`);
}

export function main(args: string[]): number {
  const { values: v } = parseArgs({ args, options: { set: { type: 'string', multiple: true }, elements: { type: 'string' }, spec: { type: 'string', multiple: true } } });
  if (!v.elements || !v.spec?.length) {
    console.error('usage: --elements <elements.md> --spec <md>... [--set <name of a set in elements/>]...');
    return 2;
  }
  const c = compareElements(loadSets(v.set ?? []), readFileSync(v.elements, 'utf8'), v.spec.map((f) => readFileSync(f, 'utf8')).join('\n'));
  printComparison(c);
  for (const f of c.faults) console.log(f);
  console.log(`${c.faults.length} faults`);
  return c.faults.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
