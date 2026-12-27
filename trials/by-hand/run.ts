/** TRY-003: asks a model to code one real issue, n times, and prints every answer. It never runs the code it receives. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface Case { name: string; model: string; thinking: string; way: 'whole' | 'edits' | 'lines' | 'slots'; excerpt?: boolean; times: number; start?: string }
interface Plan { repository: string; commit: string; issue: string; change: string[]; create: string[]; read: string[]; cases: Case[] }
interface Raw { usage?: Record<string, number>; steps?: { type?: string; content?: { text?: string }[] }[] }

const HERE = import.meta.dirname;
const BASE = process.env['GEMINI_BASE'] ?? 'https://generativelanguage.googleapis.com/v1beta';
const RAW = process.env['RAW_BASE'] ?? 'https://raw.githubusercontent.com';
const GAP = Number(process.env['GAP_MS'] ?? 6000);
const plan = JSON.parse(readFileSync(join(HERE, 'plan.json'), 'utf8')) as Plan;
const here = (path: string) => readFileSync(join(HERE, path), 'utf8');

async function source(path: string): Promise<[string, string]> {
  const res = await fetch(`${RAW}/${plan.repository}/${plan.commit}/${path}`);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return [path, await res.text()];
}

/** A long document costs most of the tokens. Only its headings and the lines around the names of the issue's files are sent. */
function show([path, body]: [string, string], c: Case): string {
  const lines = body.split('\n');
  const names = [...plan.change, ...plan.create].filter((p) => p !== path);
  const near = lines.map((l) => names.some((n) => l.includes(n)));
  const cut = c.excerpt === true && path.endsWith('.md') && body.length > 8000;
  const kept = lines.map((l, i) => !cut || i < 8 || l.startsWith('#') || near.slice(Math.max(0, i - 2), i + 3).some(Boolean));
  const numbered = (c.way === 'lines' || c.way === 'slots') && (plan.change.includes(path) || (c.start !== undefined && plan.create.includes(path)));
  const out = lines.flatMap((l, i) => (kept[i] ? [numbered ? `${i + 1}| ${l}` : l] : kept[i - 1] ? ['[lines left out]'] : []));
  return `--- ${path}\n${out.join('\n')}`;
}

const text = { type: 'string' };
const list = (names: string[]) => ({ type: 'array', items: { type: 'object', properties: Object.fromEntries(names.map((n) => [n, text])), required: names } });
const schemas = {
  whole: { type: 'object', properties: { files: list(['path', 'content']), cannotDo: text }, required: ['files', 'cannotDo'] },
  lines: { type: 'object', properties: { edits: { type: 'array', items: { type: 'object', properties: { path: text, first: { type: 'integer' }, last: { type: 'integer' }, replace: text }, required: ['path', 'first', 'last', 'replace'] } }, files: list(['path', 'content']), cannotDo: text }, required: ['edits', 'files', 'cannotDo'] },
  edits: { type: 'object', properties: { edits: list(['path', 'find', 'replace']), files: list(['path', 'content']), cannotDo: text }, required: ['edits', 'files', 'cannotDo'] },
};
const piece = { type: 'object', properties: { first: { type: 'integer' }, last: { type: 'integer' }, replace: text }, required: ['first', 'last', 'replace'] };
/** One place in the answer for every file of the issue: none can be forgotten, none can be added. */
const slots = (created: string[], first: boolean) => ({
  type: 'object',
  properties: {
    ...Object.fromEntries([...plan.change, ...created].map((p) => [p, { type: 'array', items: piece, ...(first ? { minItems: 1 } : {}) }])),
    ...Object.fromEntries(plan.create.filter((p) => !created.includes(p)).map((p) => [p, text])),
    cannotDo: text,
  },
  required: [...plan.change, ...plan.create, 'cannotDo'],
});
const ways = {
  whole: `Return the whole content of every file you change or create in \`files\`. Allowed paths: ${[...plan.change, ...plan.create].join(', ')}.`,
  slots: `The answer has one place for every file of the issue, named by its path. Fill every one: a file that does not exist yet as its whole text, a file that exists as a list of edits. The number before \`|\` is the number of the line and is not part of the file. An edit replaces the lines \`first\` to \`last\` by \`replace\`. To insert without replacing, give \`last\` one less than \`first\`; the text then stands before line \`first\`. All numbers are those of the file as shown. Edits of one file may not overlap.`,
  lines: `Return new files whole in \`files\`; allowed paths: ${plan.create.join(', ')}. Change an existing file only by \`edits\`; allowed paths: ${plan.change.join(', ')}, and a new file once it exists. The number before \`|\` is the number of the line and is not part of the file. An edit replaces the lines \`first\` to \`last\` by \`replace\`. To insert without replacing, give \`last\` one less than \`first\`; the text then stands before line \`first\`. All numbers are those of the file as shown.`,
  edits: `Return new files whole in \`files\`; allowed paths: ${plan.create.join(', ')}. Change an existing file only by \`edits\`; allowed paths: ${plan.change.join(', ')}. \`find\` is text copied exactly from the file, long enough to occur there once, and \`replace\` is what stands there afterwards.`,
};

