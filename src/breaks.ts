import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changesOf } from './check.js';
import { isProof, proofEnv, runProof } from './review/proof.js';
import type { Ticket } from './ticket/format.js';

/**
 * Does the scenario check notice a fault in the new code? A script makes small faults in the lines the coder wrote, one
 * at a time, and runs the check of the issue on each. Not every fault can be noticed, since some change nothing that
 * can be seen, so a few that slip through are only named. When most slip through, the check is too weak to trust.
 */
interface Fault { path: string; line: number; what: string; text: string }
export interface Broken { tried: number; missed: string[]; weak: boolean }

const TOOL = fileURLToPath(new URL('../../tools/breaks.py', import.meta.url));
/** Fewer faults than this say nothing about a check. */
const ENOUGH = 4;

/** The new and changed lines of each file, from `git diff -U0`. */
export function newLines(diff: string): Map<string, number[]> {
  const lines = new Map<string, number[]>();
  let path = '';
  for (const row of diff.split('\n')) {
    if (row.startsWith('+++ ')) path = row.startsWith('+++ b/') ? row.slice(6) : '';
    const place = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(row);
    if (place && path) lines.set(path, [...(lines.get(path) ?? []), ...Array.from({ length: Number(place[2] ?? 1) }, (_, i) => Number(place[1]) + i)]);
  }
  return lines;
}

/** Spread over all files and lines, so that a long file does not use up the number alone. */
export const spread = <T>(all: T[], most: number): T[] => (all.length <= most ? all : Array.from({ length: most }, (_, i) => all[Math.floor((i * all.length) / most)]!));

export function breakIt(folder: string, base: string, ticket: Pick<Ticket, 'create' | 'change' | 'divide'>, most = 12, minutes = 4): Broken {
  const none = { tried: 0, missed: [], weak: false };
  const checks = [...ticket.create, ...ticket.change].filter(isProof);
  const wrote = [...newLines(changesOf(folder, base).diff)].filter(([p]) => !isProof(p) && /\.(py|sql|tsx?|m?js)$/.test(p));
  if (ticket.divide.length || !checks.length || !wrote.length) return none;
  const made = spawnSync('python3', ['-I', TOOL], { cwd: folder, input: JSON.stringify(wrote.map(([path, lines]) => ({ path, lines }))), env: proofEnv(), encoding: 'utf8', maxBuffer: 1 << 28 });
  if (made.status !== 0) throw new Error(`the faults could not be made: ${made.stderr}`);
  const until = Date.now() + minutes * 60_000;
  const missed: string[] = [];
  let tried = 0;
  for (const fault of spread(JSON.parse(made.stdout) as Fault[], most)) {
    if (Date.now() > until) break;
    const file = join(folder, fault.path);
    const good = readFileSync(file, 'utf8');
    // Python keeps a compiled copy that it takes for the same file when size and second are the same.
    const compiled = mkdtempSync(join(tmpdir(), 'breaks-'));
    try {
      writeFileSync(file, fault.text);
      const noticed = checks.some((check) => {
        const run = runProof(folder, check, { PYTHONPATH: resolve(folder), PYTHONPYCACHEPREFIX: compiled });
        return run.crashed || run.cases.some((c) => c.result === 'FAILED');
      });
      tried += 1;
      if (!noticed) missed.push(`${fault.path}:${fault.line}, ${fault.what}`);
    } finally {
      writeFileSync(file, good);
      rmSync(compiled, { recursive: true, force: true });
    }
  }
  return { tried, missed, weak: tried >= ENOUGH && missed.length * 2 > tried };
}
