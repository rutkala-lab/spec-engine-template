import { readFileSync } from 'node:fs';
import { ask, QuotaError, type Net, type Question, type Usage } from './model.js';
import { isProof } from './review/proof.js';
import { renderTicket, type Ticket } from './ticket/format.js';

/** Level 1 of the coder (design L-8 and L-20): one request, whole files back. It runs nothing. */
export const MODELS = { first: 'gemini-3.5-flash-lite', stronger: 'gemini-3.8-flash' };

/** Above this a file is shown with line numbers and comes back as edits; a long document is shown in part. */
const LONG = 8000;

/** The answer cannot be used. It counts as a try, and the reason goes into the next one. */
export class TryFailed extends Error {}
/** The coder says that the ticket cannot be done. The ticket goes to the architect and no try is counted. */
export class CannotDo extends Error {}

export type Files = Map<string, string>;

export interface Work {
  ticket: Ticket;
  /** the product's page for coders with its code rules, `.assembly/context.md` */
  context: string;
  /** the ticket's existing files and its scenario checks, as they are on the main branch */
  files: Files;
  /** the last try: its files as they were tested, and the tests that failed */
  last?: { files: Files; failed: string };
  /** files the architect has finished; the coder reads them and never writes them */
  given?: string[];
}

/** What the coder writes. The scenario checks, the text of documents and finished lists are the architect's. */
export const coderFiles = (t: Ticket, given: string[] = []): string[] => [...t.change, ...t.create].filter((f) => !isProof(f) && !f.endsWith('.md') && !given.includes(f));

function excerpt(lines: string[], names: string[]): (string | undefined)[] {
  const near = lines.map((l) => names.some((n) => l.includes(n)));
  return lines.map((l, i) => (i < 8 || l.startsWith('#') || near.slice(Math.max(0, i - 2), i + 3).some(Boolean) ? l : undefined));
}

function show(path: string, text: string, mine: string[]): string {
  const lines = text.split('\n');
  const long = text.length > LONG;
  if (mine.includes(path)) return `--- ${path}\n${(long ? lines.map((l, i) => `${i + 1}| ${l}`) : lines).join('\n')}`;
  const kept = long && path.endsWith('.md') ? excerpt(lines, mine) : lines;
  return `--- ${path}\n${kept.flatMap((l, i) => (l !== undefined ? [l] : kept[i - 1] !== undefined ? ['[lines left out]'] : [])).join('\n')}`;
}

const text = { type: 'string' };
const edit = { type: 'object', properties: { first: { type: 'integer' }, last: { type: 'integer' }, replace: text }, required: ['first', 'last', 'replace'] };

const prompt = () => readFileSync(new URL('../../prompts/code.md', import.meta.url), 'utf8');

/** Built only from the ticket's own sections and the product's files. Comments and reports never get here (S-COD-002-4). */
export function question(work: Work, model: string): Question {
  const mine = coderFiles(work.ticket, work.given);
  const shown = new Map([...work.files, ...(work.last?.files ?? [])]);
  const edits = mine.filter((p) => (shown.get(p)?.length ?? 0) > LONG);
  const others = [...work.ticket.change, ...work.ticket.create].filter((f) => !mine.includes(f));
  const files = [...mine, ...[...shown.keys()].filter((p) => !mine.includes(p))].flatMap((p) => (shown.has(p) ? [show(p, shown.get(p)!, mine)] : []));
  const again = work.last ? `\n\n# What to correct\nThe files above hold your last try. It failed these tests:\n\n${work.last.failed}\nCorrect it.` : '';
  return {
    model, thinking: 'low',
    input: [
      prompt().trim(), work.context.trim(), `# Issue\n\n${renderTicket(work.ticket).trim()}`,
      `# Files\nYou write: ${mine.join(', ')}.${others.length ? ` Already written by the architect, not by you: ${others.join(', ')}.` : ''}\n\n${files.join('\n')}`,
    ].join('\n\n') + again,
    schema: {
      type: 'object',
      properties: { ...Object.fromEntries(mine.map((p) => [p, edits.includes(p) ? { type: 'array', items: edit, minItems: 1 } : text])), cannotDo: text },
      required: [...mine, 'cannotDo'],
    },
  };
}

