import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { dataTests, touchesData } from './check-data.js';
import { fileFaults } from './check/files.js';
import { addedLines, leaks } from './check/scan.js';
import type { Config } from './config.js';
import type { Design } from './design.js';
import { joinChecks, type FileChange } from './merge/classify.js';
import { agreedOf } from './plan.js';
import { FIRST_TO_END, isHelper, isNeeded, isProof, proofEnv, runProof, type ProofRun } from './review/proof.js';
import { newRuleFaults } from './rules/check.js';
import type { Ticket } from './ticket/format.js';

/** The tests of a pull request, in this order; the first failure stops the run (design, section 6). */
export const TESTS = ['files', 'rules', 'unit', 'scenarios', 'accessibility', 'data', 'keys'] as const;
export type TestName = (typeof TESTS)[number];

/** The tests that run at once after each answer. The slow ones of the product run in the pull request. */
export const QUICK: TestName[] = ['files', 'rules', 'scenarios', 'keys'];

export interface Change {
  ticket: Ticket;
  config: Config;
  design: Design;
  /** two folders of the product: before the change, and with it */
  base: string;
  head: string;
  changes: FileChange[];
  /** the commit an answer was written on; the rules of the product look only at what came after it */
  on?: string;
  /** `git diff -U0` between the two */
  diff: string;
  ruff: string;
  /** issues that go live together: every finished check runs, not only those of the changed files, for so many minutes */
  whole?: number;
  /** minutes a command of the product may take; 25 when nothing is said */
  minutes?: number;
}

/** An answer is compared with the product it was written on, not with the main branch: what others wrote before was looked at already. */
const ON = 'line-base';

export interface TestResult { name: TestName; result: 'passed' | 'failed' | 'not applicable'; log: string }

const git = (folder: string, ...args: string[]) => execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });

/** What a commit changed. Only an exact move counts as a move; everything else is a removal and a new file. */
export function changesOf(folder: string, base: string, head = 'HEAD'): { changes: FileChange[]; diff: string } {
  const fields = git(folder, 'diff', '--raw', '--no-abbrev', '-M100%', '-z', base, head).split('\0').filter(Boolean);
  const changes: FileChange[] = [];
  for (let i = 0; i < fields.length;) {
    const [, , was, is, kind = ''] = fields[i++]!.split(' ');
    if (kind.startsWith('R')) changes.push({ status: 'renamed', oldPath: fields[i++]!, path: fields[i++]!, exact: true });
    else changes.push({ status: kind === 'A' ? 'added' : kind === 'D' ? 'deleted' : 'modified', path: fields[i++]!, blob: kind === 'D' ? was : is });
  }
  return { changes: joinChecks(changes), diff: git(folder, 'diff', '-U0', '-M100%', '--no-color', '--no-ext-diff', base, head) };
}

/** These words stand under the log of a command that was stopped. */
export const NOT_ENDED = 'The command was stopped, because it did not end in';

