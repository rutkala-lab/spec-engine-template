import { inside } from '../design.js';
import { isOurs, isProof, waitsFor } from '../review/proof.js';
import { isFirstOf, isSpent, type FileChange } from '../merge/classify.js';
import type { Ticket } from '../ticket/format.js';

/** Does this issue come after others that were divided from the same one? The script that divides an issue writes these words. */
export const isLater = (goal: string): boolean => Number(/\bThis is part (\d+) of \d+\b/.exec(goal)?.[1] ?? 1) > 1;

/** Test 1 of a pull request: exactly the named files, and no scenario check, rule or workflow but its own waiting ones. */
export function fileFaults(ticket: Ticket, changes: FileChange[]): string[] {
  const named = [...ticket.change, ...ticket.create];
  const faults: string[] = [];
  const touched = new Set<string>();
  for (const c of changes) {
    if ((isFirstOf(c) || (c.status === 'renamed' && c.exact && c.oldPath && waitsFor(c.oldPath, c.path))) && named.includes(c.path)) {
      touched.add(c.path);
      continue;
    }
    if (isSpent(c, changes)) continue;
    const paths = c.status === 'renamed' ? [{ path: c.oldPath!, gone: true }, { path: c.path, gone: false }] : [{ path: c.path, gone: c.status === 'deleted' }];
    for (const { path, gone } of paths) {
      touched.add(path);
      if (isOurs(path, gone)) faults.push(`a coder may not touch ${path}`);
      else if (isProof(path)) faults.push(`a scenario check is the architect's: ${path}`);
      else if (gone ? !ticket.remove.some((r) => inside(path, r)) : !named.includes(path)) faults.push(gone ? `the issue does not remove ${path}` : `the issue does not name ${path}`);
    }
  }
  // A later part of a divided issue may find its work done by an earlier one. Its own check still has to pass.
  if (isLater(ticket.goal) && named.some((f) => isProof(f) && touched.has(f))) return faults;
  for (const f of named) if (!touched.has(f)) faults.push(`the issue names ${f}, but nothing changed there. Write there what the goal makes new.`);
  return faults;
}
