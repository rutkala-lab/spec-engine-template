import type { BacklogTicket } from '../import.js';
import { fault } from './rules.js';
import type { Tree } from './tree.js';

/**
 * `releases.json` of a change folder: the issues of a large product are written and approved one release at a time.
 * Without the file the backlog holds every release at once.
 */
export interface Releases {
  /** the last release whose issues are written */
  written: number;
  /** by the number of a later release: the requirements whose issues are written then */
  later: Record<string, string[]>;
}

export function readReleases(text: string): Releases {
  const bad = (why: string) => new Error(`releases.json: ${why}`);
  const root = JSON.parse(text) as Releases;
  const unknown = Object.keys(root).find((k) => k !== 'written' && k !== 'later');
  if (unknown) throw bad(`unknown field: ${unknown}`);
  if (!Number.isInteger(root.written) || root.written < 1) throw bad('written is the number of a release, from 1');
  if (typeof root.later !== 'object' || root.later === null || Array.isArray(root.later)) throw bad('later names each later release with a list of requirements');
  for (const [n, ids] of Object.entries(root.later)) {
    if (!/^[1-9]\d*$/.test(n) || Number(n) <= root.written) throw bad(`release ${n} is not a later one than ${root.written}`);
    if (!Array.isArray(ids) || !ids.length || ids.some((id) => typeof id !== 'string')) throw bad(`release ${n} has no list of requirements`);
  }
  return root;
}

/** The release that writes the issues of a requirement, for those that wait. */
export const laterOf = (r?: Releases): Map<string, number> => new Map(Object.entries(r?.later ?? {}).flatMap(([n, ids]) => ids.map((id): [string, number] => [id, Number(n)])));

/**
 * Every requirement has issues now or stands in one later release, so none is lost between two approvals. One that a release
 * builds only in part, such as speed or security, may do both: it has issues and still names the release with the rest.
 */
export function releaseFaults(r: Releases, tickets: BacklogTicket[], tree: Tree): { ticket: string; fault: string }[] {
  const faults: { ticket: string; fault: string }[] = [];
  const add = (ticket: string, text: string) => faults.push({ ticket, fault: text });
  for (const t of tickets) if (t.release > r.written) add(t.ticket_id, fault('B-04', `it is of release ${t.release}, and releases.json says the issues are written up to release ${r.written}`));
  if (!tickets.some((t) => t.release === r.written)) add('backlog', fault('B-04', `release ${r.written} has no issue`));
  const seen = new Set<string>();
  for (const id of Object.values(r.later).flat()) {
    const requirement = tree.requirements.get(id);
    if (seen.has(id)) add('releases', fault('B-06', `${id} stands there twice`));
    else if (!requirement) add('releases', fault('B-06', `${id} is not in the specification`));
    else if (requirement.status === 'built') add('releases', fault('B-06', `${id} is built already`));
    seen.add(id);
  }
  return faults;
}