/** A command of the product. It sees no key of the job, and packages install without running their scripts. */
export function productCommand(folder: string, command: string, minutes = 25, more: NodeJS.ProcessEnv = {}): { ok: boolean; log: string } {
  const env = { ...proofEnv(), npm_config_ignore_scripts: 'true', PIP_ONLY_BINARY: ':all:', PIP_DISABLE_PIP_VERSION_CHECK: '1', PYTHONPATH: '.', ...more };
  const done = spawnSync('bash', ['-c', `${FIRST_TO_END}\n${command}`], { cwd: folder, env, encoding: 'utf8', timeout: minutes * 60_000, maxBuffer: 1 << 28 });
  const late = (done.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT' ? `\n${NOT_ENDED} ${minutes} minutes.` : '';
  const log = `${`${done.stdout ?? ''}${done.stderr ?? ''}`.trim()}${late}`.trim();
  return { ok: done.status === 0, log: log.split('\n').slice(-80).join('\n') };
}

/** What helps the coder: the failed cases, without those that passed and without the inside of a crash. */
export function proofFaults(path: string, run: ProofRun): string {
  if (run.crashed) {
    // The reason stands above the last lines when a program that the check started broke off and the other cases went on.
    const all = run.log.trim().split('\n');
    const told = (i: number) => /^FAILED |^[\w.]*(Error|Exception): /.test(all[i] ?? '');
    return `${path} did not run to its end:\n${all.filter((_, i) => i >= all.length - 6 || told(i) || (/^\s+at /.test(all[i]!) && told(i - 1))).join('\n')}`;
  }
  const failed = run.log.split('\n').filter((l) => !/^(ok |\d+ cases, )/.test(l)).join('\n').trim();
  return `${path}\n${failed.replace(/\['Traceback.*?'([^']+)'\]/g, 'the program crashed: $1')}`;
}

/**
 * Many issues are written side by side, so a file this one reads may still be missing; it goes live before this one does.
 * Until then the file with its agreed names stands in its place, for as long as `work` runs. It is never committed.
 */
function withAgreed<T>(c: Change, work: () => T): T {
  const missing = [...new Set(c.ticket.read)].filter((p) => !existsSync(join(c.head, p)) && existsSync(join(c.head, agreedOf(p))));
  for (const p of missing) {
    mkdirSync(dirname(join(c.head, p)), { recursive: true });
    cpSync(join(c.head, agreedOf(p)), join(c.head, p));
  }
  try {
    return work();
  } finally {
    for (const p of missing) rmSync(join(c.head, p));
  }
}

/** The program looked for a file that is not there. */
const MISSING = /No module named|cannot import name|Could not resolve|Cannot find module|Failed to resolve/;

/** The coder made up a module of the product: what does its folder really hold? */
function madeUp(head: string, log: string): string {
  const names = [...new Set([...log.matchAll(/No module named '([\w.]+)'/g)].map((m) => m[1]!))];
  return names.flatMap((name) => {
    const folder = name.split('.').slice(0, -1).join('/');
    if (!folder || !existsSync(join(head, folder)) || existsSync(join(head, agreedOf(`${name.replaceAll('.', '/')}.py`)))) return [];
    return [`\nTo do: there is no module ${name}, and none may be made up or replaced by a stand-in. Do its work in your own file, or use one of these of ${folder}/: ${readdirSync(join(head, folder)).filter((f) => f.endsWith('.py')).join(', ')}`];
  }).join('');
}

/** The finished check fails in the same way without the change, so another issue broke it (issue 139). It stops that one when its group goes live. */
const redBefore = (c: Change, path: string, run: ProofRun): boolean => existsSync(join(c.base, path)) && proofFaults(path, runProof(c.base, path, { PYTHONPATH: c.base })) === proofFaults(path, run);

function scenarios(c: Change): { ok: boolean; log: string } {
  const changed = c.changes.flatMap((x) => [x.path, x.oldPath ?? x.path]);
  const text = (p: string) => (existsSync(join(c.head, p)) ? readFileSync(join(c.head, p), 'utf8') : '');
  const all = git(c.head, 'ls-files').split('\n').filter((p) => isProof(p) && !isHelper(p) && isNeeded(p, text(p), changed));
  const mine = [...c.ticket.create, ...c.ticket.change].filter(isProof);
  const faults: string[] = [];
  const old: string[] = [];
  let count = 0;
  for (const path of [...mine, ...all.filter((p) => !mine.includes(p))]) {
    if (!existsSync(join(c.head, path))) {
      faults.push(`the scenario check is missing: ${path}`);
      continue;
    }
    const alone = () => runProof(c.head, path, { PYTHONPATH: c.head });
    const first = alone();
    const run = mine.includes(path) && MISSING.test(first.log) ? withAgreed(c, alone) : first;
    count += run.cases.length;
    const bad = run.crashed || run.cases.some((x) => x.result !== 'ok');
    if (!bad) continue;
    if (!mine.includes(path) && redBefore(c, path, run)) {
      old.push(path);
      continue;
    }
    faults.push(`${mine.includes(path) ? '' : 'The change broke something finished earlier. '}${proofFaults(path, run)}${madeUp(c.head, run.log)}`);
  }
  const others = c.whole === undefined || faults.length ? undefined : finished(c, c.whole, new Set([...mine, ...all]));
  if (others) faults.push(...others.faults);
  return { ok: !faults.length, log: [...faults, ...(old.length ? [`These finished checks were red before this change in the same way, so it is not judged by them: ${old.join(', ')}`] : []), ...(others?.notes ?? [])].join('\n\n') || `${count} cases passed` };
}

/**
 * The finished checks that name none of the changed files. Each issue passed alone, and the group broke such a check all the
 * same (29 Dec 2026). A check that is red in the same way without the group is no fault of it; it is named. When the time
 * is over the rest is counted, not called green. Each landing starts at another place, so that in time all are asked.
 */
function finished(c: Change, minutes: number, asked: Set<string>): { faults: string[]; notes: string[] } {
  const end = Date.now() + minutes * 60_000;
  const list = git(c.head, 'ls-files').split('\n').filter((p) => isProof(p) && !isHelper(p) && !asked.has(p) && isNeeded(p, readFileSync(join(c.head, p), 'utf8'), [p]));
  const from = list.length ? parseInt(git(c.head, 'rev-parse', 'HEAD').slice(0, 8), 16) % list.length : 0;
  const faults: string[] = [];
  const old: string[] = [];
  let left = list.length;
  for (const path of [...list.slice(from), ...list.slice(0, from)]) {
    if (Date.now() > end) break;
    left--;
    const result = (folder: string) => runProof(folder, path, { PYTHONPATH: folder });
    const run = result(c.head);
    if (!run.crashed && run.cases.every((x) => x.result === 'ok')) continue;
    if (redBefore(c, path, run)) old.push(path);
    else faults.push(`The change broke something finished earlier. ${proofFaults(path, run)}`);
  }
  return { faults, notes: [
    ...(old.length ? [`These finished checks are red on the main branch too, so this group did not break them: ${old.join(', ')}`] : []),
    `${list.length - left} of ${list.length} finished checks of other files were asked${left ? `, ${left} were not, because the time was over` : ''}`,
  ] };
}

const RUN: Record<TestName, (c: Change) => { ok: boolean; log: string } | undefined> = {
  files: (c) => {
    const faults = fileFaults(c.ticket, c.changes);
    return { ok: !faults.length, log: faults.join('\n') };
  },
  rules: (c) => {
    const checks = [...c.ticket.create, ...c.ticket.change].filter((p) => isProof(p) && existsSync(join(c.head, p))).map((p) => readFileSync(join(c.head, p), 'utf8')).join('\n');
    const faults = newRuleFaults(c.base, c.head, c.changes.filter((x) => x.status !== 'deleted' && !isProof(x.path)).map((x) => x.path), c.design, c.ruff, c.ticket.divide.length ? [...c.ticket.divide, ...c.ticket.create] : [], checks, c.whole !== undefined);
    if (faults.length) return { ok: false, log: faults.join('\n') };
    // A product of several parts can look at CHANGED_FILES and check only the part that changed.
    for (const command of [c.config.commands.lint, c.config.commands.typecheck]) {
      const done = command ? withAgreed(c, () => productCommand(c.head, command, c.minutes, { CHANGED_FILES: c.changes.map((x) => x.path).join('\n'), ...(c.on ? { GITHUB_BASE_REF: ON } : {}) })) : undefined;
      if (done && !done.ok) return done;
    }
    return { ok: true, log: '' };
  },
  unit: (c) => productCommand(c.head, c.config.commands.test, c.minutes),
  scenarios,
  // axe runs inside the browser tests of a web product.
  accessibility: (c) => (c.config.commands.e2e ? productCommand(c.head, c.config.commands.e2e, c.minutes) : undefined),
  data: (c) => (touchesData(c.changes, c.config) ? dataTests(c.head, c.config) : undefined),
  keys: (c) => {
    const faults = leaks(addedLines(c.diff));
    return { ok: !faults.length, log: faults.join('\n') };
  },
};

export function runTests(c: Change, names: readonly TestName[] = TESTS): TestResult[] {
  const results: TestResult[] = [];
  if (c.on) git(c.head, 'update-ref', `refs/remotes/origin/${ON}`, c.on);
  for (const name of TESTS.filter((t) => names.includes(t))) {
    const done = RUN[name](c);
    results.push(done ? { name, result: done.ok ? 'passed' : 'failed', log: done.log } : { name, result: 'not applicable', log: '' });
    // After an answer the coder hears about its rules and its scenarios together, so that one try can mend both.
    if (done && !done.ok && !(names === QUICK && name !== 'files' && !done.log.includes('syntax-error'))) break;
  }
  return results;
}

/** The part of a failed run that goes back to the coder. */
export const failureText = (results: TestResult[]) => results.filter((r) => r.result === 'failed').map((r) => `[${r.name}]\n${r.log}`).join('\n\n');
