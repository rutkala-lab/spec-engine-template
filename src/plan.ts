import type { BacklogTicket } from './import.js';
import { isList, isProof, pendingOf } from './review/proof.js';
import { knotOf, partnersOf } from './round/together.js';

/**
 * The execution plan of a backlog (design, L-30). It is made before anything runs, as a database makes the plan of a
 * query: which tickets really need each other, what is written side by side, and what goes live together.
 */

/**
 * Why one ticket waits for another:
 * - `first`: the other one makes something every test needs, such as the store the tests run in
 * - `file`: both change the same file
 * - `reads`: this one reads a file the other one makes, and nobody agreed yet what stands in it
 * - `order`: nothing in common; the other one only has to go live first
 */
export type LinkKind = 'first' | 'file' | 'reads' | 'order';
export interface Link { from: string; to: string; kind: LinkKind }

export interface Round {
  /** written and tested side by side, on top of everything written in the rounds before */
  write: string[];
  /** goes live at the end of the round, as one group: everything they need is live or in the group */
  merge: string[];
}

export interface Plan { rounds: Round[]; links: Link[]; /** open tickets that go live as one */ together?: string[][] }

export interface PlanFacts {
  /** tickets that are live already */
  done: Set<string>;
  /** tickets the settings of the product put first */
  first: string[];
  /** a file that is not written yet, but its names and columns are fixed */
  agreed(path: string): boolean;
}

/** Where the agreed names of a file stand until the file itself is written. */
export const agreedOf = (path: string) => `.assembly/agreed/${path}`;

/** Are its names fixed? A finished list that waits says them itself. */
export const isAgreed = (path: string, has: (path: string) => boolean): boolean => has(agreedOf(path)) || (isList(path) && has(pendingOf(path)));

export class PlanError extends Error {}

/** What a ticket writes. Its scenario checks are its own and stand in nobody's way. */
const writes = (t: BacklogTicket) => new Set([...t.target_files, ...t.remove].filter((f) => !isProof(f)));
const meet = (a: Set<string>, b: Set<string>) => [...a].filter((f) => b.has(f));

export const linkKind = (made: Set<string>, mine: Set<string>, read: string[], agreed: (path: string) => boolean): LinkKind =>
  meet(made, mine).length ? 'file' : read.some((f) => made.has(f) && !agreed(f)) ? 'reads' : 'order';

export function linksOf(tickets: BacklogTicket[], facts: PlanFacts): Link[] {
  const byId = new Map(tickets.map((t) => [t.ticket_id, t]));
  return tickets.flatMap((to) => to.depends_on.flatMap((id): Link[] => {
    const from = byId.get(id);
    if (!from) return [];
    return [{ from: id, to: to.ticket_id, kind: facts.first.includes(id) ? 'first' : linkKind(writes(from), writes(to), to.read, facts.agreed) }];
  }));
}

/** The largest group that needs nothing outside itself. */
export function wholeGroup<T>(from: T[], needs: (one: T) => T[]): Set<T> {
  const group = new Set(from);
  for (let size = -1; size !== group.size;) {
    size = group.size;
    for (const one of group) if (needs(one).some((x) => !group.has(x))) group.delete(one);
  }
  return group;
}

