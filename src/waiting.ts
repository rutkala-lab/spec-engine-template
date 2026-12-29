import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { toTicket, type BacklogTicket } from './import.js';
import { isProof, waitingOf, placeProof, runProof } from './review/proof.js';
import { watchWrites } from './review/writes.js';
import { checkReview } from './review/technical.js';
import { solvedOf } from './stations.js';

/**
 * The review of the tests that wait for their issue, as a round makes it before the coding: each one runs to its end on
 * the product of today, fails for every scenario, holds every example and writes nothing into the product (C-05, looked at here only). For the architect, while writing them. The
 * product is left as it was. Gives the faults of each issue; an issue without a waiting test is left out.
 */
export function reviewWaiting(folder: string, tickets: BacklogTicket[], more: Record<string, string> = {}): Map<string, string[]> {
  const faults = new Map<string, string[]>();
  for (const t of tickets) {
    const tests = t.target_files.filter(isProof);
    if (!tests.some((f) => existsSync(join(folder, waitingOf(f, t.ticket_id, (p) => existsSync(join(folder, p))))))) continue;
    const kept = mkdtempSync(join(tmpdir(), 'kept-'));
    const before = tests.filter((f) => existsSync(join(folder, f)));
    before.forEach((f, i) => cpSync(join(folder, f), join(kept, String(i))));
    try {
      faults.set(t.ticket_id, checkReview(toTicket(t, []), (path) => {
        const text = placeProof(folder, path, t.ticket_id);
        if (text === undefined) return undefined;
        const wrote = watchWrites(folder);
        return { text, run: runProof(folder, path, { PYTHONPATH: resolve(folder), PYTHONDONTWRITEBYTECODE: '1', ...more }), wrote: wrote() };
      }, !existsSync(join(folder, solvedOf(t.ticket_id)))));
    } finally {
      for (const f of tests) rmSync(join(folder, f), { force: true });
      before.forEach((f, i) => cpSync(join(kept, String(i)), join(folder, f)));
      rmSync(kept, { recursive: true });
    }
  }
  return faults;
}
