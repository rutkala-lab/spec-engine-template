import { inside } from './design.js';
import { HttpError, type Call } from './github.js';
import { changeOf, isOurs, waitingOf } from './review/proof.js';
import type { Ticket } from './ticket/format.js';

export class PublishError extends Error {}

export interface Change {
  issue: number;
  title: string;
  ticket: Ticket;
  /** the commit of the main branch the files were made and tested on */
  base: string;
  /** new text of each file */
  files: Map<string, string>;
  /** scenario checks to move from their waiting place to their own, unchanged */
  proofs: string[];
  /** labels that start the product's own check of a pull request */
  labels: string[];
  /** the run of the line, for the text of the pull request */
  run: string;
}

export const branchOf = (issue: number) => `line/${issue}`;

/** The publisher holds the app's key, so it believes nothing: only files the ticket names, and never a workflow. */
export function refused(c: Pick<Change, 'ticket' | 'files' | 'proofs'>): string[] {
  const { change, create, remove } = c.ticket;
  const written = [...c.files.keys(), ...c.proofs];
  const paths = [...written, ...remove];
  return [
    ...[...written.filter((p) => isOurs(p)), ...remove.filter((p) => isOurs(p, true))].map((p) => `the line never writes ${p}`),
    ...paths.filter((p) => p.startsWith('/') || p.split('/').some((x) => x === '..' || x === '.' || x === '')).map((p) => `not a path inside the product: ${p}`),
    ...written.filter((p) => ![...change, ...create].includes(p)).map((p) => `the issue does not name ${p}`),
    ...c.proofs.filter((p) => c.files.has(p)).map((p) => `a scenario check came with the answer: ${p}`),
  ];
}

interface Tree { tree: { path: string; mode: string; type: string; sha: string }[]; truncated: boolean }
export interface Pull { number: number; html_url: string }
export interface Entry { path: string; mode: string; type: 'blob'; content?: string; sha?: string | null }

/** Every file of a commit by its path. */
export async function filesAt(call: Call, commit: string): Promise<Map<string, { path: string; mode: string; sha: string }>> {
  const found = await call<Tree>('GET', `/git/trees/${commit}?recursive=1`);
  if (found.truncated) throw new PublishError('the list of files is not whole');
  return new Map(found.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t]));
}

export interface Proposal { branch: string; base: string; tree: Entry[]; title: string; message: string; body: string; labels: string[] }

/** One commit on the branch, and its pull request, new or already open. */
export async function propose(call: Call, owner: string, p: Proposal): Promise<Pull> {
  const { tree } = await call<{ tree: { sha: string } }>('GET', `/git/commits/${p.base}`);
  const made = await call<{ sha: string }>('POST', '/git/trees', { base_tree: tree.sha, tree: p.tree });
  const commit = await call<{ sha: string }>('POST', '/git/commits', { message: p.message, tree: made.sha, parents: [p.base] });
  try {
    await call('PATCH', `/git/refs/heads/${p.branch}`, { sha: commit.sha, force: true });
  } catch (e) {
    if (!(e instanceof HttpError) || (e.status !== 422 && e.status !== 404)) throw e;
    await call('POST', '/git/refs', { ref: `refs/heads/${p.branch}`, sha: commit.sha });
  }
  const open = await call<Pull[]>('GET', `/pulls?state=open&head=${owner}:${encodeURIComponent(p.branch)}`);
  const pull = open[0] ?? (await call<Pull>('POST', '/pulls', { title: p.title, head: p.branch, base: 'main', body: p.body }));
  await startCheck(call, pull.number, p.labels, open.length > 0);
  return pull;
}

/** The product's own check starts when its label is set, so a new version needs the label again. */
export async function startCheck(call: Call, pull: number, labels: string[], again: boolean): Promise<void> {
  for (const label of labels) {
    if (again) await call('DELETE', `/issues/${pull}/labels/${encodeURIComponent(label)}`).catch((e: unknown) => { if (!(e instanceof HttpError) || e.status !== 404) throw e; });
    await call('POST', `/issues/${pull}/labels`, { labels: [label] });
  }
}

/** One branch and one pull request per ticket; a later try replaces the earlier one. */
export async function publish(call: Call, owner: string, c: Change): Promise<Pull> {
  const faults = refused(c);
  if (faults.length) throw new PublishError(faults.join('; '));
  return propose(call, owner, {
    branch: branchOf(c.issue), base: c.base, tree: entriesOf(c, await filesAt(call, c.base)), labels: c.labels, title: c.title, message: `${c.title}\n\nCloses #${c.issue}`,
    body: `Closes #${c.issue}\n\nMade by the assembly line: [run](${c.run}). The scenario checks were written by the architect before the coding.`,
  });
}

/** What a commit has to say about the files of one ticket. */
export function entriesOf(c: Pick<Change, 'ticket' | 'files' | 'proofs'>, known: Map<string, { path: string; mode: string; sha: string }>): Entry[] {
  const faults = refused(c);
  if (faults.length) throw new PublishError(faults.join('; '));
  const tree: Entry[] = [...c.files].map(([path, content]) => ({ path, mode: known.get(path)?.mode ?? '100644', type: 'blob', content }));
  for (const path of c.proofs) {
    const waiting = known.get(waitingOf(path, c.ticket.task, (p) => known.has(p)));
    if (!waiting) throw new PublishError(`the scenario check is not on the main branch: ${path}`);
    tree.push({ path, mode: waiting.mode, type: 'blob', sha: waiting.sha }, { path: waiting.path, mode: waiting.mode, type: 'blob', sha: null });
  }
  for (const path of [...c.files.keys()].filter((p) => changeOf(p))) {
    const text = known.get(waitingOf(changeOf(path)!, c.ticket.task, (p) => known.has(p)));
    if (text) tree.push({ path: text.path, mode: text.mode, type: 'blob', sha: null });
  }
  for (const [path, file] of known) if (c.ticket.remove.some((r) => inside(path, r))) tree.push({ path, mode: file.mode, type: 'blob', sha: null });
  return tree;
}
