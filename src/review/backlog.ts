import { withoutCheck } from '../round/workflow.js';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { inside, loadDesign, touchesStoredData, type Design } from '../design.js';
import { toTicket, type BacklogTicket } from '../import.js';
import { tooManyLinks } from '../links.js';
import { renderTicket, readTicket, TicketError } from '../ticket/format.js';
import { architecturalReview } from './architectural.js';
import { formalReview, isProgram, isTicketId } from './formal.js';
import { waitingOf } from './proof.js';
import { readersOf } from './readers.js';
import { fault, TOGETHER } from './rules.js';
import { knotOf, partnersOf } from '../round/together.js';
import { modulesOf } from '../gates/steps.js';
import { laterOf, readReleases, releaseFaults, type Releases } from './releases.js';
import { readResearch, reviewSources } from './research.js';
import { sizeReview } from './technical.js';
import { compareDesign, orderFaults, placeFaults, readTree, renderTree, requirementIds, type Tree } from './tree.js';

export interface Backlog {
  tickets: BacklogTicket[];
  design: Design;
  /** the product's structure, from the specification */
  tree: Tree;
  /** requirement ids of the specification; those that are built need no ticket */
  requirements: Set<string>;
  /** ids of what exists already: a ticket may name them, none has to */
  baseline: Set<string>;
  /** tickets that are built and merged: the repository holds their result already */
  finished?: Set<string>;
  /** tickets whose code is written and passed its tests: nobody is asked again, so their size does not matter */
  answered?: Set<string>;
  /** the releases whose issues are written later (releases.json); without it the backlog holds all */
  releases?: Releases;
  /** files of the repository as it is now */
  fileExists(path: string): boolean;
  size(path: string): number;
  /** files of the repository that name this file or folder, or a file in it */
  readers(path: string): string[];
  /** gets the workflows that still name a removed file: no coder may write them, so the architect takes the lines out */
  workflows?: string[];
}

export interface Fault { ticket: string; fault: string }

/** Every ticket this one waits for, directly or not. */
function waitsFor(id: string, byId: Map<string, BacklogTicket>, seen = new Set<string>()): Set<string> {
  for (const d of byId.get(id)?.depends_on ?? []) if (!seen.has(d)) waitsFor(d, byId, seen.add(d));
  return seen;
}

