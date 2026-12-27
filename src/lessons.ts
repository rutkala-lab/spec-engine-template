import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { GitHub } from './github.js';
import type { Start } from './stations.js';

/** One cause of failed tries in a run: how often, on which issues, and how many of those issues passed later. */
export interface Lesson { cause: string; tries: number; issues: string[]; passedLater: number; example: string }
export interface Lessons { issues: number; passed: number; tries: number; failed: number; lessons: Lesson[] }

const ERROR = /\b([A-Z][A-Za-z]*(?:Error|Exception|Refused))\b/;
const CODE = /\b([A-Z]{1,4}\d{3,4})\b/;

/** A text without what differs from issue to issue, so that the same cause gets the same name. */
export const plain = (text: string): string => text
  .replace(/["'`][^"'`]*["'`]/g, '…')
  .replace(/(?:[\w.@-]+\/)+[\w.@-]*|\b[\w-]+\.(?:py|ts|tsx|mjs|js|sql|ya?ml|json|csv|md)\b/g, '<file>')
  .replace(/\b[A-Z]+-\d+(?:-\d+)?\b/g, '<issue>')
  .replace(/\d+/g, 'N').replace(/\s+/g, ' ').trim().slice(0, 100);

/** The causes that one failed try names, each once, with the line that shows it. */
export function causes(failed: string): Map<string, string> {
  const out = new Map<string, string>();
  const add = (cause: string, line: string) => void (out.has(cause) || out.set(cause, line.trim().slice(0, 300)));
  let part = '';
  let test: { cause: string; line: string } | undefined;
  const close = () => { if (test) add(test.cause, test.line); test = undefined; };
  for (const line of failed.split('\n')) {
    const head = /^\[(\w+)\]$/.exec(line.trim());
    if (head) { close(); part = head[1]!; continue; }
    if (!line.trim()) continue;
    if (!part) { add(`answer not usable: ${plain(line)}`, line); return out; }
    if (part === 'scenarios') {
      const error = ERROR.exec(line)?.[1];
      if (/^FAILED\b/.test(line)) { close(); test = { cause: 'test: wrong result', line }; }
      if (test && error && !/^(ProofError|AssertionError)$/.test(error)) test = { cause: `test: the program ends with ${error}`, line: line.startsWith('FAILED') ? line : `${test.line.slice(0, 120)} … ${line.trim()}` };
      if (/broke something finished earlier/.test(line)) add('test: a finished issue broke', line);
      continue;
    }
    if (/^(?:shell|env):/.test(line)) continue;
    const code = CODE.exec(line)?.[1];
    if (code) add(`rule ${code}`, line);
    else if (line.includes('invalid-syntax')) add('rule: the file is no valid Python', line);
    else if (/^FAIL /.test(line)) add(`check: ${plain(line.slice(5))}`, line);
    else if (/^[\w./-]+(?:, line \d+)?: /.test(line)) add(`rule: ${plain(line.replace(/^[\w./-]+(?:, line \d+)?: /, ''))}`, line);
  }
  close();
  // A linter that fails says so once by name and once by rule; the rule says more.
  if ([...out.keys()].some((k) => k.startsWith('rule '))) out.delete('check: ruff check');
  if (!out.size) add(`${part || 'answer'}: ${plain(failed.split('\n').find((l) => l.trim() && !l.startsWith('[')) ?? 'no reason given')}`, failed);
  return out;
}

/** The last known state of every issue in the saved batches of a run: a later step of a round holds all tries of the earlier ones. */
export function readRun(folder: string): Start[] {
  const files = (dir: string): string[] => readdirSync(dir).sort().flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : n === 'batch.json' ? [join(dir, n)] : []));
  const best = new Map<string, Start>();
  for (const file of files(folder)) {
    const round = /round-(\d+)-/.exec(file)?.[1] ?? '';
    for (const s of (JSON.parse(readFileSync(file, 'utf8')) as { starts?: Start[] }).starts ?? []) {
      const known = best.get(`${round}:${s.issue}`);
      if (!known || s.failures.length > known.failures.length || (s.failures.length === known.failures.length && s.result === 'passed')) best.set(`${round}:${s.issue}`, s);
    }
  }
  return [...best.values()];
}

export function learn(starts: Pick<Start, 'title' | 'result' | 'failures'>[]): Lessons {
  const id = (title: string) => title.split(':')[0]!;
  const passed = new Set(starts.filter((s) => s.result === 'passed').map((s) => id(s.title)));
  const found = new Map<string, { tries: number; issues: Set<string>; example: string }>();
  // The round before hands its last failure on, so it stands twice: only a failure in a group is written down nowhere else.
  const own = (s: Pick<Start, 'failures'>) => s.failures.filter((f) => !f.failed.startsWith('**The next round goes on with it**'));
  for (const s of starts) for (const f of own(s)) for (const [cause, line] of causes(f.failed.replace(/^\*\*.*\*\*\n(?:- .*\n)?/, ''))) {
    const one = found.get(cause) ?? { tries: 0, issues: new Set<string>(), example: `${id(s.title)}: ${line}` };
    one.tries++;
    one.issues.add(id(s.title));
    found.set(cause, one);
  }
  const failed = starts.reduce((n, s) => n + own(s).length, 0);
  return {
    issues: new Set(starts.map((s) => id(s.title))).size, passed: passed.size, failed,
    tries: failed + starts.filter((s) => s.result === 'passed').length,
    lessons: [...found].map(([cause, f]) => ({ cause, tries: f.tries, issues: [...f.issues].sort(), passedLater: [...f.issues].filter((i) => passed.has(i)).length, example: f.example }))
      .sort((a, b) => b.issues.length - a.issues.length || b.tries - a.tries || a.cause.localeCompare(b.cause)),
  };
}

const cell = (text: string) => text.replace(/[|\n\r]/g, ' ').replace(/`/g, "'");

export const lessonsText = (l: Lessons, name: string): string => `# Failures of ${name}

${l.issues} issues, ${l.passed} passed. ${l.tries} tries, ${l.failed} of them failed. One try can fail for several causes.

| Cause | Tries | Issues | Passed later | Example |
|---|---|---|---|---|
${l.lessons.map((x) => `| ${cell(x.cause)} | ${x.tries} | ${x.issues.length} | ${x.passedLater} | \`${cell(x.example).slice(0, 220)}\` |`).join('\n')}
`;

/** The answers of the architect to earlier causes: the rows of LESSONS.md, cause in the first column, answer in the second. */
export const answered = (text: string): Map<string, string> => new Map(text.split('\n').flatMap((l) => {
  const [, cause, answer] = l.split('|').map((c) => c.trim());
  return cause?.startsWith('`') && answer ? [[cause.replace(/`/g, ''), answer] as [string, string]] : [];
}));

