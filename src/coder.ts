import { readFileSync } from 'node:fs';
import { ask, ModelError, type Net, type Question, type Usage } from './model.js';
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

const prompt = () => readFileSync(new URL('../../prompts/code.md', import.meta.url), 'utf8');

/** Built only from the ticket's own sections and the product's files. Comments and reports never get here (S-COD-002-4). */
export function question(work: Work, model: string): Question {
  const mine = coderFiles(work.ticket, work.given);
  const shown = new Map([...work.files, ...(work.last?.files ?? [])]);
  const others = [...work.ticket.change, ...work.ticket.create].filter((f) => !mine.includes(f));
  const files = [...mine, ...[...shown.keys()].filter((p) => !mine.includes(p))].flatMap((p) => (shown.has(p) ? [show(p, shown.get(p)!, mine)] : []));
  const again = work.last ? `\n\n# What to correct\nThe files above hold your last try. It failed these tests:\n\n${work.last.failed}\nCorrect it.` : '';
  return {
    model, thinking: 'low',
    input: [
      prompt().trim(), work.context.trim(), `# Issue\n\n${renderTicket(work.ticket).trim()}`,
      `# Files\nYou write: ${mine.join(', ')}.${others.length ? ` Already written by the architect, not by you: ${others.join(', ')}.` : ''}\n\n${files.join('\n')}`,
    ].join('\n\n') + again,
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

const MARK = /^@@@ (.+?)(?: (\d+)-(\d+))?\s*$/;
/** Models like to put a file between two lines of three backticks. */
const unfenced = (lines: string[]) => {
  const at = lines.findIndex((l) => l.trim());
  const end = lines.findLastIndex((l) => l.trim());
  return at >= 0 && end > at && /^```[\w-]*$/.test(lines[at]!) && lines[end]!.trim() === '```' ? lines.slice(at + 1, end) : lines;
};

/**
 * The files of an answer. It is plain text with a line `@@@ <path>` before each file and `@@@ end` at the end: inside JSON a
 * small model loses its way in the escaped quotes of the code (second trial, 27 Dec 2026). All or nothing: one wrong place
 * refuses the whole answer.
 */
export function readAnswer(answer: string, work: Work): Files {
  const mine = coderFiles(work.ticket, work.given);
  const parts: { name: string; first?: number; last?: number; lines: string[] }[] = [];
  for (const line of answer.replace(/\r\n/g, '\n').split('\n')) {
    const m = MARK.exec(line);
    if (m) parts.push({ name: m[1]!, ...(m[2] ? { first: Number(m[2]), last: Number(m[3]) } : {}), lines: [] });
    else parts.at(-1)?.lines.push(line);
  }
  const no = parts.find((p) => p.name === 'cannotDo')?.lines.join('\n').trim();
  if (no) throw new CannotDo(no);
  if (parts.at(-1)?.name !== 'end') throw new TryFailed('the answer was cut off: it does not end with the line "@@@ end"');
  const found = parts.filter((p) => p.name !== 'end' && p.name !== 'cannotDo');
  const outside = [...new Set(found.map((p) => p.name).filter((n) => !mine.includes(n)))];
  if (outside.length) throw new TryFailed(`files outside the issue: ${outside.join(', ')}`);
  return new Map(mine.map((path): [string, string] => {
    const own = found.filter((p) => p.name === path);
    const before = work.last?.files.get(path) ?? work.files.get(path) ?? '';
    const edits = own.filter((p) => p.first !== undefined);
    if (edits.length && edits.length === own.length) return [path, applyEdits(path, before, edits.map((p) => ({ first: p.first!, last: p.last!, replace: unfenced(p.lines).join('\n') })))];
    const text = unfenced(own[0]?.lines ?? []).join('\n').trimEnd();
    if (own.length !== 1 || !text.trim()) throw new TryFailed(own.length > 1 ? `${path} is answered more than once` : `no content for ${path}`);
    return [path, `${text}\n`];
  }));
}

export interface Tried extends Usage { files?: Files; failed?: string; cannotDo?: string }

/** One try of level 1. `tries` counts the failed ones: a first answer, a repair of it, and a fresh start with the stronger model. */
export async function code(work: Work, tries: number, net: Net): Promise<Tried> {
  const fresh = tries >= 2 ? { ...work, last: undefined } : work;
  const run = (model: string) => ask(question(fresh, model), net);
  const reply = await (tries >= 2
    // Its free limit is 20 requests a day, and at busy hours it does not answer in time. The first model with a fresh start is better than waiting for tomorrow.
    ? run(MODELS.stronger).catch((e: unknown) => { if (e instanceof ModelError) return run(MODELS.first); throw e; })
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
