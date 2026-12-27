import type { BacklogTicket } from './import.js';
import { isList, isProof, pendingOf } from './review/proof.js';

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

export interface Plan { rounds: Round[]; links: Link[] }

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
  const before = new Map<string, string[]>(queue.map((id) => [id, links.filter((l) => l.to === id && l.kind !== 'order').map((l) => l.from)]));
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
  return { rounds, links };
}

/** The plan in words, for the summary of a run. */
export function renderPlan(plan: Plan): string {
  const count = (kind: LinkKind) => plan.links.filter((l) => l.kind === kind).length;
  const all = plan.rounds.reduce((n, r) => n + r.write.length, 0);
  return [
    `${all} issues in ${plan.rounds.length} rounds`, '',
    '| Round | Written side by side | Live at its end |', '| ---: | ---: | ---: |',
    ...plan.rounds.map((r, i) => `| ${i + 1} | ${r.write.length} | ${r.merge.length} |`), '',
    `Links between open issues: ${count('order')} fix only the order of going live, ${count('reads')} wait for the names in a file, ${count('file')} change the same file, ${count('first')} need what comes first.`,
  ].join('\n');
}
