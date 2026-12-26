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
  requirements: string[];
  change: string[];
  create: string[];
  /** existing files the coder needs to see and may not change */
  read: string[];
  uses: Use[];
  scenarios: Scenario[];
  severity: Severity;
  blockedBy: number[];
}

export class TicketError extends Error {}

const SECTIONS = ['Goal', 'Module', 'Requirements', 'Files to change', 'New files', 'Read', 'Uses', 'Scenarios', 'Severity', 'Blocked by'] as const;

const list = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join('\n') : '- none');
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

function renderScenario(s: Scenario): string {
  const texts = [s.given, s.when, s.then, ...s.examples.flatMap((e) => [e.input, e.result])].map(oneLine);
  if (texts.some((t) => t.includes(' | '))) throw new TicketError(`${s.id} holds " | ", which separates the parts of a scenario`);
  if (s.examples.some((e) => /(^| )=>( |$)/.test(oneLine(e.input)) || /(^| )=>( |$)/.test(oneLine(e.result)))) {
    throw new TicketError(`${s.id} has an example that holds " => ", which separates input and result`);
  }
  const examples = s.examples.map((e) => ` | Example ${oneLine(e.input)} => ${oneLine(e.result)}`).join('');
  return `${s.id} | Given ${oneLine(s.given)} | When ${oneLine(s.when)} | Then ${oneLine(s.then)}${examples}`;
}

function parseScenario(line: string): Scenario {
  const [head = '', ...examples] = line.split(' | Example ');
  const m = /^(\S+) \| Given (.+?) \| When (.+?) \| Then (.+)$/.exec(head);
  if (!m) throw new TicketError(`bad scenario: ${line}`);
  const id = m[1]!;
  if (!examples.length) throw new TicketError(`${id} has no example`);
  return {
    id, given: m[2]!, when: m[3]!, then: m[4]!,
    examples: examples.map((text) => {
      const e = /^(.+) => (.+)$/.exec(text);
      if (!e) throw new TicketError(`${id} has an example without a result: ${text}`);
      return { input: e[1]!, result: e[2]! };
    }),
  };
}

export function parseUse(line: string): Use {
  const m = /^(\w+): (.+)$/.exec(line);
  if (!m || !USE_KINDS.includes(m[1] as UseKind)) throw new TicketError(`bad use: ${line} (write kind: name, kind is ${USE_KINDS.join(', ')})`);
  return { kind: m[1] as UseKind, name: m[2]! };
}

export function renderTicket(t: Ticket): string {
  const body: Record<(typeof SECTIONS)[number], string> = {
    Goal: oneLine(t.goal),
    Module: oneLine(t.module),
    Requirements: list(t.requirements),
    'Files to change': list(t.change),
    'New files': list(t.create),
    Read: list(t.read),
    Uses: list(t.uses.map((u) => `${u.kind}: ${u.name}`)),
    Scenarios: list(t.scenarios.map(renderScenario)),
    Severity: t.severity,
    'Blocked by': list(t.blockedBy.map((n) => `#${n}`)),
  };
  return SECTIONS.map((name) => `## ${name}\n${body[name]}\n`).join('\n');
}

export function parseTicket(text: string): Ticket {
  const found = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^## (.+?)\s*$/.exec(line);
    if (heading) {
      const name = heading[1]!;
      if (found.has(name)) throw new TicketError(`section appears twice: ${name}`);
      current = [];
      found.set(name, current);
    } else if (line.trim()) {
      current?.push(line.trim());
    }
  }
  const section = (name: (typeof SECTIONS)[number]) => {
    const lines = found.get(name);
    if (!lines?.length) throw new TicketError(`missing section: ${name}`);
    return lines;
  };
  const items = (name: (typeof SECTIONS)[number]) =>
    section(name).map((l) => l.replace(/^- /, '')).filter((l) => l !== 'none');

  const module = section('Module');
  if (module.length > 1) throw new TicketError('a ticket belongs to one module');
  const scenarios = items('Scenarios').map(parseScenario);
  if (!scenarios.length) throw new TicketError('missing section: Scenarios');
  const severity = section('Severity')[0] as Severity;
  if (!SEVERITIES.includes(severity)) throw new TicketError(`unknown severity: ${severity}`);
  const blockedBy = items('Blocked by').map((ref) => {
    const m = /^#(\d+)$/.exec(ref);
    if (!m) throw new TicketError(`bad blocker: ${ref}`);
    return Number(m[1]);
  });
  return {
    goal: section('Goal').join(' '),
    module: module[0]!,
    requirements: items('Requirements'),
    change: items('Files to change'),
    create: items('New files'),
    read: items('Read'),
    uses: items('Uses').map(parseUse),
    scenarios,
    severity,
    blockedBy,
  };
}
