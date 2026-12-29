import type { Fault } from './backlog.js';
import { modulesOf } from '../gates/steps.js';

/** What research has to look at for every module (LIFECYCLE.md, step 2). */
export const TOPICS = ['product', 'practice', 'standard', 'layout'] as const;
type Topic = (typeof TOPICS)[number];

export interface Finding { id: string; module: string; topic: Topic; quote: string; link: string }

/** Words that put research off. "Searched, nothing found" is a reason when it says where. */
const NO_REASON = /^(not (yet )?(done|researched|searched|checked)( yet)?|to ?do|later|tbd|open|unknown|none|n\/a|the old version stays|(searched, )?(nothing|no sources?)( was| were)?( found)?( yet)?)[.!]?$|\bto (do|be done) (later|before|after)\b|\bno sources?\b.*\b(yet|looked for)\b/i;

/**
 * Lines of the research file (templates/research.md):
 * - R-1 | basket | layout | "quoted words" | https://... | 2026-12-26
 * - none | basket | layout | reason why this module has none
 * A module the research adds is `## Module: name` with `Source: R-1` below it, and is researched like the others.
 */
export function readResearch(text: string, initial: string[]): { findings: Finding[]; faults: Fault[] } {
  const findings: Finding[] = [];
  const faults: Fault[] = [];
  const covered = new Set<string>();
  const add = (fault: string) => faults.push({ ticket: 'research', fault });
  const added = modulesOf(text);
  const modules = [...new Set([...initial, ...added])];
  for (const line of text.replace(/<!--[\s\S]*?-->/g, '').split('\n').filter((l) => l.startsWith('- '))) {
    const found = /^- (R-\d+) \| ([^|]+) \| (\w+) \| "(.+)" \| (https?:\/\/\S+) \| \d{4}-\d{2}-\d{2}\s*$/.exec(line);
    const none = /^- none \| ([^|]+) \| (\w+) \| (\S.*)$/.exec(line);
    const [module, topic] = found ? [found[2]!, found[3]!] : none ? [none[1]!, none[2]!] : [];
    if (!module || !topic) add(`bad finding (it needs id, module, topic, quoted words, link and date): ${line}`);
    else if (!modules.includes(module)) add(`module is not in the initial specification, and the research does not add it: ${line}`);
    else if (!TOPICS.includes(topic as Topic)) add(`unknown topic ${topic} (use ${TOPICS.join(', ')}): ${line}`);
    else {
      covered.add(`${module}|${topic}`);
      if (!found) {
        if (NO_REASON.test(none![3]!.trim())) add(`this is no reason why the topic needs no research (nothing found? say where was searched): ${line}`);
        continue;
      }
      if (findings.some((f) => f.id === found[1])) add(`finding id is used twice: ${found[1]}`);
      findings.push({ id: found[1]!, module, topic: topic as Topic, quote: found[4]!, link: found[5]! });
    }
  }
  for (const part of text.split(/^(?=## )/m).filter((x) => x.startsWith('## Module: '))) {
    const from = /^Source: (R-\d+)\s*$/m.exec(part)?.[1];
    if (!from || !findings.some((f) => f.id === from)) add(`added module names no finding it comes from: ${modulesOf(part)[0]}`);
  }
  for (const m of modules) for (const t of TOPICS) if (!covered.has(`${m}|${t}`)) add(`module ${m} has no ${t} research and no reason why`);
  return { findings, faults };
}

// The same places as requirementIds() in tree.ts, table rows included.
const REQUIREMENT = /^(?:[-*]\s+|#+\s+|\|\s*)?[*`]*([A-Z]{1,6}-\d{1,4})\b/;

const split = (list: string) => list.split(',').map((s) => s.trim()).filter(Boolean);

/** One message or one answered card, not a whole project and not a file, which anyone may have written. */
const OWNER_LINKS = [
  /^https:\/\/claude\.ai\/(code\/project\/\S*\bcmsg_\w+|code\/session_\w+|chat\/[\w-]+|share\/[\w-]+)/,
  /^https:\/\/github\.com\/[^/]+\/[^/]+\/(issues|pull|discussions)\/\d+\S*#(issuecomment-|discussioncomment-|discussion_r|pullrequestreview-)\d+$/,
  /^https:\/\/[\w-]+\.slack\.com\/archives\/\w+\/p\d+/,
];
export const ownerFault = (link: string): string | undefined => (OWNER_LINKS.some((l) => l.test(link)) ? undefined
  : `this link is not a message or an answered card of the owner: ${link}`);
/** Said wherever the owner's words are counted. */
export const NOT_PROVEN = 'Not proven: that the owner wrote the linked message, and that it says what the requirement says. A script does not open the links.';

/** What stands behind each requirement. The first kind that fits counts, so one with a finding and a proposal is a finding. */
export function countSources(sources: Map<string, string[]>, findings: Finding[]) {
  const kinds = { owner: [] as string[], outside: [] as string[], issue: [] as string[], existing: [] as string[], proposal: [] as string[], nothing: [] as string[] };
  for (const [id, named] of sources) {
    const has = (test: (s: string) => boolean) => named.some(test);
    const kind = has((s) => s === 'brief' || (s.startsWith('owner ') && !ownerFault(s.slice(6)))) ? 'owner'
      : has((s) => findings.some((f) => f.id === s)) ? 'outside'
        : has((s) => /^issue #\d+$/.test(s)) ? 'issue'
          : has((s) => s.startsWith('existing ')) ? 'existing'
            : has((s) => s === 'proposal') ? 'proposal' : 'nothing';
    kinds[kind].push(id);
  }
  return kinds;
}

/**
 * Every requirement names where it comes from, on a line `Source: ...`, separated by commas:
 * a finding (R-1), `issue #12`, `owner <link>`, `brief`, `existing <path or id>`, or `proposal` (the architect's own idea).
 */
export function reviewSources(spec: string, findings: Finding[]): { faults: Fault[]; proposals: string[]; sources: Map<string, string[]>; unowned: Fault[] } {
  const faults: Fault[] = [];
  const unowned: Fault[] = [];
  const sources = new Map<string, string[]>();
  let id: string | undefined;
  for (const line of spec.replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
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
      } else if (s.startsWith('owner ')) {
        const fault = ownerFault(s.slice(6));
        if (fault) unowned.push({ ticket: requirement, fault });
      }
    }
  }
  return { faults, proposals, sources, unowned };
}
