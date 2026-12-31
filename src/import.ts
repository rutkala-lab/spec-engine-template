import { patiently, type GitHub } from './github.js';
import { fault } from './review/rules.js';
import { parseTicket, parseUse, renderTicket, TicketError, type Scenario, type Ticket } from './ticket/format.js';

export interface BacklogTicket {
  ticket_id: string;
  title: string;
  objective: string;
  /** 1 is the first; the backlog is ordered by it */
  release: number;
  module: string;
  /** one feature of that module, as the specification names it */
  feature: string;
  /** `kind: name`, as in the issue */
  uses: string[];
  read: string[];
  requirements: string[];
  depends_on: string[];
  /** tickets before this one that only pass together with it: they are tested and go live as one */
  lands_with?: string[];
  /** every file the ticket may touch */
  target_files: string[];
  /** those of them that do not exist yet when the ticket starts */
  new_files: string[];
  /** what starts the new programs: a file of this ticket, a file it reads, a later ticket id, or `by hand: <command>` */
  started_by: string[];
  /** files or folders that go away; not among the target files */
  remove: string[];
  /** at most one target file, too large for the limit, that this ticket splits up */
  divide: string[];
  acceptance_criteria_gherkin: Scenario[];
}

export const titleOf = (b: BacklogTicket): string => `${b.ticket_id}: ${b.title}`;

/** The id an issue has in its backlog. */
export const taskOf = (body: string): string | undefined => MARKER.exec(body)?.[1];
const MARKER = /<!-- task-id: (\S+) -->/;
export const PER_RUN = 60;

export const pause = (seconds: number): Promise<void> => new Promise((r) => setTimeout(r, seconds * 1000));

export interface ImportResult {
  /** task id to issue number, for every task that exists after this run */
  map: Record<string, number>;
  created: string[];
  remaining: string[];
}

/** The issue text, read back once so that a faulty ticket never becomes an issue. */
export function toBody(b: BacklogTicket, blockedBy: number[], landsWith: number[] = []): string {
  try {
    const text = renderTicket(toTicket(b, blockedBy, landsWith));
    parseTicket(text);
    return `<!-- task-id: ${b.ticket_id} -->\n${text}`;
  } catch (e) {
    throw e instanceof TicketError ? new TicketError(`${b.ticket_id}: ${e.message}`) : e;
  }
}

export function toTicket(b: BacklogTicket, blockedBy: number[], landsWith: number[] = []): Ticket {
  // A backlog is JSON, so a part can be absent whatever the type says. "none" has to be said.
  const missing = (['title', 'release', 'module', 'feature', 'uses', 'read', 'new_files', 'started_by', 'remove', 'divide'] as const).filter((part) => b[part] === undefined || (part === 'title' && !b.title.trim()));
  if (missing.length) throw new TicketError(fault('F-01', `missing parts: ${missing.join(', ')}`));
  const stray = b.new_files.filter((f) => !b.target_files.includes(f));
  if (stray.length) throw new TicketError(fault('F-01', `new files not among the target files: ${stray.join(', ')}`));
  return {
    task: b.ticket_id,
    goal: b.objective,
    module: b.module,
    feature: b.feature,
    requirements: b.requirements,
    change: b.target_files.filter((f) => !b.new_files.includes(f)),
    create: b.new_files,
    startedBy: b.started_by,
    remove: b.remove,
    divide: b.divide,
    read: b.read,
    uses: b.uses.map(parseUse),
    scenarios: b.acceptance_criteria_gherkin.map((s) => ({ ...s, examples: s.examples ?? [] })),
    severity: 'none',
    blockedBy,
    ...(landsWith.length ? { landsWith } : {}),
  };
}

/** Expects tickets in dependency order. Safe to run again: existing task ids are skipped. */
export async function importBacklog(
  gh: GitHub,
  tickets: BacklogTicket[],
  appLogin: string,
  wait = pause,
  type?: string,
): Promise<ImportResult> {
  const map: Record<string, number> = {};
  for (const issue of await gh.listIssues()) {
    const id = issue.author === appLogin ? MARKER.exec(issue.body)?.[1] : undefined;
    if (id) map[id] = issue.number;
  }
  for (const b of tickets) toBody(b, []);
  const created: string[] = [];
  for (const b of tickets) {
    if (map[b.ticket_id] !== undefined) continue;
    if (created.length >= PER_RUN) break;
    const numbers = (ids: string[], what: string) => ids.map((d) => {
      const n = map[d];
      if (n === undefined) throw new Error(`${b.ticket_id} comes before ${what} ${d}`);
      return n;
    });
    const body = toBody(b, numbers(b.depends_on, 'its blocker'), numbers(b.lands_with ?? [], 'what it goes live with,'));
    map[b.ticket_id] = await patiently(() => gh.createIssue(titleOf(b), body, ['line:inbox'], type), wait);
    created.push(b.ticket_id);
  }
  return { map, created, remaining: tickets.filter((t) => map[t.ticket_id] === undefined).map((t) => t.ticket_id) };
}

/** Entries of the backlog whose issue is closed: they are live, so no plan holds them. */
export async function doneTickets(gh: GitHub, appLogin: string): Promise<Set<string>> {
  const closed = (await gh.listIssues()).filter((i) => i.closed && i.author === appLogin);
  return new Set(closed.flatMap((i) => MARKER.exec(i.body)?.[1] ?? []));
}
