import { readFileSync } from 'node:fs';
import { ask, ModelError, QuotaError, type Net, type Question, type Usage, type Reply } from './model.js';
import { isProof } from './review/proof.js';
import { renderTicket, type Ticket } from './ticket/format.js';

/** Level 1 of the coder (design L-8 and L-20): one request, whole files back. It runs nothing. */
export const MODELS = { first: 'gemini-3.5-flash-lite', second: 'gemini-3.1-flash-lite' };

/** Above this a file comes back as edits; a long document is shown in part. */
const LONG = 8000;

/** About 100,000 tokens. Above that the paid model costs several times as much. */
const LARGEST = 300_000;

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
  /** the first lines of the lists that the issue or its checks name */
  lists?: string[];
  /** what the issue names and its coder's files use, as heads or whole (src/neighbours.ts) */
  around?: string[];
  /** what the helpers of its checks stand in for (src/neighbours.ts) */
  helpers?: string[];
  /** functions that may hardly grow any more (tools/limits.py) */
  full?: string[];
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
  if (mine.includes(path)) return `--- ${path}\n${text}`;
  // What a tool writes is read by a program only; its first lines show how it is built.
  if (/(^|\/)package-lock\.json$/.test(path)) return `--- ${path} (its first lines of ${lines.length})\n${lines.slice(0, 60).join('\n')}`;
  const kept = long && path.endsWith('.md') ? excerpt(lines, mine) : lines;
  return `--- ${path}\n${kept.flatMap((l, i) => (l !== undefined ? [l] : kept[i - 1] !== undefined ? ['[lines left out]'] : [])).join('\n')}`;
}

const prompt = () => readFileSync(new URL('../../prompts/code.md', import.meta.url), 'utf8');

/** A divided issue shares its notes with the other parts, and a small model wrote them all at once (round 2, 28 Dec 2026). */
function onlyThis(ticket: Ticket): string[] {
  const part = /\bThis is part (\d+) of (\d+)\b/.exec(ticket.goal);
  return part ? [`# Only this part\nThis issue is part ${part[1]} of ${part[2]}. The notes at the top of the check and the agreed names describe all parts together. Write only what the cases in the body of the check reach. A function, branch or message that no case reaches belongs to another part: leave it out, even when the notes describe it. Too much code is refused.`] : [];
}

/** Built only from the ticket's own sections and the product's files. Comments and reports never get here (S-COD-002-4). */
export function question(work: Work, model: string, thinking: Question['thinking'] = 'low'): Question {
  const mine = coderFiles(work.ticket, work.given);
  const shown = new Map([...work.files, ...(work.last?.files ?? [])]);
  const others = [...work.ticket.change, ...work.ticket.create].filter((f) => !mine.includes(f));
  const files = [...mine, ...[...shown.keys()].filter((p) => !mine.includes(p))].flatMap((p) => (shown.has(p) ? [show(p, shown.get(p)!, mine)] : []));
  const long = mine.filter((p) => (shown.get(p)?.length ?? 0) > LONG);
  const again = work.last && !work.last.files.size ? `\n\n# What to correct\nYour last answer could not be used: ${work.last.failed}` : work.last ? `\n\n# What to correct\nThe files above hold your last try. It failed these tests:\n\n${work.last.failed}\nCorrect it.` : '';
  return {
    model, thinking,
    input: [
      prompt().trim(), work.context.trim(), `# Issue\n\n${renderTicket(work.ticket).trim()}`,
      `# Files\nYou write: ${mine.join(', ')}.${others.length ? ` Already written by the architect: ${others.join(', ')}. A script puts them in place. You do not write them and need not see their text, so they are never a reason for "cannotDo".` : ''}${work.ticket.remove.length ? ` Removed by a script after your answer, so say nothing about it: ${work.ticket.remove.join(', ')}. What other files still need from there belongs into the files you write.` : ''}${long.length ? ` Long, so change it with find and replace: ${long.join(', ')}.` : ''}\n\n${files.join('\n')}`,
      ...(work.lists?.length ? [`# Lists of the product\nThe columns and the first row of the lists that the issue and its checks name. The checks use the same columns.\n\n${work.lists.join('\n')}`] : []),
      ...(work.around?.length ? [`# Around your files\nOther files of the product that the issue, its checks or your files name. You do not change them. Call their functions as their heads say, and make up no other names.\n\n${work.around.join('\n')}`] : []),
      ...(work.helpers?.length ? [`# Helpers of the check\nThey stand in for the outside while the check runs, and know only what they say here. You do not change or import them.\n\n${work.helpers.join('\n')}`] : []),
      ...(work.full?.length ? [`# Functions that are full\nA function may not grow past the limit. Put new steps into new functions, and add to these at most one line that calls them.\n${work.full.map((l) => `- ${l}`).join('\n')}`] : []),
      ...onlyThis(work.ticket),
    ].join('\n\n') + again,
  };
}