interface Edit { first: number; last: number; replace: string }

function applyEdits(path: string, before: string, edits: Edit[]): string {
  const lines = before.split('\n');
  let above = lines.length + 2;
  // From the end of the file, so that the numbers stay true.
  for (const e of [...edits].sort((a, b) => b.first - a.first || b.last - a.last)) {
    const right = Number.isInteger(e.first) && Number.isInteger(e.last) && typeof e.replace === 'string' && e.first >= 1 && e.first <= lines.length + 1 && e.last >= e.first - 1 && e.last < above;
    if (!right) throw new TryFailed(`${path}: wrong or overlapping lines ${e.first} to ${e.last}`);
    above = e.first;
    lines.splice(e.first - 1, e.last - e.first + 1, ...(e.replace === '' ? [] : e.replace.replace(/\n$/, '').split('\n')));
  }
  return lines.join('\n');
}

/** The model sometimes escapes a whole file twice: one line that holds the signs `\\n` instead of new lines. */
export const unescaped = (value: string): string => (value.length < 200 || value.trimEnd().includes('\n') || value.split('\\n').length < 4 ? value
  : value.replace(/\\([nrt"'\\])/g, (_, c: string) => ({ n: '\n', r: '\r', t: '\t' })[c] ?? c));

/** The files of an answer. All or nothing: one wrong place refuses the whole answer. */
export function readAnswer(answer: string, work: Work): Files {
  const mine = coderFiles(work.ticket, work.given);
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(answer) as Record<string, unknown>;
  } catch {
    throw new TryFailed('the answer was cut off or is not JSON');
  }
  if (typeof raw !== 'object' || raw === null) throw new TryFailed('the answer holds no files');
  if (typeof raw['cannotDo'] === 'string' && raw['cannotDo'].trim()) throw new CannotDo(raw['cannotDo'].trim());
  const outside = Object.keys(raw).filter((p) => p !== 'cannotDo' && !mine.includes(p));
  if (outside.length) throw new TryFailed(`files outside the issue: ${outside.join(', ')}`);
  return new Map(mine.map((path): [string, string] => {
    const value = typeof raw[path] === 'string' ? unescaped(raw[path]) : raw[path];
    if (Array.isArray(value) && value.length) return [path, applyEdits(path, work.last?.files.get(path) ?? work.files.get(path) ?? '', value as Edit[])];
    if (typeof value !== 'string' || !value.trim()) throw new TryFailed(`no content for ${path}`);
    return [path, value.endsWith('\n') ? value : `${value}\n`];
  }));
}

export interface Tried extends Usage { files?: Files; failed?: string; cannotDo?: string }

/** One try of level 1. `tries` counts the failed ones: a first answer, a repair of it, and a fresh start with the stronger model. */
export async function code(work: Work, tries: number, net: Net): Promise<Tried> {
  const fresh = tries >= 2 ? { ...work, last: undefined } : work;
  const run = (model: string) => ask(question(fresh, model), net);
  const reply = await (tries >= 2
    // Its free limit is 20 requests a day. The first model with a fresh start is better than waiting for tomorrow.
    ? run(MODELS.stronger).catch((e: unknown) => { if (e instanceof QuotaError) return run(MODELS.first); throw e; })
    : run(MODELS.first));
  const used = { requests: reply.requests, tokens: reply.tokens };
  try {
    return { ...used, files: readAnswer(reply.text, fresh) };
  } catch (e) {
    if (e instanceof CannotDo) return { ...used, cannotDo: e.message };
    if (e instanceof TryFailed) return { ...used, failed: e.message };
    throw e;
  }
}
