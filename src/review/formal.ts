import { inside } from '../design.js';
import { fault, OPEN_WORDS } from './rules.js';
import { readTicket, type Ticket } from '../ticket/format.js';

export interface RepoFacts {
  fileExists(path: string): boolean;
  /** the names in this file, which another issue makes, are written down */
  agreed?(path: string): boolean;
  specIds: Set<string>;
  isMerged(issue: number): boolean;
  /** true when `.assembly/samples/<source>/` holds a test sample */
  hasSample?(source: string): boolean;
}

export interface FormalReview {
  ticket?: Ticket;
  /** every fault a rework may correct */
  failures: string[];
  /** rule F-15. Tickets not merged yet: this one waits, and there is nothing to rework */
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

const OPEN = new RegExp(`\\b(?:${OPEN_WORDS.map((w) => w.replace(/[- ]/g, '[- ]')).join('|')})\\b`, 'gi');

/** Examples and quoted words are data, not instructions. */
function openWords(t: Ticket): string[] {
  const texts = [t.goal, ...t.scenarios.flatMap((s) => [s.given, s.when, s.then])];
  return [...new Set(texts.flatMap((x) => x.replace(/"[^"]*"|`[^`]*`/g, '').match(OPEN) ?? []))];
}

/** A file somebody has to start or import. Tests are started by the checks of the product. */
export const isProgram = (f: string) =>
  /\.(py|[cm]?[jt]sx?|sh)$/.test(f) && !/(^|\/)(proofs?|tests?|__tests__)\//.test(f) && !/(^|\/)(test_[^/]*|[^/]*(\.test|\.spec|_test)\.\w+|__init__\.py)$/.test(f);

const BY_HAND = /^by hand: \S/;
/** A starter that is no file and no command is the id of a later ticket. */
export const isTicketId = (s: string) => /^[A-Za-z][\w-]*-\d+$/.test(s);

/** The most harmful fault of the first full backlog: a program that passes its own test and that nothing ever starts. */
function startFaults(t: Ticket): string[] {
  const programs = t.create.filter(isProgram);
  if (!programs.length) return t.startedBy.length ? [fault('F-14', 'names a starter, but creates no program')] : [];
  if (!t.startedBy.length) return [fault('F-14', `nothing starts ${programs.join(', ')}`)];
  const mine = [...t.change, ...t.create, ...t.read];
  return t.startedBy.filter((s) => !BY_HAND.test(s) && !isTicketId(s)).flatMap((s) => {
    if (programs.includes(s)) return [fault('F-14', `a new program cannot start itself: ${s}`)];
    if (/\.(md|txt)$/.test(s)) return [fault('F-14', `a document starts nothing: ${s}`)];
    return mine.includes(s) ? [] : [fault('F-14', `the starter is not among the files of the ticket: ${s}`)];
  });
}

export function formalReview(body: string, facts: RepoFacts, sourcePaths: string[] = []): FormalReview {
  const { ticket, faults } = readTicket(body);
  const failures = [...faults];
  for (const f of ticket.change) if (!facts.fileExists(f)) failures.push(fault('F-05', `file to change does not exist: ${f}`));
  for (const f of ticket.create) if (facts.fileExists(f)) failures.push(fault('F-06', `new file already exists: ${f}`));
  for (const f of ticket.read) if (!facts.fileExists(f) && !facts.agreed?.(f)) failures.push(fault('F-05', `file to read does not exist: ${f}`));
  const listed = [...ticket.change, ...ticket.create, ...ticket.read];
  for (const f of ticket.remove) {
    if (!facts.fileExists(f)) failures.push(fault('F-05', `file to remove does not exist: ${f}`));
    for (const other of listed) if (inside(other, f)) failures.push(fault('F-07', `${other} is removed with ${f} and also used`));
  }
  if (ticket.divide.length > 1) failures.push(fault('F-08', 'a ticket divides one file'));
  for (const f of ticket.divide) if (!ticket.change.includes(f)) failures.push(fault('F-08', `file to divide is not among the files to change: ${f}`));
  if (ticket.divide.length && !ticket.create.length) failures.push(fault('F-08', 'a ticket that divides a file creates at least one new file'));
  const twice = [...listed, ...ticket.remove].filter((f, i, all) => all.indexOf(f) !== i);
  for (const f of new Set(twice)) failures.push(fault('F-04', `file is named twice: ${f}`));
  const ids = ticket.scenarios.map((s) => s.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) failures.push(fault('F-11', `scenario id is used twice: ${id}`));
  if (!ticket.change.length && !ticket.create.length && !ticket.remove.length) failures.push(fault('F-04', 'no files named'));
  for (const f of [...listed, ...ticket.remove]) {
    if (f.startsWith('/') || f.split('/').includes('..')) failures.push(fault('F-04', `path leaves the repo: ${f}`));
  }
  if (!ticket.requirements.length) failures.push(fault('F-03', 'no requirement named'));
  for (const r of ticket.requirements) if (!facts.specIds.has(r)) failures.push(fault('F-03', `requirement is not in the spec: ${r}`));
  for (const word of openWords(ticket)) failures.push(fault('F-13', `leaves something open: "${word}"`));
  failures.push(...startFaults(ticket));
  const blockedBy = ticket.blockedBy.filter((n) => !facts.isMerged(n));
  const noSample = sourcesOf([...ticket.change, ...ticket.create], sourcePaths).filter((s) => !facts.hasSample?.(s));
  return { ticket, failures, blockedBy, ready: !failures.length && !blockedBy.length, noSample };
}
