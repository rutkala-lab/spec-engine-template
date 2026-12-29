import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * A scenario check written by the architect: a file in a subfolder of `proof`. A Python file directly in `proof` is a tool
 * of the checks, which a ticket may change like any program. Stored samples are data, and a waiting check is none yet.
 */
export const isProof = (path: string) => !path.startsWith('.assembly/') && /(^|\/)proof\/(?!samples\/)(?:[^/]+\/[^/]+\.(py|mjs)|[^/]+\.mjs)$/.test(path);

/** Files no coder touches: rules and workflows are the architect's. A ticket may remove what else lies in `.github`. */
export const isOurs = (path: string, gone = false) => /^\.(github|assembly|spec-engine)(\/|$)/i.test(path)
  && !(gone && /^\.github\/(?!workflows|actions|codeowners)[^/]/i.test(path));

/**
 * Must this check run after these files changed? It names what it proves, `PROVES = ["app/*.py"]`, where `*` also covers
 * subfolders. One without that line always runs; directly in the folder `proof` such a file is a tool of the checks.
 */
export function isNeeded(path: string, text: string, changed: string[]): boolean {
  const named = /^(?:export )?(?:const )?PROVES = \[([^\]]*)\]/m.exec(text)?.[1];
  if (named === undefined) return !/(^|\/)proof\/[^/]+$/.test(path);
  const files = [path, ...[...named.matchAll(/(["'])(.+?)\1/g)].map((m) => m[2]!)].map((f) => new RegExp(`^${f.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`));
  return changed.some((c) => files.some((f) => f.test(c)));
}

/** A file that holds facts and no code. When it waits finished, no model writes it. */
/** A program that several checks share. It is the architect's like a check, but it proves nothing alone and is never run as one. */
export const isHelper = (path: string) => /(^|\/)proof\/(?:[^/]+\/)*worlds\//.test(path);

export const isList = (path: string) => /\.(csv|json|ya?ml|ipynb)$/.test(path);

/** Where a check waits until its ticket is coded, so that the main branch never holds a check that fails. */
export const pendingOf = (path: string) => `.assembly/proof/${path}`;

/**
 * Where the architect's change of a file waits that no coder writes: the patch of a document, or the lines that a list of
 * steps gets. Undefined for every other file.
 */
export const changeOf = (path: string): string | undefined => (path.endsWith('.md') ? `${path}.patch` : /(^|\/)steps\.yaml$/.test(path) ? `${path}.lines` : undefined);

/** A list of steps gets lines only, so several issues may add to one at the same time. */
export const isSteps = (path: string): boolean => changeOf(path)?.endsWith('.lines') ?? false;

/** The steps below this line stay the last ones of their list. */
const LAST = '# last';
/** At the end of a step: it stands in place of the step with the same name. */
const INSTEAD = '# instead';

/**
 * The list with every step of `more` that it does not have by name. A step may take several lines, the later ones set in.
 * `more` may be a whole older list, so a step that is there stays, except where the new one says `# instead`.
 */
export function joinSteps(now: string, more: string): string {
  const entries = (text: string) => text.trimEnd().split(/\n(?=\S)/).filter((e) => e.trim());
  const name = (e: string) => /^[^\s#][^:]*(?=:)/m.exec(e)?.[0] ?? e;
  const all = entries(now);
  let tail = false;
  for (const e of entries(more)) {
    tail ||= e === LAST;
    const at = all.findIndex((a) => name(a) === name(e));
    const last = all.indexOf(LAST);
    if (at < 0) all.splice(last < 0 || tail ? all.length : last, 0, e);
    else if (e.endsWith(INSTEAD)) all[at] = e;
  }
  return `${all.join('\n')}\n`;
}

/** Where it waits for this issue. When several issues change one file, the id of the issue stands behind its name. */
export function waitingOf(path: string, task: string | undefined, has: (path: string) => boolean): string {
  const own = `${pendingOf(path)}.${task}`;
  return task && has(own) ? own : pendingOf(path);
}

/** Did this waiting file belong to that path? */
export const waitsFor = (waiting: string, path: string): boolean => waiting.startsWith(pendingOf(path)) && /^(\.[A-Z]+-\d+)?$/.test(waiting.slice(pendingOf(path).length));

export interface Case { scenario: string; name: string; result: 'ok' | 'FAILED' | 'skipped' }
export interface ProofRun { cases: Case[]; crashed: boolean; log: string }

/**
 * A check prints one line per case, `ok <scenario> <words>` or `FAILED <scenario> <words>`, then `<n> cases, <m> failed`,
 * and ends with 0 or 1. Anything else is a crash.
 */
export function readRun(log: string, exit: number | null): ProofRun {
  const cases = [...log.matchAll(/^(ok|FAILED|skipped) (\S+) ?(.*)$/gm)].map((m): Case => ({ result: m[1] as Case['result'], scenario: m[2]!, name: m[3]! }));
  const failed = cases.filter((c) => c.result === 'FAILED').length;
  const last = log.trimEnd().split('\n').at(-1);
  const whole = last === `${cases.length} cases, ${failed} failed` && exit === (failed ? 1 : 0);
  return { cases, crashed: !cases.length || !whole, log };
}

/** What a check may see. Nothing of the job is passed on, so a key in it cannot leak (S-REV-102-6). */
export const proofEnv = (env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => ({ PATH: env['PATH'], HOME: env['HOME'], LANG: 'C.UTF-8' });

/**
 * A program that never stops filling the memory takes the whole machine with it, and the answers of every other issue there.
 * So the system ends the tested program first, and a check in Python gets at most 6 GB. Node.js has a limit of its own.
 */
export const FIRST_TO_END = 'echo 1000 2>/dev/null > /proc/self/oom_score_adj || true;';
const LIMITED = `${FIRST_TO_END} [ "$1" != python3 ] || ulimit -v 6291456; exec env -u PWD -u OLDPWD -u SHLVL -u _ "$@"`;

export function runProof(folder: string, path: string, more: Record<string, string> = {}, seconds = 300): ProofRun {
  const command = path.endsWith('.py') ? 'python3' : 'node';
  const done = spawnSync('sh', ['-c', LIMITED, 'check', command, path], { cwd: folder, env: { ...proofEnv(), ...more }, encoding: 'utf8', timeout: seconds * 1000, maxBuffer: 1 << 26 });
  const run = readRun(`${done.stderr ?? ''}${done.stdout ?? ''}`, done.status);
  // A check may print its last line and break after it; the exit code 1 then looks like a failed case.
  return done.status && /^Traceback \(most recent call last\)|^Node\.js v\d/m.test(done.stderr ?? '') ? { ...run, crashed: true } : run;
}

/** Puts a waiting check into its place in a throwaway copy of the product; its text, or undefined when there is none. */
export function placeProof(folder: string, path: string, task?: string): string | undefined {
  const waiting = join(folder, waitingOf(path, task, (p) => existsSync(join(folder, p))));
  if (!existsSync(waiting)) return undefined;
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  cpSync(waiting, join(folder, path));
  return readFileSync(waiting, 'utf8');
}