interface Edit { find: string[]; replace: string[] }

const depth = (line: string) => line.length - line.trimStart().length;
/** How much deeper the lines stand in the file than in the edit, or undefined when these are not the same lines. */
function deeper(there: string[], find: string[]): number | undefined {
  if (there.length !== find.length || !find.every((l, k) => l.trim() === there[k]!.trim())) return undefined;
  const steps = new Set(find.flatMap((l, k) => (l.trim() ? [depth(there[k]!) - depth(l)] : [])));
  return steps.size === 1 ? [...steps][0] : undefined;
}

/** The places where these lines stand in the file: exactly, or else all of them equally deeper or less deep. */
function placesOf(lines: string[], find: string[]): { at: number; by: number }[] {
  const all = lines.flatMap((_, at) => { const by = deeper(lines.slice(at, at + find.length), find); return by === undefined ? [] : [{ at, by }]; });
  const exact = all.filter((p) => !p.by);
  return exact.length ? exact : all;
}
/** The one place that differs from a part "find" in few lines only: a small model changes a word while it copies. The tests decide. */
function nearly(lines: string[], find: string[]): { at: number; by: number }[] {
  const real = find.filter((l) => l.trim()).length;
  if (real < 3) return [];
  const same = lines.slice(0, Math.max(0, lines.length - find.length + 1)).map((_, at) => find.filter((l, k) => l.trim() && l.trim() === lines[at + k]!.trim()).length);
  const most = Math.max(0, ...same);
  const at = same.indexOf(most);
  if (most < real * 0.6 || same.lastIndexOf(most) !== at) return [];
  const k = find.findIndex((l, i) => l.trim() && l.trim() === lines[at + i]!.trim());
  return [{ at, by: depth(lines[at + k]!) - depth(find[k]!) }];
}
const shift = (line: string, by: number) => (!line.trim() ? line : by > 0 ? ' '.repeat(by) + line : line.slice(Math.min(-by, depth(line))));

/** A long stretch goes by its ends: the lines between them stand as `[...]` in the part "find". Each end is at one place, the second one the first after it. */
const GAP = '[...]';
function stretch(path: string, lines: string[], find: string[]): string[] {
  const at = find.findIndex((l) => l.trim() === GAP);
  const [head, tail] = [inner(find.slice(0, at)), inner(find.slice(at + 1))];
  if (at < 0 || lines.some((l) => l.trim() === GAP)) return find;
  if (!head.length || !tail.length || tail.some((l) => l.trim() === GAP)) throw new TryFailed(`${path}: a part "find" with ${GAP} needs lines before and after it, and ${GAP} once`);
  const from = placesOf(lines, head);
  const to = from.length === 1 ? placesOf(lines, tail).find((p) => p.at >= from[0]!.at + head.length) : undefined;
  if (!to) {
    const [what, quoted] = from.length === 1 ? ['after', tail] : ['before', head];
    throw new TryFailed(`${path}: the lines ${what} ${GAP} of a part "find" stand ${from.length > 1 ? `${from.length} times in the file; add lines until the place is the only one` : 'nowhere in the file; copy them exactly as they are, with their spaces'}:\n${quoted.slice(0, 6).map((l) => `    ${l}`).join('\n')}`);
  }
  return lines.slice(from[0]!.at, to.at + tail.length);
}

