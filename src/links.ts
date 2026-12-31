import { HttpError, patiently, type GitHub, type Issue } from './github.js';
import { pause, taskOf, titleOf, toBody, type BacklogTicket } from './import.js';
import { fault, LINKS } from './review/rules.js';
import { FOOTER } from './ticket/format.js';

/**
 * The hierarchy of the issues on GitHub itself (owner, 29 Dec 2026): every issue shows what it waits for and what waits for
 * it. The backlog is the only source. The text "Blocked by" of an issue and these links are both made from it, never by hand.
 */
type Needs = Pick<BacklogTicket, 'ticket_id' | 'depends_on'>;

/** What an issue waits for directly, each once, also when the backlog names it twice. A waits for B and B for C: that A waits for C follows, so it gets no link of its own. */
export function directLinks(tickets: Needs[]): Map<string, string[]> {
  const byId = new Map(tickets.map((t) => [t.ticket_id, t.depends_on]));
  const known = new Map<string, Set<string>>();
  const allBefore = (id: string): Set<string> => {
    const found = known.get(id) ?? new Set<string>();
    if (known.has(id)) return found;
    known.set(id, found); // set first, so that a circle ends; the plan refuses it by name
    for (const d of byId.get(id) ?? []) for (const x of [d, ...allBefore(d)]) found.add(x);
    return found;
  };
  return new Map(tickets.map((t) => [t.ticket_id, [...new Set(t.depends_on)].filter((d) => !t.depends_on.some((other) => other !== d && allBefore(other).has(d)))]));
}

/** Entry to fault: more links than GitHub allows on one issue. */
export function tooManyLinks(tickets: Needs[]): Map<string, string> {
  const direct = directLinks(tickets);
  const behind = new Map<string, number>();
  for (const ids of direct.values()) for (const d of ids) behind.set(d, (behind.get(d) ?? 0) + 1);
  const faults = new Map<string, string>();
  for (const [id, before] of direct) {
    if (before.length > LINKS) faults.set(id, fault('B-16', `waits directly for ${before.length} issues`));
    if (behind.get(id)! > LINKS) faults.set(id, fault('B-16', `${behind.get(id)} issues wait directly for it`));
  }
  return faults;
}

interface Difference { id: string; issue: Issue; missing: Issue[]; extra: Issue[] }

const issuesOf = async (gh: GitHub, login: string): Promise<Map<string, Issue>> =>
  new Map((await gh.listIssues()).filter((i) => i.author === login && taskOf(i.body)).map((i) => [taskOf(i.body)!, i]));

/** Open issues only: a finished one keeps the links it had. A link to an issue outside the backlog is a person's own. */
async function compare(gh: GitHub, tickets: Needs[], issues: Map<string, Issue>): Promise<Difference[]> {
  const direct = directLinks(tickets);
  const entries = new Set([...issues].filter(([id]) => direct.has(id)).map(([, i]) => i.number));
  const open = tickets.flatMap((t) => { const issue = issues.get(t.ticket_id); return issue && !issue.closed ? [{ id: t.ticket_id, issue }] : []; });
  const found: Difference[] = [];
  for (let i = 0; i < open.length; i += 8) {
    found.push(...await Promise.all(open.slice(i, i + 8).map(async ({ id, issue }) => {
      const has = issue.blockers === 0 ? [] : await gh.listBlockers(issue.number);
      const wanted = direct.get(id)!.flatMap((d) => issues.get(d) ?? []);
      return { id, issue, missing: wanted.filter((w) => !has.some((h) => h.number === w.number)), extra: has.filter((h) => entries.has(h.number) && !wanted.some((w) => w.number === h.number)) };
    })));
  }
  return found.filter((d) => d.missing.length || d.extra.length);
}

