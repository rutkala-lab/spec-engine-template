import type { Fault } from './backlog.js';

/** What research has to look at for every module (LIFECYCLE.md, step 2). */
export const TOPICS = ['product', 'practice', 'standard', 'layout'] as const;
type Topic = (typeof TOPICS)[number];

export interface Finding { id: string; module: string; topic: Topic; quote: string; link: string }

/**
 * Lines of the research file (templates/research.md):
 * - R-1 | basket | layout | "quoted words" | https://... | 2026-12-26
 * - none | basket | layout | reason why this module has none
 */
export function readResearch(text: string, modules: string[]): { findings: Finding[]; faults: Fault[] } {
  const findings: Finding[] = [];
  const faults: Fault[] = [];
  const covered = new Set<string>();
  const add = (fault: string) => faults.push({ ticket: 'research', fault });
  for (const line of text.replace(/<!--[\s\S]*?-->/g, '').split('\n').filter((l) => l.startsWith('- '))) {
    const found = /^- (R-\d+) \| ([^|]+) \| (\w+) \| "(.+)" \| (https?:\/\/\S+) \| \d{4}-\d{2}-\d{2}\s*$/.exec(line);
    const none = /^- none \| ([^|]+) \| (\w+) \| \S.*$/.exec(line);
    const [module, topic] = found ? [found[2]!, found[3]!] : none ? [none[1]!, none[2]!] : [];
    if (!module || !topic) add(`bad finding (it needs id, module, topic, quoted words, link and date): ${line}`);
    else if (!modules.includes(module)) add(`module is not in the initial specification: ${line}`);
    else if (!TOPICS.includes(topic as Topic)) add(`unknown topic ${topic} (use ${TOPICS.join(', ')}): ${line}`);
    else {
      covered.add(`${module}|${topic}`);
      if (!found) continue;
      if (findings.some((f) => f.id === found[1])) add(`finding id is used twice: ${found[1]}`);
      findings.push({ id: found[1]!, module, topic: topic as Topic, quote: found[4]!, link: found[5]! });
    }
  }
  for (const m of modules) for (const t of TOPICS) if (!covered.has(`${m}|${t}`)) add(`module ${m} has no ${t} research and no reason why`);
  return { findings, faults };
}

// The same places as requirementIds() in backlog.ts, table rows included.
const REQUIREMENT = /^(?:[-*]\s+|#+\s+|\|\s*)?[*`]*([A-Z]{1,6}-\d{1,4})\b/;

const split = (list: string) => list.split(',').map((s) => s.trim()).filter(Boolean);

/**
 * Every requirement names where it comes from, on a line `Source: ...`, separated by commas:
 * a finding (R-1), `issue #12`, `owner <link>`, `brief`, `existing <path or id>`, or `proposal` (the architect's own idea).
 */
export function reviewSources(spec: string, findings: Finding[]): { faults: Fault[]; proposals: string[] } {
  const faults: Fault[] = [];
  const sources = new Map<string, string[]>();
  let id: string | undefined;
  for (const line of spec.split('\n')) {
    const source = /^\s*(?:[-*]\s+)?[*_]*Source:[*_]*\s*(.*)$/.exec(line);
    if (source) {
      if (id) sources.get(id)!.push(...split(source[1]!));
      continue;
    }
    const start = REQUIREMENT.exec(line)?.[1];
    if (start) {
      sources.set((id = start), sources.get(start) ?? []);
      const inRow = line.startsWith('|') ? /Source:\s*([^|]*)/.exec(line)?.[1] : undefined;
      if (inRow) sources.get(id)!.push(...split(inRow));
    }
  }
  const proposals: string[] = [];
  for (const [requirement, named] of sources) {
    if (!named.length) faults.push({ ticket: requirement, fault: 'names no source' });
    for (const s of named) {
      if (s === 'proposal') proposals.push(requirement);
      else if (/^R-\d+$/.test(s)) {
        if (!findings.some((f) => f.id === s)) faults.push({ ticket: requirement, fault: `source is not in the research: ${s}` });
      } else if (!/^(brief|issue #\d+|owner https?:\/\/\S+|existing \S.*)$/.test(s)) {
        faults.push({ ticket: requirement, fault: `unknown source: ${s}` });
      }
    }
  }
  return { faults, proposals };
}