/** What the architect has to read: causes without an answer that hit two issues or more, and answers that did not help. */
export function toLearn(l: Lessons, known: Map<string, string>): { fresh: Lesson[]; back: Lesson[] } {
  const many = l.lessons.filter((x) => x.issues.length > 1);
  return { fresh: many.filter((x) => !known.has(cell(x.cause))), back: many.filter((x) => known.has(cell(x.cause))) };
}

export const LEARN = 'Learn from the runs of the assembly line';

/** One open issue holds what the runs teach. The next backlog gets no workflow while it is open (LIFECYCLE.md, step 6). */
export async function tellArchitect(gh: Pick<GitHub, 'listIssues' | 'createIssue' | 'addComment'>, login: string, l: Lessons, known: Map<string, string>, name: string): Promise<void> {
  if (!l.failed) return;
  const { fresh, back } = toLearn(l, known);
  const list = (title: string, all: Lesson[], more: (x: Lesson) => string) => (all.length ? [`## ${title}`, ...all.map((x) => `- **${cell(x.cause)}**: ${x.tries} tries, ${x.issues.length} issues.${more(x)}`)] : []);
  const text = [
    `# ${name}`, `${l.issues} issues, ${l.passed} passed; ${l.failed} of ${l.tries} tries failed. The whole table is on the page of the run, under "Every issue is closed".`,
    ...list('New causes, without an answer yet', fresh, (x) => ` For example \`${cell(x.example).slice(0, 200)}\``),
    ...list('Causes that came back although they have an answer', back, (x) => ` The answer was: ${known.get(cell(x.cause))}`),
  ].join('\n\n').slice(0, 60_000);
  const open = (await gh.listIssues()).find((i) => i.title === LEARN && i.author === login && !i.closed);
  if (open) await gh.addComment(open.number, text);
  else await gh.createIssue(LEARN, `${text}\n\nEach cause gets an answer in LESSONS.md of the framework: a rule, a test, a script or a sentence for the coder. Then this issue is closed.`, []);
}