export function planOf(all: BacklogTicket[], facts: PlanFacts): Plan {
  const tickets = all.filter((t) => !facts.done.has(t.ticket_id));
  const byId = new Map(tickets.map((t) => [t.ticket_id, t]));
  const known = new Set(all.map((t) => t.ticket_id));
  for (const t of tickets) for (const d of t.depends_on) if (!known.has(d)) throw new PlanError(`${t.ticket_id} waits for ${d}, which is not in the backlog`);
  const links = linksOf(tickets, facts);
  const behind = new Map<string, string[]>();
  for (const l of links) behind.set(l.from, [...(behind.get(l.from) ?? []), l.to]);
  const rows = new Map<string, number>();
  const row = (id: string, path: string[] = []): number => {
    if (path.includes(id)) throw new PlanError(`these tickets wait for each other: ${[...path.slice(path.indexOf(id)), id].join(', ')}`);
    if (!rows.has(id)) rows.set(id, 1 + Math.max(0, ...(behind.get(id) ?? []).map((x) => row(x, [...path, id]))));
    return rows.get(id)!;
  };
  for (const id of byId.keys()) row(id);
  // The longest row decides when the backlog is finished, so it goes first.
  const queue = [...byId.keys()].sort((a, b) => row(b) - row(a) || (a < b ? -1 : 1));
  const needs = new Map<string, Set<string>>(queue.map((id) => [id, new Set(links.filter((l) => l.to === id).map((l) => l.from))]));
  const before = new Map<string, string[]>(queue.map((id) => [id, links.filter((l) => l.to === id).map((l) => l.from)]));
  const partners = partnersOf(tickets.map((t) => [t.ticket_id, (t.lands_with ?? []).filter((x) => byId.has(x))] as const));
  for (const id of queue) for (const x of partners(id)) needs.get(id)!.add(x);
  const together = [...new Set(queue.map((id) => [...knotOf(id, partners)].sort().join(' ')))].filter((k) => k.includes(' ')).sort().map((k) => k.split(' '));
  const written = new Set<string>();
  const live = new Set<string>();
  const lastWriter = new Map<string, string>();
  const rounds: Round[] = [];
  while (live.size < byId.size) {
    const taken = new Set<string>();
    const write: string[] = [];
    for (const id of queue) {
      if (written.has(id) || !before.get(id)!.every((x) => written.has(x))) continue;
      const files = writes(byId.get(id)!);
      if (meet(files, taken).length) continue;
      write.push(id);
      for (const f of files) taken.add(f);
    }
    for (const id of write) {
      written.add(id);
      // It was written on top of the last change of the same file, so it cannot go live without that one.
      for (const f of writes(byId.get(id)!)) {
        const last = lastWriter.get(f);
        if (last) needs.get(id)!.add(last);
        lastWriter.set(f, id);
      }
    }
    const group = wholeGroup([...written].filter((id) => !live.has(id)), (id) => [...needs.get(id)!].filter((x) => !live.has(x)));
    for (const id of group) live.add(id);
    rounds.push({ write, merge: queue.filter((id) => group.has(id)) });
  }
  return { rounds, links, ...(together.length ? { together } : {}) };
}

/** The document of the product that holds the hierarchy; the step that writes its workflow writes it too. */
export const PLAN = '.assembly/plan.md';

export interface Hierarchy {
  /** what can be worked on at the same time: nothing in a step waits for another one of the same step */
  steps: string[][];
  /** how many wait for it, directly or behind others */
  behind: Map<string, number>;
  waitsFor: Map<string, string[]>;
}

/**
 * Which issue waits for which, and how many can be worked on at the same time. A mandatory part of every plan (owner, 29 Dec
 * 2026), because it shows what holds the most back. Issues that change the same file without a link are not counted here.
 */
export function hierarchyOf(plan: Plan, without: LinkKind[] = []): Hierarchy {
  const ids = plan.rounds.flatMap((r) => r.write);
  const links = plan.links.filter((l) => !without.includes(l.kind) && ids.includes(l.from) && ids.includes(l.to));
  const list = (from: 'from' | 'to', to: 'from' | 'to') => new Map(ids.map((id) => [id, links.filter((l) => l[from] === id).map((l) => l[to])]));
  const waitsFor = list('to', 'from');
  const next = list('from', 'to');
  const step = new Map<string, number>();
  const stepOf = (id: string): number => step.get(id) ?? (step.set(id, 1 + Math.max(-1, ...waitsFor.get(id)!.map(stepOf))), step.get(id)!);
  const steps: string[][] = [];
  for (const id of ids) (steps[stepOf(id)] ??= []).push(id);
  const all = (id: string, seen = new Set<string>()): Set<string> => {
    for (const x of next.get(id)!) if (!seen.has(x)) all(x, seen.add(x));
    return seen;
  };
  const behind = new Map(ids.map((id) => [id, all(id).size]));
  for (const s of steps) s.sort((a, b) => behind.get(b)! - behind.get(a)! || (a < b ? -1 : 1));
  return { steps, behind, waitsFor };
}

