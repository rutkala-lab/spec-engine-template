import type { State } from './steps.js';
import { headings, readTree, type Tree } from '../review/tree.js';

/** Section names of `.spec-engine/01_SRS_ISO29148.md`: clause 9.6 of ISO/IEC/IEEE 29148:2018, and ours (STANDARDS.md). */
export const SECTIONS = [
  'Purpose', 'Scope', 'Product perspective', 'Product functions', 'User characteristics', 'Limitations', 'Assumptions and dependencies',
  'Apportioning of requirements', 'Definitions', 'References', 'External interfaces', 'Functions', 'Usability requirements', 'Performance requirements',
  'Logical database requirements', 'Design constraints', 'Standards compliance', 'Software system attributes',
  'Compatibility', 'Reliability', 'Security', 'Maintainability', 'Flexibility', 'Safety',
  'Operation, maintenance and retirement', 'Verification', 'Supporting information',
];

// Phrases nobody can test. Kept short on purpose: longer word lists refuse too much good text.
const VAGUE = /\b(user[- ]friendly|easy to use|cost[- ]effective|as far as possible|almost always)\b/i;

const written = (body: string) => body.split('\n').some((l) => l.trim() && !/^(#+\s|-{3,}\s*$)/.test(l));
const reasonless = (body: string) => /^\s*not applicable\b[\s:.]*$/i.test(body);

export function reviewSections(spec: string, modules: string[], kind: State['kind'], dropped: string[] = []): string[] {
  const all = headings(spec);
  const faults: string[] = [];
  let last = -1;
  for (const title of SECTIONS) {
    const found = all.flatMap((h, i) => (h.title === title ? [i] : []));
    if (!found.length) faults.push(`section is missing: ${title}`);
    else if (found.length > 1) faults.push(`section is there twice: ${title}`);
    else {
      const { body } = all[found[0]!]!;
      if (!written(body)) faults.push(`section is empty: ${title}`);
      else if (reasonless(body)) faults.push(`section does not apply, but gives no reason: ${title}`);
      if (found[0]! < last) faults.push(`section is not in the order of the skeleton: ${title}`);
      last = found[0]!;
    }
  }
  const tree = readTree(spec);
  faults.push(...reviewTree(tree, modules, dropped));
  for (const r of tree.requirements.values()) {
    const vague = VAGUE.exec(r.block)?.[0];
    if (vague) faults.push(`${r.id}: nobody can test "${vague}"`);
    if (kind !== 'existing') continue;
    if (!r.status) faults.push(`${r.id} does not say whether it is built (Status: built, change or new)`);
    else if (r.status === 'built' && !/Source:.*\bexisting \S/.test(r.block)) faults.push(`${r.id} is called built, but names nothing that exists as its source`);
  }
  return faults;
}

/** Core, then modules; each has features, each feature has requirements. */
function reviewTree(tree: Tree, modules: string[], dropped: string[]): string[] {
  const faults: string[] = [];
  const names = tree.modules.map((m) => m.name);
  for (const m of modules) if (!names.includes(m) && !dropped.includes(m)) faults.push(`module has no functions: ${m}`);
  for (const n of new Set(names)) {
    if (!modules.includes(n)) faults.push(`module is not in the initial specification or the research: ${n}`);
    else if (dropped.includes(n)) faults.push(`module was dropped in questions.md and still has functions: ${n}`);
    if (names.indexOf(n) !== names.lastIndexOf(n)) faults.push(`module is there twice: ${n}`);
  }
  if (tree.modules.some((m, i) => m.core && tree.modules[i - 1]?.core === false)) faults.push('core comes before the modules');
  const seen = new Set<string>();
  for (const m of tree.modules) {
    if (!m.features.length) faults.push(`module has no feature: ${m.name}`);
    const features = m.features.map((f) => f.name);
    for (const f of new Set(features.filter((x, i) => features.indexOf(x) !== i))) faults.push(`feature is there twice: ${m.name}, ${f}`);
    for (const f of m.features) {
      if (!f.requirements.length) faults.push(`feature has no requirement: ${m.name}, ${f.name}`);
      for (const id of f.requirements) {
        if (seen.has(id)) faults.push(`requirement is there twice: ${id}`);
        seen.add(id);
      }
    }
  }
  return faults;
}

/** A function that hangs in no feature. */
export function looseFunctions(spec: string): string[] {
  const { modules } = readTree(spec);
  const placed = new Set(modules.flatMap((m) => m.features.flatMap((f) => f.requirements)));
  const functions = headings(spec).find((h) => h.title === 'Functions')?.body ?? '';
  return [...readTree(functions).requirements.keys()].filter((id) => !placed.has(id)).map((id) => `${id} is in no feature`);
}
