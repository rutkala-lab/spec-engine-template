import type { Tree } from './tree.js';
import { fault } from './rules.js';

export interface Study { build: string[]; reuse: string[]; take: string[]; faults: string[] }

/**
 * `feasibility.md`, one line for each feature of the specification, and one for each requirement on the whole product:
 * `- Module: Feature | build | why`, `- Module: Feature | reuse other-product | why`
 * or `- SEC-01 | take Name of the part | why | licence | cost | https://...`.
 * A requirement inside a feature may have a line of its own; it then goes its own way.
 */
export function reviewFeasibility(text: string, tree: Tree): Study {
  const study: Study = { build: [], reuse: [], take: [], faults: [] };
  const add = (detail: string) => study.faults.push(fault('B-15', detail));
  const features = new Map<string, string[]>(tree.modules.flatMap((m) => m.features.map((f) => [`${m.name}: ${f.name}`, f.requirements] as const)));
  const answered = new Set<string>();
  const seen = new Set<string>();
  for (const line of text.replace(/<!--[\s\S]*?-->/g, '').split('\n').filter((l) => l.startsWith('- '))) {
    const [key = '', way = '', why = '', licence = '', cost = '', link = ''] = line.slice(2).split('|').map((x) => x.trim());
    const requirements = features.get(key) ?? (tree.requirements.has(key) ? [key] : undefined);
    if (!requirements) { add(`neither a feature nor a requirement of the specification: ${key}`); continue; }
    if (seen.has(key)) add(`${key} has two lines`);
    seen.add(key);
    for (const r of requirements) answered.add(r);
    if (!why) add(`${key}: "${way}" without a reason`);
    if (way === 'build') study.build.push(key);
    else if (/^reuse \S/.test(way)) study.reuse.push(`${key} | ${way}`);
    else if (/^take \S/.test(way)) {
      if (!licence || !cost || !/^https:\/\/\S+$/.test(link)) add(`${key}: "${way}" needs the licence, the cost and a link`);
      study.take.push(`${key} | ${way} | ${licence} | ${cost}`);
    } else add(`${key}: the way is build, reuse <our product> or take <part of others>, not "${way}"`);
  }
  for (const id of tree.requirements.keys()) if (!answered.has(id)) add(`${id} has no way: nobody decided whether to build, reuse or take it`);
  return study;
}

/** What the owner sees before he approves the design. */
export function printStudy(s: Study): void {
  console.log(`${s.build.length} lines are built, ${s.reuse.length} reused from our products, ${s.take.length} taken from others. Each keeps its requirements, so each keeps its issues`);
  for (const l of [...s.reuse, ...s.take]) console.log(`  ${l}`);
}