/** What the text of a ticket says about files and other tickets. */
function textFaults(t: BacklogTicket, before: Set<string>, creators: Map<string, string[]>, byId: Map<string, BacklogTicket>): string[] {
  const texts = [t.objective, ...t.acceptance_criteria_gherkin.flatMap((s) => [s.given, s.when, s.then, ...(s.examples ?? []).flatMap((e) => [e.input, e.result])])].map((x) => x ?? '');
  const faults: string[] = [];
  for (const path of new Set(texts.flatMap((x) => x.match(/(?<![\w/.])(?:[\w.-]+\/)+[\w-]+\.[a-z]{2,5}\b/g) ?? []))) {
    const others = (creators.get(path) ?? []).filter((c) => c !== t.ticket_id);
    // A ticket may name a file of one that waits for it, as an example of what comes later.
    if (others.length && !others.some((c) => before.has(c) || waitsFor(c, byId).has(t.ticket_id))) faults.push(fault('B-09', `names ${path}, which ${others.join(', ')} creates, and does not wait for it`));
  }
  for (const text of texts) {
    const said = /\b(?:another|other|later|next|separate|following|earlier|previous) (?:issues?|tickets?)\b|\bpart \d\b/i.exec(text.replace(/"[^"]*"/g, ''))?.[0];
    if (said && ![...byId.keys()].some((id) => id !== t.ticket_id && new RegExp(`(?<![\\w-])${id}(?![\\w-])`).test(text))) faults.push(fault('B-10', `says "${said}" without its number`));
  }
  return faults;
}

/**
 * The reviews of the line over a whole backlog, before it is closed (LFR-017).
 * With `only`, one later ticket is reviewed against the rest.
 */
export function reviewBacklog(b: Backlog, only?: string): Fault[] {
  const faults: Fault[] = [];
  const byId = new Map(b.tickets.map((t) => [t.ticket_id, t]));
  const position = new Map(b.tickets.map((t, i) => [t.ticket_id, i]));
  const creators = new Map<string, string[]>();
  for (const t of b.tickets) for (const f of t.new_files ?? []) creators.set(f, [...(creators.get(f) ?? []), t.ticket_id]);
  const scenarios = new Map<string, string>();
  const finished = b.finished ?? new Set<string>();
  const partners = partnersOf(b.tickets.map((t) => [t.ticket_id, (t.lands_with ?? []).filter((x) => byId.has(x))] as const));
  for (const [ticket, text] of tooManyLinks(b.tickets)) if (!only || only === ticket) faults.push({ ticket, fault: text });
  if (only && !byId.has(only)) faults.push({ ticket: only, fault: fault('B-02', 'is not in the backlog') });

  for (const [i, t] of b.tickets.entries()) {
    const id = t.ticket_id;
    const add = (text: string) => { if (!only || only === id) faults.push({ ticket: id, fault: text }); };
    if (position.get(id) !== i) add(fault('B-01', 'ticket id is used twice'));
    for (const d of t.depends_on) {
      if (!byId.has(d)) add(fault('B-02', `waits for an unknown ticket: ${d}`));
      else if (position.get(d)! >= i) add(fault('B-02', `stands before the ticket it waits for: ${d}`));
    }
    for (const d of t.lands_with ?? []) {
      if (!byId.has(d)) add(fault('B-17', `goes live with an unknown ticket: ${d}`));
      else if (position.get(d)! >= i) add(fault('B-17', `goes live with ${d}, which does not stand before it: the later one names the earlier one`));
      else if (byId.get(d)!.release !== t.release) add(fault('B-17', `goes live with ${d} of another release`));
    }
    const knot = knotOf(id, partners);
    if (knot.size > TOGETHER && [...knot].every((x) => position.get(x)! <= i)) add(fault('B-17', `${knot.size} tickets go live as one: ${[...knot].join(', ')}`));
    for (const s of t.acceptance_criteria_gherkin) {
      const other = scenarios.get(s.id);
      if (other && other !== id) add(fault('F-11', `scenario id ${s.id} is also in ${other}`));
      else scenarios.set(s.id, id);
    }
    placeFaults(t, b.tree).forEach(add);
    const before = waitsFor(id, byId);
    const gone = (f: string) => b.tickets.filter((x) => x.ticket_id !== id && !finished.has(x.ticket_id) && x.remove?.some((r) => inside(f, r))).map((x) => x.ticket_id);
    const exists = (f: string) => (b.fileExists(f) && !gone(f).some((x) => before.has(x))) || (creators.get(f) ?? []).some((c) => c !== id && before.has(c));
    // The files a finished ticket named are as it left them, or a later one changed them: nothing to compare.
    const files = finished.has(id) ? [] : [...t.target_files, ...(t.read ?? [])];
    for (const f of files.filter((x) => !t.new_files?.includes(x))) {
      const later = creators.get(f)?.filter((c) => c !== id);
      if (!exists(f) && later?.length) add(fault('B-07', `${f} is created by ${later.join(', ')}, which this ticket does not wait for`));
    }
    for (const f of files) {
      const unclear = gone(f).filter((x) => !before.has(x) && !waitsFor(x, byId).has(id));
      if (unclear.length) add(fault('B-07', `${f} is removed by ${unclear.join(', ')}, and neither waits for the other`));
    }
    for (const f of t.new_files ?? []) {
      const others = creators.get(f)!.filter((c) => c !== id && !before.has(c) && !waitsFor(c, byId).has(id));
      if (others.length && !finished.has(id)) add(fault('F-06', `${f} is also created by ${others.join(', ')}`));
    }
    const done = [t, ...[...before].filter((x) => !finished.has(x)).map((x) => byId.get(x)).filter((x) => x !== undefined)];
    for (const r of finished.has(id) ? [] : t.remove ?? []) {
      for (const f of b.readers(r)) {
        if (done.some((x) => x.target_files.includes(f) || x.remove?.some((d) => inside(f, d)))) continue;
        // A document may keep a dead name until an issue removes the document; a program may not.
        if (f.endsWith('.md') && gone(f).length) continue;
        if (f.startsWith('.github/')) {
          b.workflows?.push(`${id}: ${f} still names ${r}, which is removed here`);
          continue;
        }
        add(fault('B-08', `${f} still names ${r}, which is removed here`));
      }
    }
    textFaults(t, before, creators, byId).forEach(add);
    for (const s of (t.started_by ?? []).filter(isTicketId)) {
      const later = byId.get(s);
      const uses = later && [...later.target_files, ...(later.read ?? [])].some((f) => t.new_files.filter(isProgram).includes(f));
      if (!later) add(fault('F-14', `the starter is an unknown ticket: ${s}`));
      else if (!waitsFor(s, byId).has(id)) add(fault('F-14', `the starter ${s} does not wait for this ticket`));
      else if (!uses) add(fault('F-14', `the starter ${s} neither reads nor changes the new program`));
    }
    let body: string;
    try {
      body = renderTicket(toTicket(t, []));
    } catch (e) {
      if (!(e instanceof TicketError)) throw e;
      add(e.message);
      continue;
    }
    formalReview(body, { fileExists: finished.has(id) ? (f) => !t.new_files?.includes(f) : exists, specIds: new Set([...b.requirements, ...b.baseline]), isMerged: () => true }).failures.forEach(add);
    const { ticket } = readTicket(body);
    [...architecturalReview(ticket, b.design), ...(finished.has(id) || b.answered?.has(id) ? [] : sizeReview(ticket, b.size, b.design.generated, (f) => b.fileExists(waitingOf(f, id, b.fileExists))))].forEach(add);
  }
  faults.push(...orderFaults(b.tickets, b.tree).filter((f) => !only || f.ticket === only));
  if (!only) {
    for (const text of compareDesign(b.tree, b.design)) faults.push({ ticket: 'design', fault: text });
    const covered = new Set(b.tickets.flatMap((t) => t.requirements));
    const later = laterOf(b.releases);
    if (b.releases) faults.push(...releaseFaults(b.releases, b.tickets, b.tree));
    for (const r of b.requirements) if (!covered.has(r) && !later.has(r) && b.tree.requirements.get(r)?.status !== 'built') faults.push({ ticket: 'backlog', fault: fault('B-06', `no ticket covers requirement ${r}`) });
  }
  return faults;
}

/** Notes of the AI reading (templates/backlog-notes.md). Each needs an answer of the architect. */
export function reviewNotes(text: string, tickets: BacklogTicket[]): Fault[] {
  const faults: Fault[] = [];
  const lines = text.replace(/<!--[\s\S]*?-->/g, '').split('\n').filter((l) => l.trim());
  let notes = 0;
  lines.forEach((line, i) => {
    if (!line.startsWith('- ')) return;
    notes++;
    if (line.trim() === '- none') return;
    const m = /^- (\S+) \| "(.+)" \| (.+)$/.exec(line);
    if (!m) return void faults.push({ ticket: 'notes', fault: fault('B-13', `bad note: ${line}`) });
    const [, id, quote, note] = m as unknown as [string, string, string, string];
    if (/^\s+Answer: \S/.test(lines[i + 1] ?? '')) return;
    const ticket = tickets.find((t) => t.ticket_id === id);
    const why = !ticket ? ' (no such ticket)' : JSON.stringify(ticket).includes(JSON.stringify(quote).slice(1, -1)) ? '' : ' (the quoted words are not in the ticket)';
    faults.push({ ticket: id, fault: fault('B-13', `note without an answer${why}: ${note}`) });
  });
  if (!notes) faults.push({ ticket: 'notes', fault: fault('B-13', 'the AI reading is missing; it writes "- none" when it finds nothing') });
  return faults;
}

export function main(args: string[]): number {
  const { values } = parseArgs({
    args,
    options: {
      backlog: { type: 'string' }, spec: { type: 'string', multiple: true }, baseline: { type: 'string', multiple: true }, design: { type: 'string' },
      repo: { type: 'string', default: '.' }, notes: { type: 'string' }, research: { type: 'string' }, initial: { type: 'string' }, ticket: { type: 'string' }, tree: { type: 'string' }, finished: { type: 'string' }, answered: { type: 'string' }, releases: { type: 'string' },
    },
  });
  if (!values.backlog || !values.spec?.length || !values.design || (!values.ticket && !(values.notes && values.research && values.initial))) {
    console.error('usage: --backlog <json> --spec <md>... [--baseline <md>...] --design <json> [--repo <folder>] (--initial <md> --research <md> --notes <md> | --ticket <id>) [--finished <file with the ids of merged tickets>] [--answered <file with the ids of written tickets>] [--releases <releases.json>] [--tree <file to write>]');
    return 2;
  }
  const { tickets } = JSON.parse(readFileSync(values.backlog, 'utf8')) as { tickets: BacklogTicket[] };
  const at = (path: string) => join(values.repo, path);
  const ids = (files: string[] = []) => new Set(files.flatMap((f) => requirementIds(readFileSync(f, 'utf8'))));
  const listed = (file?: string) => new Set(file ? readFileSync(file, 'utf8').split(/\s+/).filter(Boolean) : []);
  const design = loadDesign(readFileSync(values.design, 'utf8'));
  const tree = readTree(values.spec.map((f) => readFileSync(f, 'utf8')).join('\n'));
  const releases = values.releases ? readReleases(readFileSync(values.releases, 'utf8')) : undefined;
  if (values.tree) writeFileSync(values.tree, renderTree(tree, tickets, releases));
  const workflows: string[] = [];
  const faults = reviewBacklog({
    tickets,
    workflows,
    tree,
    releases,
    design,
    requirements: ids(values.spec),
    baseline: ids(values.baseline),
    finished: listed(values.finished),
    answered: new Set([...listed(values.answered), ...tickets.map((t) => t.ticket_id).filter((id) => existsSync(at(`.assembly/solved/${id}`)))]),
    fileExists: (p) => existsSync(at(p)),
    size: (p) => (existsSync(at(p)) ? statSync(at(p)).size : 0),
    readers: readersOf(values.repo),
  }, values.ticket);
  if (values.notes) faults.push(...reviewNotes(readFileSync(values.notes, 'utf8'), tickets));
  if (values.research && values.initial) {
    const research = readResearch(readFileSync(values.research, 'utf8'), modulesOf(readFileSync(values.initial!, 'utf8')));
    const sources = reviewSources(values.spec.map((f) => readFileSync(f, 'utf8')).join('\n'), research.findings);
    faults.push(...[...research.faults, ...sources.faults].map((f) => ({ ...f, fault: fault('B-12', f.fault) })));
    console.log(`${sources.proposals.length} requirements are the architect's own proposal${sources.proposals.length ? `: ${sources.proposals.join(', ')}` : ''}`);
  }
  const bare = withoutCheck(tickets);
  if (bare.length) console.log(`${bare.length} of ${tickets.length} tickets name no check yet. The run does not start before each has one`);
  const later = tickets.filter((t) => t.started_by?.some(isTicketId) && !tickets.some((x) => x.lands_with?.includes(t.ticket_id)) && !t.lands_with?.length).map((t) => t.ticket_id);
  if (later.length) console.log(`${later.length} tickets make a program that only a later one starts. When a test of the product refuses a file nobody uses, the later one names them in "lands_with" (B-17): ${later.join(', ')}`);
  if (releases) console.log(`issues are written up to release ${releases.written}; later: ${Object.entries(releases.later).map(([n, l]) => `release ${n} with ${l.length} requirements`).join(', ') || 'nothing, this is the last one'}`);
  const stored = tickets.filter((t) => touchesStoredData(design, [...t.target_files, ...(t.remove ?? [])])).map((t) => t.ticket_id);
  console.log(`${stored.length} tickets touch stored data${stored.length ? `: ${stored.join(', ')}` : ''}`);
  if (workflows.length) console.log(`for the architect, before these files go:\n${workflows.map((w) => `  ${w}`).join('\n')}`);
  for (const f of faults) console.log(`${f.ticket}: ${f.fault}`);
  console.log(`${tickets.length} tickets, ${faults.length} faults`);
  return faults.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
