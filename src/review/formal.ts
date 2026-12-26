import { inside } from '../design.js';
import { readTicket, type Ticket } from '../ticket/format.js';

export interface RepoFacts {
  fileExists(path: string): boolean;
  specIds: Set<string>;
  isMerged(issue: number): boolean;
  /** true when `.assembly/samples/<source>/` holds a test sample */
  hasSample?(source: string): boolean;
}

export interface FormalReview {
  ticket?: Ticket;
  /** every fault a rework may correct */
  failures: string[];
  /** tickets not merged yet: this one waits, and there is nothing to rework */
  blockedBy: number[];
  ready: boolean;
  /** touched sources with no test sample: the change cannot be proven, so the owner merges it (DFR-005) */
  noSample: string[];
}

/** The sources the files belong to: each pattern holds `<source>` once, and `*` / `**` as in the merge rules. */
function sourcesOf(files: string[], patterns: string[]): string[] {
  const regexes = patterns.map((pattern) => {
    const source = pattern
      .replace(/[.+^${}()|[\]\\?]/g, '\\$&')
      .replace(/\*\*\/|\*\*|\*/g, (m) => (m === '**/' ? '(?:.*/)?' : m === '**' ? '.*' : '[^/]*'))
      .replace('<source>', '([^/]+?)');
    return new RegExp(`^${source}$`);
  });
  const found = files.flatMap((f) => regexes.map((r) => r.exec(f)?.[1]).filter((s) => s !== undefined));
  return [...new Set(found)].sort();
}

export function formalReview(body: string, facts: RepoFacts, sourcePaths: string[] = []): FormalReview {
  const { ticket, faults } = readTicket(body);
  const failures = [...faults];
  for (const f of ticket.change) if (!facts.fileExists(f)) failures.push(`file to change does not exist: ${f}`);
  for (const f of ticket.create) if (facts.fileExists(f)) failures.push(`new file already exists: ${f}`);
  for (const f of ticket.read) if (!facts.fileExists(f)) failures.push(`file to read does not exist: ${f}`);
  const listed = [...ticket.change, ...ticket.create, ...ticket.read];
  for (const f of ticket.remove) {
    if (!facts.fileExists(f)) failures.push(`file to remove does not exist: ${f}`);
    for (const other of listed) if (inside(other, f)) failures.push(`${other} is removed with ${f} and also used`);
  }
  if (ticket.divide.length > 1) failures.push('a ticket divides one file');
  for (const f of ticket.divide) if (!ticket.change.includes(f)) failures.push(`file to divide is not among the files to change: ${f}`);
  if (ticket.divide.length && !ticket.create.length) failures.push('a ticket that divides a file creates at least one new file');
  const twice = [...listed, ...ticket.remove].filter((f, i, all) => all.indexOf(f) !== i);
  for (const f of new Set(twice)) failures.push(`file is named twice: ${f}`);
  const ids = ticket.scenarios.map((s) => s.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) failures.push(`scenario id is used twice: ${id}`);
  if (!ticket.change.length && !ticket.create.length && !ticket.remove.length) failures.push('no files named');
  for (const f of [...listed, ...ticket.remove]) {
    if (f.startsWith('/') || f.split('/').includes('..')) failures.push(`path leaves the repo: ${f}`);
  }
  if (!ticket.requirements.length) failures.push('no requirement named');
  for (const r of ticket.requirements) if (!facts.specIds.has(r)) failures.push(`requirement is not in the spec: ${r}`);
  const blockedBy = ticket.blockedBy.filter((n) => !facts.isMerged(n));
  const noSample = sourcesOf([...ticket.change, ...ticket.create], sourcePaths).filter((s) => !facts.hasSample?.(s));
  return { ticket, failures, blockedBy, ready: !failures.length && !blockedBy.length, noSample };
}