/** Every open issue whose links differ from the backlog. */
export async function linkFaults(gh: GitHub, tickets: Needs[], login: string): Promise<string[]> {
  const issues = await issuesOf(gh, login);
  const direct = directLinks(tickets);
  const different = new Map((await compare(gh, tickets, issues)).map((d) => [d.id, d]));
  return tickets.flatMap(({ ticket_id: id }) => {
    const issue = issues.get(id);
    if (!issue) return [`${id}: has no issue`];
    if (issue.closed) return [];
    const missing = [...(different.get(id)?.missing ?? []).map((i) => taskOf(i.body)!), ...direct.get(id)!.filter((d) => !issues.has(d))];
    const extra = (different.get(id)?.extra ?? []).map((i) => [...issues].find(([, x]) => x.number === i.number)![0]);
    const parts = [...(missing.length ? [`missing ${missing.join(', ')}`] : []), ...(extra.length ? [`not in the backlog: ${extra.join(', ')}`] : [])];
    return parts.length ? [`${id} (#${issue.number}): ${parts.join('; ')}`] : [];
  });
}

/** Makes GitHub's links the ones of the backlog. Safe to run again: only what differs is written. */
export async function setLinks(gh: GitHub, tickets: Needs[], login: string, wait = pause): Promise<{ added: number; removed: number }> {
  const many = tooManyLinks(tickets);
  if (many.size) throw new Error([...many].map(([id, text]) => `${id}: ${text}`).join('\n'));
  let issues = await issuesOf(gh, login);
  const lacks = () => tickets.filter((t) => !issues.has(t.ticket_id)).map((t) => t.ticket_id);
  // GitHub's list shows a new issue only after a moment (29 Dec 2026: seven were missing right after the import).
  for (let i = 0; i < 6 && lacks().length; i++) {
    await wait(10);
    issues = await issuesOf(gh, login);
  }
  const without = lacks();
  if (without.length) throw new Error(`no links are set before every entry has its issue: ${without.join(', ')}`);
  let added = 0;
  let removed = 0;
  // GitHub asks for a second between two changes. What goes makes room first.
  const write = async (work: () => Promise<void>) => { await patiently(work, wait); await wait(1); };
  const different = await compare(gh, tickets, issues);
  for (const d of different) for (const x of d.extra) { await write(() => gh.removeBlocker(d.issue.number, x.id)); removed++; }
  for (const d of different) for (const x of d.missing) {
    await write(async () => {
      try {
        await gh.addBlocker(d.issue.number, x.id);
        added++;
      } catch (e) {
        if (!alreadyThere(e)) throw e;
      }
    });
  }
  return { added, removed };
}

/** GitHub's list of links can lag behind, and an answer can get lost: a link that is there already is what was asked for. */
const alreadyThere = (e: unknown) => e instanceof HttpError && e.status === 422 && e.message.includes('Target issue has already been taken');

const plain = (body: string) => body.replace(/\r\n/g, '\n').replace(FOOTER, '').trim();

/**
 * The first step of a run: the open issues say what the backlog says, in text, title and links. Never while a round works,
 * because an answer to an older text is dropped. The run stops here, before it costs anything, when GitHub still differs.
 */
export async function alignIssues(gh: GitHub, tickets: BacklogTicket[], login: string, wait = pause): Promise<{ texts: number; added: number; removed: number }> {
  const issues = await issuesOf(gh, login);
  let texts = 0;
  for (const t of tickets) {
    const issue = issues.get(t.ticket_id);
    if (!issue || issue.closed) continue;
    const numbers = (ids: string[] = []) => ids.flatMap((d) => issues.get(d)?.number ?? []);
    const body = toBody(t, numbers(t.depends_on), numbers(t.lands_with));
    if (plain(body) === plain(issue.body) && issue.title === titleOf(t)) continue;
    await patiently(() => gh.setBody(issue.number, body, titleOf(t)), wait);
    await wait(1);
    texts++;
  }
  const links = await setLinks(gh, tickets, login, wait);
  const left = links.added + links.removed ? await linkFaults(gh, tickets, login) : [];
  if (left.length) throw new Error(`the links on GitHub differ from the backlog:\n${left.join('\n')}`);
  return { texts, ...links };
}
