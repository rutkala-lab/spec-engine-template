import { SEVERITIES, type Severity } from './ticket/format.js';
import type { State } from './state.js';

export interface Queued {
  number: number;
  state: State;
  severity: Severity;
  /** owner's priority label P1..P3; lower goes first */
  priority?: number;
  blockedBy: number[];
  /** everything it changes, creates or removes */
  files: string[];
  /** an undo that failed: the live product may be broken, so nothing starts until the owner takes the label away */
  halts?: boolean;
}

export interface Switches { paused: boolean; stopped: boolean }

/** How many tickets stand one behind the other after each one. The longest row decides when the backlog is finished. */
function rows(tickets: Queued[]): Map<number, number> {
  const behind = new Map<number, number[]>();
  for (const t of tickets) for (const n of t.blockedBy) behind.set(n, [...(behind.get(n) ?? []), t.number]);
  const found = new Map<number, number>();
  const row = (n: number): number => {
    if (!found.has(n)) {
      found.set(n, 0); // a ring, which the review of the backlog refuses, ends here
      found.set(n, 1 + Math.max(0, ...(behind.get(n) ?? []).map(row)));
    }
    return found.get(n)!;
  };
  for (const t of tickets) row(t.number);
  return found;
}

/** Their files are changed in an open pull request, or soon will be. */
const HOLDS: State[] = ['working', 'waiting-quota', 'waiting-owner', 'merged'];

/**
 * The tickets to start now, at most `places` in work at once. Two tickets that change the same file never run together:
 * the second would be written against a text that is gone when it merges.
 */
export function pickNext(tickets: Queued[], switches: Switches, places = 1): number[] {
  if (switches.paused || switches.stopped || tickets.some((t) => t.halts)) return [];
  const free = places - tickets.filter((t) => t.state === 'working').length;
  // A merged ticket is part of the code, so what waits for it may start before it is live.
  const merged = new Set(tickets.filter((t) => t.state === 'merged' || t.state === 'live').map((t) => t.number));
  const row = rows(tickets);
  const rank = (t: Queued) => [t.priority ?? Number.MAX_SAFE_INTEGER, SEVERITIES.indexOf(t.severity), -row.get(t.number)!, t.number];
  const compare = (a: Queued, b: Queued) => rank(a).reduce((found, x, i) => found || x - rank(b)[i]!, 0);
  const held = new Set(tickets.filter((t) => HOLDS.includes(t.state)).flatMap((t) => t.files));
  const chosen: number[] = [];
  for (const t of tickets.filter((x) => x.state === 'ready' && x.blockedBy.every((n) => merged.has(n))).sort(compare)) {
    if (chosen.length >= free) break;
    if (t.files.some((f) => held.has(f))) continue;
    chosen.push(t.number);
    t.files.forEach((f) => held.add(f));
  }
  return chosen;
}

export const priorityOf = (labels: string[]) => {
  const found = labels.map((l) => /^P([1-3])$/.exec(l)?.[1]).filter(Boolean);
  return found.length ? Math.min(...found.map(Number)) : undefined;
};