async function attempt(c: Case, input: string, name: string, out: string): Promise<void> {
  const from = Date.now();
  const result: Record<string, unknown> = { name: c.name, way: c.way, start: c.start, busy: 0 };
  try {
    const ask = () => fetch(`${BASE}/interactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env['GEMINI_API_KEY'] ?? '', 'Api-Revision': '2026-05-20' },
      body: JSON.stringify({ model: c.model, input, generation_config: { thinking_level: c.thinking }, response_format: { type: 'text', mime_type: 'application/json', schema: c.way === 'slots' ? slots(plan.create.filter((p) => c.start !== undefined && existsSync(join(HERE, 'tries', c.start, 'files', p))), c.start === undefined) : schemas[c.way] } }),
      signal: AbortSignal.timeout(280_000),
    });
    let res = await ask();
    for (let i = 1; res.status === 503 && i <= 4; i++) {
      result['busy'] = i;
      await new Promise((r) => setTimeout(r, GAP * 3 * i));
      res = await ask();
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const raw = (await res.json()) as Raw;
    result['tokens'] = raw.usage?.['total_tokens'];
    result['input'] = raw.usage?.['total_input_tokens'];
    const answer = JSON.parse((raw.steps ?? []).filter((s) => s.type === 'model_output').at(-1)?.content?.map((x) => x.text ?? '').join('') ?? '') as Record<string, unknown>;
    result['answer'] = c.way !== 'slots' ? answer : {
      cannotDo: answer['cannotDo'],
      edits: Object.entries(answer).flatMap(([path, v]) => (Array.isArray(v) ? v.map((x: object) => ({ path, ...x })) : [])),
      files: Object.entries(answer).flatMap(([path, v]) => (typeof v === 'string' && path !== 'cannotDo' ? [{ path, content: v }] : [])),
    };
  } catch (e) {
    result['error'] = (e as Error).message;
  }
  result['seconds'] = Math.round((Date.now() - from) / 1000);
  writeFileSync(join(out, `${name}.json`), JSON.stringify(result));
  console.log(JSON.stringify(result)); // whole, so that a changed test can be tried again on the same answers
}

const out = process.argv[2] ?? 'result';
mkdirSync(out, { recursive: true });
const files = await Promise.all([...plan.change, ...plan.read].map(source));
const waiting: Promise<void>[] = [];
let n = 0;
for (const c of plan.cases) {
  // A repair starts from the files as the last try left them, not from the state before it.
  const last = (path: string) => join('tries', c.start ?? '', 'files', path);
  const given = files.map(([p, body]): [string, string] => [p, c.start && existsSync(join(HERE, last(p))) ? here(last(p)) : body]);
  if (c.start) given.splice(plan.change.length, 0, ...plan.create.filter((p) => existsSync(join(HERE, last(p)))).map((p): [string, string] => [p, here(last(p))]));
  const again = c.start ? `\n\n# What to correct\nThe files above hold your last try. It failed these tests:\n\n${here(join('tries', c.start, 'failure.txt'))}\nCorrect it. Return only what has to change.` : '';
  const input = `${here('context.md')}\n\n# Issue\n\n${here(plan.issue)}\n\n# Files\n${given.map((f) => show(f, c)).join('\n')}\n\n${ways[c.way]} If the issue cannot be done, return no files and say why in cannotDo; otherwise cannotDo is empty.${again}`;
  for (let i = 0; i < c.times; i++) {
    waiting.push(attempt(c, input, String(++n).padStart(2, '0'), out));
    await new Promise((r) => setTimeout(r, GAP));
  }
}
await Promise.all(waiting);
