import { readFileSync } from 'node:fs';
import { ask, ModelError, QuotaError, type Net, type Question, type Usage } from './model.js';
import { isProof } from './review/proof.js';
import { renderTicket, type Ticket } from './ticket/format.js';

/** Level 1 of the coder (design L-8 and L-20): one request, whole files back. It runs nothing. */
export const MODELS = { first: 'gemini-3.5-flash-lite', stronger: 'gemini-3.8-flash' };

/** Above this a file comes back as edits; a long document is shown in part. */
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
  if (mine.includes(path)) return `--- ${path}${long ? ' (long: answer with find and replace)' : ''}\n${text}`;
  const kept = long && path.endsWith('.md') ? excerpt(lines, mine) : lines;
  return `--- ${path}\n${kept.flatMap((l, i) => (l !== undefined ? [l] : kept[i - 1] !== undefined ? ['[lines left out]'] : [])).join('\n')}`;
}

const prompt = () => readFileSync(new URL('../../prompts/code.md', import.meta.url), 'utf8');

/** Built only from the ticket's own sections and the product's files. Comments and reports never get here (S-COD-002-4). */
export function question(work: Work, model: string, thinking: Question['thinking'] = 'low'): Question {
  const mine = coderFiles(work.ticket, work.given);
  const shown = new Map([...work.files, ...(work.last?.files ?? [])]);
  const others = [...work.ticket.change, ...work.ticket.create].filter((f) => !mine.includes(f));
  const files = [...mine, ...[...shown.keys()].filter((p) => !mine.includes(p))].flatMap((p) => (shown.has(p) ? [show(p, shown.get(p)!, mine)] : []));
  const again = work.last ? `\n\n# What to correct\nThe files above hold your last try. It failed these tests:\n\n${work.last.failed}\nCorrect it.` : '';
  return {
    model, thinking,
    input: [
      prompt().trim(), work.context.trim(), `# Issue\n\n${renderTicket(work.ticket).trim()}`,
      `# Files\nYou write: ${mine.join(', ')}.${others.length ? ` Already written by the architect, not by you: ${others.join(', ')}.` : ''}\n\n${files.join('\n')}`,
    ].join('\n\n') + again,
  };
}

interface Edit { find: string[]; replace: string[] }

/** The places where these lines stand in the file. Spaces at the end of a line do not count. */
const placesOf = (lines: string[], find: string[]): number[] =>
  lines.flatMap((_, i) => (i + find.length <= lines.length && find.every((l, k) => lines[i + k]!.trimEnd() === l.trimEnd()) ? [i] : []));

/** An edit names its place by the lines themselves: a small model miscounts line numbers (third trial, 27 Dec 2026). */
function applyEdits(path: string, before: string, edits: Edit[]): string {
  let lines = before.split('\n');
  for (const e of edits) {
    const at = placesOf(lines, e.find);
    if (!e.find.some((l) => l.trim())) throw new TryFailed(`${path}: a part "find" is empty`);
    if (at.length !== 1) {
      const quoted = e.find.slice(0, 6).map((l) => `    ${l}`).join('\n');
      throw new TryFailed(`${path}: these lines of a part "find" stand ${at.length ? `${at.length} times in the file; add lines before or after them until the place is the only one` : 'nowhere in the file; copy them exactly as they are, with their spaces'}:\n${quoted}`);
    }
    lines = [...lines.slice(0, at[0]), ...e.replace, ...lines.slice(at[0]! + e.find.length)];
  }
  return lines.join('\n');
}

const MARK = /^@@@ (.+?)( find)?\s*$/;
/** Empty lines around a part are not meant. */
const inner = (lines: string[]): string[] => {
  const at = lines.findIndex((l) => l.trim());
  return at < 0 ? [] : lines.slice(at, lines.findLastIndex((l) => l.trim()) + 1);
};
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
  const parts: { name: string; find?: boolean; lines: string[] }[] = [];
  for (const line of answer.replace(/\r\n/g, '\n').split('\n')) {
    const m = MARK.exec(line);
    if (m) parts.push({ name: m[1]!, find: !!m[2], lines: [] });
    else parts.at(-1)?.lines.push(line);
  }
  const no = parts.find((p) => p.name === 'cannotDo')?.lines.join('\n').trim();
  if (no) throw new CannotDo(no);
  if (parts.at(-1)?.name !== 'end') throw new TryFailed('the answer was cut off: it does not end with the line "@@@ end"');
  const lone = parts.find((p, i) => (p.find ? parts[i + 1]?.name !== 'replace' : p.name === 'replace' && !parts[i - 1]?.find));
  if (lone) throw new TryFailed('a part "find" and a part "replace" always stand together, in this order');
  const found = parts.filter((p) => !['end', 'cannotDo', 'replace'].includes(p.name));
  const outside = [...new Set(found.map((p) => p.name).filter((n) => !mine.includes(n)))];
  if (outside.length) throw new TryFailed(`files outside the issue: ${outside.join(', ')}`);
  return new Map(mine.map((path): [string, string] => {
    const own = found.filter((p) => p.name === path);
    const before = work.last?.files.get(path) ?? work.files.get(path) ?? '';
    if (own.length && own.every((p) => p.find)) return [path, applyEdits(path, before, own.map((p) => ({ find: inner(unfenced(p.lines)), replace: inner(unfenced(parts[parts.indexOf(p) + 1]!.lines)) })))];
    const text = unfenced(own[0]?.lines ?? []).join('\n').trimEnd();
    if (own.length !== 1 || !text.trim()) throw new TryFailed(own.length > 1 ? `${path} is answered more than once` : `no content for ${path}`);
    return [path, `${text}\n`];
  }));
}

export interface Tried extends Usage { files?: Files; failed?: string; cannotDo?: string }

/** One try of level 1. `tries` counts the failed ones: a first answer, a repair of it, and a fresh start with the stronger model. */
export async function code(work: Work, tries: number, net: Net): Promise<Tried> {
  const fresh = tries >= 2 ? { ...work, last: undefined } : work;
  // The first answer is quick. With a fault to repair a small model repeats itself unless it thinks longer.
  const run = (model: string) => ask(question(fresh, model, tries && model === MODELS.first ? 'high' : 'low'), net);
  const reply = await (tries >= 2
    // Its free limit is 20 requests a day, and at busy hours it does not answer in time. The first model with a fresh start is better than waiting for tomorrow.
    ? (net.spent?.has(MODELS.stronger) ? run(MODELS.first) : run(MODELS.stronger).catch((e: unknown) => {
      if (!(e instanceof ModelError)) throw e;
      if (e instanceof QuotaError) (net.spent ??= new Set()).add(MODELS.stronger);
      return run(MODELS.first);
    }))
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
