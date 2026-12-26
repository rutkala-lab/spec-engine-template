import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { inside, loadDesign, touchesStoredData, type Design } from '../design.js';
import { toTicket, type BacklogTicket } from '../import.js';
import { renderTicket, readTicket, TicketError } from '../ticket/format.js';
import { architecturalReview } from './architectural.js';
import { formalReview } from './formal.js';
import { modulesOf } from '../gates/steps.js';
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
  /** files of the repository as it is now */
  fileExists(path: string): boolean;
  size(path: string): number;
}

export interface Fault { ticket: string; fault: string }

/** Every ticket this one waits for, directly or not. */
function waitsFor(id: string, byId: Map<string, BacklogTicket>, seen = new Set<string>()): Set<string> {
  for (const d of byId.get(id)?.depends_on ?? []) if (!seen.has(d)) waitsFor(d, byId, seen.add(d));
  return seen;
}

/**
 * The reviews of the line over a whole backlog, before the owner approves it (LFR-017).
 * With `only`, one later ticket is reviewed against the rest.
 */
export function reviewBacklog(b: Backlog, only?: string): Fault[] {
  const faults: Fault[] = [];
  const byId = new Map(b.tickets.map((t) => [t.ticket_id, t]));
  const position = new Map(b.tickets.map((t, i) => [t.ticket_id, i]));
  const creators = new Map<string, string[]>();
  for (const t of b.tickets) for (const f of t.new_files ?? []) creators.set(f, [...(creators.get(f) ?? []), t.ticket_id]);
  const scenarios = new Map<string, string>();
  if (only && !byId.has(only)) faults.push({ ticket: only, fault: 'is not in the backlog' });

  for (const [i, t] of b.tickets.entries()) {
    const id = t.ticket_id;
    const add = (fault: string) => { if (!only || only === id) faults.push({ ticket: id, fault }); };
    if (position.get(id) !== i) add('ticket id is used twice');
    for (const d of t.depends_on) {
      if (!byId.has(d)) add(`waits for an unknown ticket: ${d}`);
      else if (position.get(d)! >= i) add(`stands before the ticket it waits for: ${d}`);
    }
    for (const s of t.acceptance_criteria_gherkin) {
      const other = scenarios.get(s.id);
      if (other && other !== id) add(`scenario id ${s.id} is also in ${other}`);
      else scenarios.set(s.id, id);
    }
    placeFaults(t, b.tree).forEach(add);
    const before = waitsFor(id, byId);
    const gone = (f: string) => b.tickets.filter((x) => x.ticket_id !== id && x.remove?.some((r) => inside(f, r))).map((x) => x.ticket_id);
    const exists = (f: string) => (b.fileExists(f) && !gone(f).some((x) => before.has(x))) || (creators.get(f) ?? []).some((c) => c !== id && before.has(c));
    for (const f of [...t.target_files.filter((x) => !t.new_files?.includes(x)), ...(t.read ?? [])]) {
      const later = creators.get(f)?.filter((c) => c !== id);
      if (!exists(f) && later?.length) add(`${f} is created by ${later.join(', ')}, which this ticket does not wait for`);
    }
    for (const f of [...t.target_files, ...(t.read ?? [])]) {
      const unclear = gone(f).filter((x) => !before.has(x) && !waitsFor(x, byId).has(id));
      if (unclear.length) add(`${f} is removed by ${unclear.join(', ')}, and neither waits for the other`);
    }
    for (const f of t.new_files ?? []) {
      const others = creators.get(f)!.filter((c) => c !== id && !before.has(c) && !waitsFor(c, byId).has(id));
      if (others.length) add(`${f} is also created by ${others.join(', ')}`);
    }
    let body: string;
    try {
      body = renderTicket(toTicket(t, []));
    } catch (e) {
      if (!(e instanceof TicketError)) throw e;
      add(e.message);
      continue;
    }
    formalReview(body, { fileExists: exists, specIds: new Set([...b.requirements, ...b.baseline]), isMerged: () => true }).failures.forEach(add);
    const { ticket } = readTicket(body);
    [...architecturalReview(ticket, b.design), ...sizeReview(ticket, b.size, b.design.generated)].forEach(add);
  }
  faults.push(...orderFaults(b.tickets, b.tree).filter((f) => !only || f.ticket === only));
  if (!only) {
    for (const fault of compareDesign(b.tree, b.design)) faults.push({ ticket: 'design', fault });
    const covered = new Set(b.tickets.flatMap((t) => t.requirements));
    for (const r of b.requirements) if (!covered.has(r) && b.tree.requirements.get(r)?.status !== 'built') faults.push({ ticket: 'backlog', fault: `no ticket covers requirement ${r}` });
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
    if (!m) return void faults.push({ ticket: 'notes', fault: `bad note: ${line}` });
    const [, id, quote, note] = m as unknown as [string, string, string, string];
    if (/^\s+Answer: \S/.test(lines[i + 1] ?? '')) return;
    const ticket = tickets.find((t) => t.ticket_id === id);
    const why = !ticket ? ' (no such ticket)' : JSON.stringify(ticket).includes(JSON.stringify(quote).slice(1, -1)) ? '' : ' (the quoted words are not in the ticket)';
    faults.push({ ticket: id, fault: `note without an answer${why}: ${note}` });
  });
  if (!notes) faults.push({ ticket: 'notes', fault: 'the AI reading is missing; it writes "- none" when it finds nothing' });
  return faults;
}

