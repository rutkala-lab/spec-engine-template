import { inside } from './design.js';
import { HttpError, type Call } from './github.js';
import { pendingOf } from './review/proof.js';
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
    ...paths.filter((p) => /^\.(github|assembly)(\/|$)/i.test(p)).map((p) => `the line never writes ${p}`),
    ...paths.filter((p) => p.startsWith('/') || p.split('/').some((x) => x === '..' || x === '.' || x === '')).map((p) => `not a path inside the product: ${p}`),
    ...written.filter((p) => ![...change, ...create].includes(p)).map((p) => `the issue does not name ${p}`),
    ...c.proofs.filter((p) => c.files.has(p)).map((p) => `a scenario check came with the answer: ${p}`),
  ];
}

interface Tree { tree: { path: string; mode: string; type: string; sha: string }[]; truncated: boolean }
interface Pull { number: number; html_url: string }

/** One branch and one pull request per ticket; a later try replaces the earlier one. Returns the pull request. */
export async function publish(call: Call, owner: string, c: Change): Promise<Pull> {
  const faults = refused(c);
  if (faults.length) throw new PublishError(faults.join('; '));
  const before = await call<Tree>('GET', `/git/trees/${c.base}?recursive=1`);
  if (before.truncated) throw new PublishError('the list of files is not whole');
  const known = new Map(before.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t]));
  const mode = (path: string) => known.get(path)?.mode ?? '100644';
  const tree: { path: string; mode: string; type: 'blob'; content?: string; sha?: string | null }[] = [];
  for (const [path, content] of c.files) tree.push({ path, mode: mode(path), type: 'blob', content });
  for (const path of c.proofs) {
    const waiting = known.get(pendingOf(path));
    if (!waiting) throw new PublishError(`the scenario check is not on the main branch: ${path}`);
    tree.push({ path, mode: waiting.mode, type: 'blob', sha: waiting.sha }, { path: waiting.path, mode: waiting.mode, type: 'blob', sha: null });
  }
  for (const [path, file] of known) if (c.ticket.remove.some((r) => inside(path, r))) tree.push({ path, mode: file.mode, type: 'blob', sha: null });
  const made = await call<{ sha: string }>('POST', '/git/trees', { base_tree: c.base, tree });
  const commit = await call<{ sha: string }>('POST', '/git/commits', { message: `${c.title}\n\nCloses #${c.issue}`, tree: made.sha, parents: [c.base] });
  const branch = branchOf(c.issue);
  try {
    await call('PATCH', `/git/refs/heads/${branch}`, { sha: commit.sha, force: true });
  } catch (e) {
    if (!(e instanceof HttpError) || (e.status !== 422 && e.status !== 404)) throw e;
    await call('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit.sha });
  }
  const open = await call<Pull[]>('GET', `/pulls?state=open&head=${owner}:${encodeURIComponent(branch)}`);
  const pull = open[0] ?? (await call<Pull>('POST', '/pulls', { title: c.title, head: branch, base: 'main', body: `Closes #${c.issue}\n\nMade by the assembly line: [run](${c.run}). The scenario checks were written by the architect before the coding.` }));
  // The product's check starts when the label is set, so a later try sets it again.
  for (const label of c.labels) {
    if (open[0]) await call('DELETE', `/issues/${pull.number}/labels/${encodeURIComponent(label)}`).catch((e: unknown) => { if (!(e instanceof HttpError) || e.status !== 404) throw e; });
    await call('POST', `/issues/${pull.number}/labels`, { labels: [label] });
  }
  return pull;
}
