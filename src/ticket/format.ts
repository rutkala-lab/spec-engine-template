import { fault } from '../review/rules.js';

export const SEVERITIES = ['data-loss', 'wrong-numbers', 'blocked-task', 'annoyance', 'cosmetic', 'none'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const USE_KINDS = ['table', 'tool', 'package', 'key', 'format'] as const;
export type UseKind = (typeof USE_KINDS)[number];
export interface Use { kind: UseKind; name: string }

/** Exact input and exact result. Without one a cheap model repeats its mistake (trials/coder/RESULT.md). */
export interface Example { input: string; result: string }
export interface Scenario { id: string; given: string; when: string; then: string; examples: Example[] }

export interface Ticket {
  goal: string;
  /** one module name from the product's design file */
  module: string;
  /** one feature of that module, as the specification names it */
  feature: string;
  requirements: string[];
  change: string[];
  create: string[];
  /** what starts the new programs: a file of this ticket, a file it reads, a later ticket, or `by hand: <command>` */
  startedBy: string[];
  /** files or whole folders that go away */
  remove: string[];
  /** at most one file of `change` that is too large to send to a coder and is split up here */
  divide: string[];
  /** existing files the coder needs to see and may not change */
  read: string[];
  uses: Use[];
  scenarios: Scenario[];
  severity: Severity;
  blockedBy: number[];
}

export class TicketError extends Error {}

const SECTIONS = ['Goal', 'Module', 'Feature', 'Requirements', 'Files to change', 'New files', 'Started by', 'Files to remove', 'Divide', 'Read', 'Uses', 'Scenarios', 'Severity', 'Blocked by'] as const;

const list = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join('\n') : '- none');
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

function renderScenario(s: Scenario): string {
  const texts = [s.given, s.when, s.then, ...s.examples.flatMap((e) => [e.input, e.result])].map(oneLine);
  if (texts.some((t) => t.includes(' | '))) throw new TicketError(fault('F-09', `${s.id} holds " | ", which separates the parts of a scenario`));
  if (s.examples.some((e) => /(^| )=>( |$)/.test(oneLine(e.input)) || /(^| )=>( |$)/.test(oneLine(e.result)))) {
    throw new TicketError(fault('F-10', `${s.id} has an example that holds " => ", which separates input and result`));
  }
  const examples = s.examples.map((e) => ` | Example ${oneLine(e.input)} => ${oneLine(e.result)}`).join('');
  return `${s.id} | Given ${oneLine(s.given)} | When ${oneLine(s.when)} | Then ${oneLine(s.then)}${examples}`;
}

function parseScenario(line: string): Scenario {
  const [head = '', ...examples] = line.split(' | Example ');
  const m = /^(\S+) \| Given (.+?) \| When (.+?) \| Then (.+)$/.exec(head);
  if (!m) throw new TicketError(fault('F-09', `bad scenario: ${line}`));
  const id = m[1]!;
  if (!examples.length) throw new TicketError(fault('F-10', `${id} has no example`));
  return {
    id, given: m[2]!, when: m[3]!, then: m[4]!,
    examples: examples.map((text) => {
      const e = /^(.+) => (.+)$/.exec(text);
      if (!e) throw new TicketError(fault('F-10', `${id} has an example without a result: ${text}`));
      return { input: e[1]!, result: e[2]! };
    }),
  };
}

export function parseUse(line: string): Use {
  const m = /^(\w+): (.+)$/.exec(line);
  if (!m || !USE_KINDS.includes(m[1] as UseKind)) throw new TicketError(fault('F-12', `bad use: ${line} (write kind: name, kind is ${USE_KINDS.join(', ')})`));
  return { kind: m[1] as UseKind, name: m[2]! };
}

export function renderTicket(t: Ticket): string {
  const body: Record<(typeof SECTIONS)[number], string> = {
    Goal: oneLine(t.goal),
    Module: oneLine(t.module),
    Feature: oneLine(t.feature),
    Requirements: list(t.requirements),
    'Files to change': list(t.change),
    'New files': list(t.create),
    'Started by': list(t.startedBy),
    'Files to remove': list(t.remove),
    Divide: list(t.divide),
    Read: list(t.read),
    Uses: list(t.uses.map((u) => `${u.kind}: ${u.name}`)),
    Scenarios: list(t.scenarios.map(renderScenario)),
    Severity: t.severity,
    'Blocked by': list(t.blockedBy.map((n) => `#${n}`)),
  };
  return SECTIONS.map((name) => `## ${name}\n${body[name]}\n`).join('\n');
}

/** What can be read of the ticket, and every fault in its text. The ticket may be used only when there is no fault. */
export function readTicket(text: string): { ticket: Ticket; faults: string[] } {
  const faults: string[] = [];
  const attempt = <T>(read: () => T): T | undefined => {
    try {
      return read();
    } catch (e) {
      if (!(e instanceof TicketError)) throw e;
      faults.push(e.message);
      return undefined;
    }
  };
  const found = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^## (.+?)\s*$/.exec(line);
    if (heading) {
      const name = heading[1]!;
      if (found.has(name)) faults.push(fault('F-01', `section appears twice: ${name}`));
      current = [];
      found.set(name, current);
    } else if (line.trim()) {
      current?.push(line.trim());
    }
  }
  const section = (name: (typeof SECTIONS)[number]) => {
    const lines = found.get(name);
    if (!lines?.length) throw new TicketError(fault('F-01', `missing section: ${name}`));
    return lines;
  };
  const items = (name: (typeof SECTIONS)[number]) =>
    section(name).map((l) => l.replace(/^- /, '')).filter((l) => l !== 'none');

  const each = <T>(name: (typeof SECTIONS)[number], read: (line: string) => T): T[] =>
    (attempt(() => items(name)) ?? []).map((line) => attempt(() => read(line))).filter((x) => x !== undefined);
  const same = (line: string) => line;

  const goal = attempt(() => section('Goal').join(' '));
  const one = (name: 'Module' | 'Feature') => attempt(() => {
    const lines = section(name);
    if (lines.length > 1) throw new TicketError(fault('F-02', `a ticket belongs to one ${name.toLowerCase()}`));
    return lines[0]!;
  });
  const module = one('Module');
  const feature = one('Feature');
  const severity = attempt(() => {
    const name = section('Severity')[0] as Severity;
    if (!SEVERITIES.includes(name)) throw new TicketError(fault('F-12', `unknown severity: ${name}`));
    return name;
  });
  const scenarios = each('Scenarios', parseScenario);
  if (!scenarios.length && !faults.some((f) => /scenario|example/i.test(f))) faults.push(fault('F-09', 'missing section: Scenarios'));
  const lists = {
    requirements: each('Requirements', same),
    change: each('Files to change', same),
    create: each('New files', same),
    startedBy: each('Started by', same),
    remove: each('Files to remove', same),
    divide: each('Divide', same),
    read: each('Read', same),
    uses: each('Uses', parseUse),
    blockedBy: each('Blocked by', (ref) => {
      const m = /^#(\d+)$/.exec(ref);
      if (!m) throw new TicketError(fault('F-12', `bad blocker: ${ref}`));
      return Number(m[1]);
    }),
  };
  return { ticket: { goal: goal ?? '', module: module ?? '', feature: feature ?? '', severity: severity ?? 'none', scenarios, ...lists }, faults };
}

export function parseTicket(text: string): Ticket {
  const { ticket, faults } = readTicket(text);
  if (faults.length) throw new TicketError(faults.join('; '));
  return ticket;
}