/** An edit names its place by the lines themselves: a small model miscounts line numbers (third trial, 27 Dec 2026). */
function applyEdits(path: string, before: string, edits: Edit[]): string {
  let lines = before.split('\n');
  for (const { find, replace } of edits) {
    const e = { find: stretch(path, lines, find), replace };
    const there = placesOf(lines, e.find);
    const at = there.length ? there : nearly(lines, e.find);
    if (!e.find.some((l) => l.trim())) throw new TryFailed(`${path}: a part "find" is empty`);
    if (!at.length) {
      // The end of a line, or a piece of it, copied exactly and standing at one place only, is a clear place too.
      const [text, find] = [lines.join('\n'), e.find.join('\n').trim()];
      const from = text.indexOf(find);
      if (find.length >= 12 && from >= 0 && text.indexOf(find, from + 1) < 0) {
        lines = (text.slice(0, from) + e.replace.join('\n').trim() + text.slice(from + find.length)).split('\n');
        continue;
      }
    }
    if (at.length !== 1) {
      const quoted = e.find.slice(0, 6).map((l) => `    ${l}`).join('\n');
      throw new TryFailed(`${path}: these lines of a part "find" stand ${at.length ? `${at.length} times in the file; add lines before or after them until the place is the only one` : 'nowhere in the file; copy them exactly as they are, with their spaces'}:\n${quoted}`);
    }
    const [{ at: first, by }] = at as [{ at: number; by: number }];
    lines = [...lines.slice(0, first), ...e.replace.map((l) => shift(l, by)), ...lines.slice(first + e.find.length)];
  }
  return lines.join('\n');
}

const MARK = /^@@@ (?:\S+ (?=replace\s*$))?(.+?)(?: \(long\b[^)]*\))?( find)?\s*$/;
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
  // Small models close every file with "@@@ end", leave the path out where it is the same, or the word "find".
  for (let i = parts.length - 2; i >= 0; i--) if (parts[i]!.name === 'end') parts.splice(i, 1);
  for (const [i, p] of parts.entries()) {
    if (p.name === 'find') Object.assign(p, { find: true, name: parts.slice(0, i).findLast((q) => !['find', 'replace'].includes(q.name))?.name ?? 'find' });
    if (p.name !== 'replace' && parts[i + 1]?.name === 'replace') p.find = true;
  }
  // A coder that corrects itself writes "replace" twice after one "find" (29 Dec 2026, two issues): the last text that is not empty counts.
  for (let i = parts.length - 1; i > 1; i--) {
    if (parts[i]!.name !== 'replace' || parts[i - 1]!.name !== 'replace') continue;
    parts.splice(parts[i]!.lines.some((l) => l.trim()) ? i - 1 : i, 1);
  }
  // The name of a file without its folder is clear when only one file of the issue has it.
  for (const p of parts) {
    const same = mine.filter((f) => f.endsWith(`/${p.name}`));
    if (!mine.includes(p.name) && same.length === 1) p.name = same[0]!;
  }
  const no = parts.find((p) => p.name === 'cannotDo')?.lines.join('\n').trim();
  if (no) throw new CannotDo(no);
  if (parts.at(-1)?.name !== 'end') throw new TryFailed('the answer was cut off: it does not end with the line "@@@ end"');
  const lone = parts.find((p, i) => (p.find ? parts[i + 1]?.name !== 'replace' : p.name === 'replace' && !parts[i - 1]?.find));
  if (lone) {
    const marks = parts.map((p) => `@@@ ${p.name}${p.find ? ' find' : ''}`);
    throw new TryFailed(`a part "find" and a part "replace" always stand together, in this order; the lines of the answer with "@@@" were:\n${marks.join('\n')}`);
  }
  const found = parts.filter((p) => !['end', 'cannotDo', 'replace'].includes(p.name));
  const outside = [...new Set(found.map((p) => p.name).filter((n) => !mine.includes(n)))];
  // "Nothing to change": an earlier part of a divided issue may have written it already. The tests decide, not the coder.
  const stands = (f: string) => work.last?.files.get(f) ?? work.files.get(f) ?? '';
  if (parts.length === 1 && parts[0]!.name === 'end' && mine.length && mine.every((f) => stands(f).trim())) return new Map(mine.map((f) => [f, stands(f)]));
  // A list or a check that the architect has written already is left as it is. Any other file is a misunderstanding.
  if (!found.length) throw new TryFailed('the answer holds no file: every file you change stands after a line "@@@ <path>"');
  if (outside.some((f) => ![...work.ticket.change, ...work.ticket.create].includes(f)) || !found.some((p) => mine.includes(p.name))) throw new TryFailed(`files outside the issue: ${outside.join(', ')}`);
  return new Map(mine.map((path): [string, string] => {
    const own = found.filter((p) => p.name === path);
    const before = work.last?.files.get(path) ?? work.files.get(path) ?? '';
    if (own.length && own.every((p) => p.find)) return [path, applyEdits(path, before, own.map((p) => ({ find: inner(unfenced(p.lines)), replace: inner(unfenced(parts[parts.indexOf(p) + 1]!.lines)) })))];
    // A file that needs no change, or whose last try was right, need not be written again. The tests decide.
    if (!own.length && before.trim() && found.length) return [path, before];
    const text = unfenced(own[0]?.lines ?? []).join('\n').trimEnd();
    if (own.length !== 1 || !text.trim()) throw new TryFailed(own.length > 1 ? `${path} is answered more than once` : `no content for ${path}`);
    return [path, `${text}\n`];
  }));
}