/** The hierarchy as a document of the product. */
export function hierarchyText(plan: Plan, titles: Map<string, string>, numbers: Record<string, number>, left: string[] = []): string {
  const { steps, behind, waitsFor } = hierarchyOf(plan);
  const loose = hierarchyOf(plan, ['order']).steps;
  const count = steps.flat().length;
  const order = plan.links.filter((l) => l.kind === 'order' && behind.has(l.from) && behind.has(l.to)).length;
  const at = (id: string) => (numbers[id] ? `#${numbers[id]}` : id);
  const cell = (text: string) => text.replaceAll('|', '\\|');
  return `${[
    '# Which issue waits for which', '',
    'Written by the assembly line with the workflow of the backlog (src/plan.ts there). A change of the backlog writes it again.', '',
    `${count} open issues in ${steps.length} steps. ${steps[0]?.length ?? 0} can be worked on at the same time now.`,
    `${order} links join two issues that share no file. Without them it would be ${loose[0]?.length ?? 0} at the same time and ${loose.length} steps, so each of these links needs a reason.`,
    ...(plan.together ?? []).map((k) => `Tested and live as one: ${k.map(at).join(', ')}.`), '',
    '| Step | Issues at the same time |', '| ---: | ---: |', ...steps.map((s, i) => `| ${i + 1} | ${s.length} |`), '',
    ...steps.flatMap((s, i) => [`## Step ${i + 1}`, '', '| Issue | | Wait behind it | Waits for |', '| --- | --- | ---: | --- |',
      ...s.map((id) => `| ${at(id)} | ${cell(titles.get(id) ?? id)} | ${behind.get(id)} | ${waitsFor.get(id)!.map(at).join(', ')} |`), '']),
    ...(left.length ? ['## Not in this part', '', `${left.length} open issues of the backlog wait for a later part. The backlog is done when these are closed too.`, '', ...left.map((id) => `- ${at(id)} ${titles.get(id) ?? ''}`.trimEnd())] : []),
  ].join('\n').trimEnd()}\n`;
}

/** The plan in words, for the summary of a run. */
export function renderPlan(plan: Plan, left: string[] = []): string {
  const count = (kind: LinkKind) => plan.links.filter((l) => l.kind === kind).length;
  const all = plan.rounds.reduce((n, r) => n + r.write.length, 0);
  const { steps, behind } = hierarchyOf(plan);
  const most = [...behind].filter(([, n]) => n).sort((a, b) => b[1] - a[1]).slice(0, 10);
  return [
    `${all} issues in ${plan.rounds.length} rounds`, '',
    '| Round | Written side by side | Live at its end |', '| ---: | ---: | ---: |',
    ...plan.rounds.map((r, i) => `| ${i + 1} | ${r.write.length} | ${r.merge.length} |`), '',
    `At the same time, step by step: ${steps.map((s) => s.length).join(', ')}. Most wait behind: ${most.map(([id, n]) => `${id} (${n})`).join(', ') || 'none'}.`,
    `Links between open issues: ${count('order')} fix only the order of going live, ${count('reads')} wait for the names in a file, ${count('file')} change the same file, ${count('first')} need what comes first.`,
    ...(plan.together ?? []).map((k) => `Tested and live as one: ${k.join(', ')}`),
    ...(left.length ? [`Not in this part, ${left.length} open issues: ${left.join(', ')}`] : []),
  ].join('\n');
}
