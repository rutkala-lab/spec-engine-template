import type { Call } from '../github.js';
import { filesAt, propose, type Entry, type Pull } from '../publish.js';

/** A later change touched the same file, so the undo cannot be made by script. The owner is told and the line halts. */
export class UndoConflict extends Error {}

interface Commit { sha: string; parents: { sha: string }[]; files?: { filename: string; previous_filename?: string }[] }

/**
 * Proposes the state before a merge for the files it changed. It goes through a pull request, because the main branch
 * takes nothing else, and the product's own deploy brings the version before back. Stored data stays as it is.
 */
export async function undo(call: Call, owner: string, issue: number, merge: string, labels: string[], why: string): Promise<Pull> {
  const files: NonNullable<Commit['files']> = [];
  let parent = '';
  for (let page = 1; ; page++) {
    const part = await call<Commit>('GET', `/commits/${merge}?per_page=100&page=${page}`);
    parent = part.parents[0]!.sha;
    files.push(...(part.files ?? []));
    if ((part.files ?? []).length < 100) break;
  }
  const paths = [...new Set(files.flatMap((f) => (f.previous_filename ? [f.filename, f.previous_filename] : [f.filename])))];
  const main = (await call<{ object: { sha: string } }>('GET', '/git/ref/heads/main')).object.sha;
  const [before, merged, now] = [await filesAt(call, parent), await filesAt(call, merge), await filesAt(call, main)];
  const later = paths.filter((p) => merged.get(p)?.sha !== now.get(p)?.sha || merged.get(p)?.mode !== now.get(p)?.mode);
  if (later.length) throw new UndoConflict(`changed again since then: ${later.join(', ')}`);
  const tree = paths.flatMap((path): Entry[] => {
    const old = before.get(path);
    if (old) return [{ path, mode: old.mode, type: 'blob', sha: old.sha }];
    return now.has(path) ? [{ path, mode: now.get(path)!.mode, type: 'blob', sha: null }] : [];
  });
  const title = `Undo ${merge.slice(0, 7)} of #${issue}`;
  return propose(call, owner, {
    branch: `line/undo-${issue}`, base: main, tree, labels, title, message: `${title}\n\n${why}\n\nCloses #${issue}`,
    body: `Closes #${issue}\n\n${why}\n\nThis brings back the version before. Stored data stays as it is. The issue is opened again after the merge.`,
  });
}