export function main(args: string[]): number {
  const { values } = parseArgs({
    args,
    options: {
      backlog: { type: 'string' }, spec: { type: 'string', multiple: true }, baseline: { type: 'string', multiple: true }, design: { type: 'string' },
      repo: { type: 'string', default: '.' }, notes: { type: 'string' }, research: { type: 'string' }, initial: { type: 'string' }, ticket: { type: 'string' }, tree: { type: 'string' },
    },
  });
  if (!values.backlog || !values.spec?.length || !values.design || (!values.ticket && !(values.notes && values.research && values.initial))) {
    console.error('usage: --backlog <json> --spec <md>... [--baseline <md>...] --design <json> [--repo <folder>] (--initial <md> --research <md> --notes <md> | --ticket <id>) [--tree <file to write>]');
    return 2;
  }
  const { tickets } = JSON.parse(readFileSync(values.backlog, 'utf8')) as { tickets: BacklogTicket[] };
  const at = (path: string) => join(values.repo, path);
  const ids = (files: string[] = []) => new Set(files.flatMap((f) => requirementIds(readFileSync(f, 'utf8'))));
  const design = loadDesign(readFileSync(values.design, 'utf8'));
  const tree = readTree(values.spec.map((f) => readFileSync(f, 'utf8')).join('\n'));
  if (values.tree) writeFileSync(values.tree, renderTree(tree, tickets));
  const faults = reviewBacklog({
    tickets,
    tree,
    design,
    requirements: ids(values.spec),
    baseline: ids(values.baseline),
    fileExists: (p) => existsSync(at(p)),
    size: (p) => (existsSync(at(p)) ? statSync(at(p)).size : 0),
  }, values.ticket);
  if (values.notes) faults.push(...reviewNotes(readFileSync(values.notes, 'utf8'), tickets));
  if (values.research && values.initial) {
    const research = readResearch(readFileSync(values.research, 'utf8'), modulesOf(readFileSync(values.initial!, 'utf8')));
    const sources = reviewSources(values.spec.map((f) => readFileSync(f, 'utf8')).join('\n'), research.findings);
    faults.push(...research.faults, ...sources.faults);
    console.log(`${sources.proposals.length} requirements are the architect's own proposal${sources.proposals.length ? `: ${sources.proposals.join(', ')}` : ''}`);
  }
  const stored = tickets.filter((t) => touchesStoredData(design, [...t.target_files, ...(t.remove ?? [])])).map((t) => t.ticket_id);
  console.log(`${stored.length} tickets touch stored data${stored.length ? `: ${stored.join(', ')}` : ''}`);
  for (const f of faults) console.log(`${f.ticket}: ${f.fault}`);
  console.log(`${tickets.length} tickets, ${faults.length} faults`);
  return faults.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
