import type { Design } from '../design.js';
import type { BacklogTicket } from '../import.js';
import { laterOf, type Releases } from './releases.js';
import { fault } from './rules.js';

export interface Heading { level: number; title: string; body: string }
export interface Feature { name: string; requirements: string[] }
export interface SpecModule { name: string; core: boolean; features: Feature[] }
export type Status = 'built' | 'change' | 'new';
export interface Requirement { id: string; text: string; status?: Status; block: string }
/** The structure of the product, read from the specification only: core and modules, features, requirements. */
export interface Tree { modules: SpecModule[]; requirements: Map<string, Requirement> }

const ID = /^(?:[-*]\s+|#+\s+|\|\s*)?[*`]*([A-Z]{1,6}-\d{1,4})\b/;
const plain = (text: string) => text.replace(/<!--[\s\S]*?-->/g, '');

/** Ids at the start of a requirement: `**BI-64 ...`, `- \`FR-001\`: ...`, `### WS-92 ...` or `| BI-64 | ...`. */
export function requirementIds(spec: string): string[] {
  return plain(spec).split('\n').flatMap((l) => ID.exec(l)?.[1] ?? []);
}

/** The body of a heading runs to the next heading of the same or a higher level, so it includes its sub-headings. */
export function headings(text: string): Heading[] {
  const lines = plain(text).split('\n');
  const at = lines.flatMap((l, i) => {
    const m = /^(#+)\s+(?:\d+(?:\.\d+)*\.?\s+)?(.+?)\s*$/.exec(l);
    return m ? [{ i, level: m[1]!.length, title: m[2]! }] : [];
  });
  return at.map((h, n) => ({ level: h.level, title: h.title, body: lines.slice(h.i + 1, at.slice(n + 1).find((x) => x.level <= h.level)?.i).join('\n') }));
}

export function readTree(spec: string): Tree {
  // Several specification files may be joined, each with its own section Functions.
  const modules = headings(spec).filter((h) => h.title === 'Functions').flatMap((h) => headings(h.body)).flatMap((h) => {
    const m = /^(Core|Module): (.+)$/.exec(h.title);
    if (!m) return [];
    const features = headings(h.body).filter((f) => f.title.startsWith('Feature: ')).map((f) => ({ name: f.title.slice('Feature: '.length), requirements: requirementIds(f.body) }));
    return [{ name: m[2]!, core: m[1] === 'Core', features }];
  });
  const requirements = new Map<string, Requirement>();
  let current: Requirement | undefined;
  for (const line of plain(spec).split('\n')) {
    const id = ID.exec(line)?.[1];
    if (id) {
      const text = line.slice(line.indexOf(id) + id.length).split('|').map((x) => x.replace(/[*`]/g, '').replace(/^[\s:.]+/, '').trim()).find(Boolean) ?? '';
      current = requirements.get(id) ?? { id, text, block: '' };
      requirements.set(id, current);
    } else if (/^#+\s/.test(line)) current = undefined;
    if (!current) continue;
    current.block += `${line}\n`;
    const status = /\bStatus:[*_]*\s*(built|change|new)\b/.exec(line)?.[1] as Status | undefined;
    if (status) current.status = status;
  }
  return { modules, requirements };
}

export const placeOf = (tree: Tree, id: string): { module: string; feature: string } | undefined => {
  for (const m of tree.modules) for (const f of m.features) if (f.requirements.includes(id)) return { module: m.name, feature: f.name };
  return undefined;
};

/** The design builds the modules of the specification, no other ones, and the core stands on its own. */
export function compareDesign(tree: Tree, design: Design): string[] {
  const faults: string[] = [];
  const core = new Set(tree.modules.filter((m) => m.core).map((m) => m.name));
  for (const m of tree.modules) if (!design.modules.some((d) => d.name === m.name)) faults.push(fault('B-11', `module of the specification is not in the design: ${m.name}`));
  for (const d of design.modules) {
    if (!tree.modules.some((m) => m.name === d.name)) faults.push(fault('B-11', `module of the design is not in the specification: ${d.name}`));
    if (core.has(d.name)) for (const other of d.mayImport) if (!core.has(other)) faults.push(fault('B-05', `core ${d.name} may not depend on module ${other}`));
  }
  return faults;
}

/** Where a ticket hangs in the tree. A requirement outside the functions (speed, security) has no feature of its own. */
export function placeFaults(t: BacklogTicket, tree: Tree): string[] {
  const module = tree.modules.find((m) => m.name === t.module);
  if (!module) return [fault('B-03', `module is not in the specification: ${t.module}`)];
  const faults = module.features.some((f) => f.name === t.feature) ? [] : [fault('B-03', `module ${t.module} has no feature "${t.feature}"`)];
  for (const r of t.requirements) {
    const place = placeOf(tree, r);
    if (place && (place.module !== t.module || place.feature !== t.feature)) faults.push(fault('B-03', `${r} belongs to ${place.module}, ${place.feature}`));
  }
  return faults;
}

/** Releases in order; inside a release the core first; the core never waits for a module. */
export function orderFaults(tickets: BacklogTicket[], tree: Tree): { ticket: string; fault: string }[] {
  const core = new Set(tree.modules.filter((m) => m.core).map((m) => m.name));
  const isCore = (t?: BacklogTicket) => !!t && core.has(t.module);
  return tickets.flatMap((t, i) => {
    const add: string[] = [];
    const before = tickets[i - 1];
    if (!Number.isInteger(t.release) || t.release < 1) add.push(fault('B-04', 'release is not a number from 1'));
    else if (before && before.release > t.release) add.push(fault('B-04', `release ${t.release} stands after release ${before.release}`));
    if (isCore(t)) {
      const module = tickets.slice(0, i).find((x) => x.release === t.release && !isCore(x));
      if (module) add.push(fault('B-05', `core stands after module ticket ${module.ticket_id} of the same release`));
      for (const d of t.depends_on) {
        const other = tickets.find((x) => x.ticket_id === d);
        if (other && !isCore(other) && other.release >= t.release) add.push(fault('B-05', `core waits for module ticket ${d}`));
      }
    }
    return add.map((text) => ({ ticket: t.ticket_id, fault: text }));
  });
}

/** The backlog as the owner sees it. Made from the specification and the backlog, never written by hand. */
export function renderTree(tree: Tree, tickets: BacklogTicket[], releases?: Releases): string {
  const later = laterOf(releases);
  const cut = (s: string) => (s.length > 140 ? `${s.slice(0, 137)}...` : s);
  const requirement = (id: string) => {
    const r = tree.requirements.get(id)!;
    const issues = tickets.filter((t) => t.requirements.includes(id)).map((t) => `    - ${t.ticket_id} ${t.title} (release ${t.release})`);
    return [`  - ${id} ${cut(r.text)}${r.status ? ` [${r.status}]` : ''}`, ...(issues.length ? issues : r.status === 'built' ? ['    - no issue, it is built'] : later.has(id) ? [] : ['    - NO ISSUE']), ...(later.has(id) ? [`    - ${issues.length ? 'more ' : ''}issues are written with release ${later.get(id)}`] : [])];
  };
  const features = tree.modules.flatMap((m) => m.features);
  const lines = ['# Backlog as a tree', '', `${tree.modules.length} modules, ${features.length} features, ${tree.requirements.size} requirements, ${tickets.length} issues.`];
  for (const m of tree.modules) {
    lines.push('', `## ${m.core ? 'Core' : 'Module'}: ${m.name}`);
    for (const f of m.features) lines.push(`- **${f.name}**`, ...f.requirements.flatMap(requirement));
  }
  const rest = [...tree.requirements.keys()].filter((id) => !placeOf(tree, id));
  if (rest.length) lines.push('', '## Requirements on the whole product', '- **Speed, security, data and others**', ...rest.flatMap(requirement));
  return `${lines.join('\n')}\n`;
}