export interface Tried extends Usage { files?: Files; failed?: string; cannotDo?: string; /** it once only thought */ long?: true }

const EMPTY = 'it used its whole answer for thinking, twice, and wrote nothing. Something in the issue stays open for it. Its thoughts ended with';

/**
 * On a hard issue the coder can use its whole answer for thinking and write nothing, and it does so again at every try
 * (29 of 112 failed tries in round 1 of 28 Dec 2026), or think so long that the answer is cut off in the middle (OPER-009,
 * five times). It is asked once more at once, to think little and write. When that is empty too, the issue goes to the
 * architect with what the coder could not settle.
 */
async function askPaid(paid: NonNullable<Net['claude']>, input: string, effort: 'low' | 'medium' | 'high', issue: number): Promise<Reply & { long?: true }> {
  const ask = async (how: 'low' | 'medium' | 'high') => {
    const r = await paid.ask(input, how);
    console.log(`#${issue}: ${r.tokens} tokens, ${how} effort${!r.text.trim() ? ', and it only thought' : r.cut ? ', and the answer was cut off' : ''}`);
    return r;
  };
  const first = await ask(effort);
  if (first.text.trim() && !first.cut) return first;
  const next = await ask('low');
  return { ...next, requests: first.requests + next.requests, tokens: first.tokens + next.tokens, long: true };
}

/**
 * One try of level 1. The two models take turns and repair the best try so far: what one does not see, the other often does.
 * (In the first round of the first full run a new start after three tries lost work with a single fault left.) `issue`
 * decides who begins, so that both free limits are used evenly. Whoever has no limit left or gives no answer is replaced
 * by the other. A paid coder in the settings makes every try, and no free model is asked.
 */
export async function code(work: Work, tries: number, net: Net, issue = 0, thinksLong = false): Promise<Tried> {
  const both = (issue + tries) % 2 ? [MODELS.second, MODELS.first] : [MODELS.first, MODELS.second];
  // The first answer is quick. With a fault to repair a small model repeats itself unless it thinks longer.
  const run = async (model: string) => {
    if (net.spent?.has(model)) throw new QuotaError(`the free limit of ${model} is used up`);
    return ask(question(work, model, tries ? 'high' : 'low'), net).catch((e: unknown) => {
      if (e instanceof QuotaError) (net.spent ??= new Set()).add(model);
      throw e;
    });
  };
  const paid = net.claude;
  const q = question(work, paid?.model ?? '');
  if (paid && q.input.length > LARGEST) return { requests: 0, tokens: 0, failed: `the question is too long for this model: ${q.input.length} characters of at most ${LARGEST}. The architect divides the issue` };
  // Asked to think more after a fault, it used up its answer in 26 of 44 repeats, at the first answer in 5 of 37.
  const reply: Reply & { long?: true } = await (paid ? askPaid(paid, q.input, thinksLong ? 'low' : 'medium', issue) : run(both[0]!).catch((e: unknown) => {
    if (!(e instanceof ModelError)) throw e;
    console.log(`${both[0]}: ${e.message.replace(/\s+/g, ' ').slice(0, 300)}`);
    return run(both[1]!);
  }));
  const used = { requests: reply.requests, tokens: reply.tokens, ...(reply.long ? { long: true as const } : {}) };
  if (paid && !reply.text.trim()) return { ...used, cannotDo: `${EMPTY}: ${(reply.thoughts ?? '').trim().slice(-1200) || 'nothing it told'}` };
  try {
    return { ...used, files: readAnswer(reply.text, work) };
  } catch (e) {
    if (e instanceof CannotDo) return { ...used, cannotDo: e.message };
    if (e instanceof TryFailed) {
      console.log(`#${issue}: not usable (${e.message.split('\n')[0]!.slice(0, 120)}). The answer began and ended:\n${reply.text.slice(0, 500)}\n[...]\n${reply.text.slice(-300)}${reply.thoughts ? `\nIts thoughts ended with:\n${reply.thoughts.slice(-1500)}` : ''}`);
      return { ...used, failed: e.message };
    }
    throw e;
  }
}
