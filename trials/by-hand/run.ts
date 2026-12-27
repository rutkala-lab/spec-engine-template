/** TRY-003: asks a model to code one real issue, n times, and prints every answer. It never runs the code it receives. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface Case { name: string; model: string; thinking: string; way: 'whole' | 'edits'; times: number; repair?: string }
interface Plan { repository: string; commit: string; issue: string; change: string[]; create: string[]; read: string[]; cases: Case[] }
interface Raw { usage?: Record<string, number>; steps?: { type?: string; content?: { text?: string }[] }[] }

const HERE = import.meta.dirname;
const BASE = process.env['GEMINI_BASE'] ?? 'https://generativelanguage.googleapis.com/v1beta';
const RAW = process.env['RAW_BASE'] ?? 'https://raw.githubusercontent.com';
const GAP = Number(process.env['GAP_MS'] ?? 6000);
const plan = JSON.parse(readFileSync(join(HERE, 'plan.json'), 'utf8')) as Plan;
const here = (path: string) => readFileSync(join(HERE, path), 'utf8');

async function source(path: string): Promise<string> {
  const res = await fetch(`${RAW}/${plan.repository}/${plan.commit}/${path}`);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return `--- ${path}\n${await res.text()}`;
}

const text = { type: 'string' };
const list = (names: string[]) => ({ type: 'array', items: { type: 'object', properties: Object.fromEntries(names.map((n) => [n, text])), required: names } });
const schemas = {
  whole: { type: 'object', properties: { files: list(['path', 'content']), cannotDo: text }, required: ['files', 'cannotDo'] },
  edits: { type: 'object', properties: { edits: list(['path', 'find', 'replace']), files: list(['path', 'content']), cannotDo: text }, required: ['edits', 'files', 'cannotDo'] },
};
const ways = {
  whole: `Return the whole content of every file you change or create in \`files\`. Allowed paths: ${[...plan.change, ...plan.create].join(', ')}.`,
  edits: `Return new files whole in \`files\`; allowed paths: ${plan.create.join(', ')}. Change an existing file only by \`edits\`; allowed paths: ${plan.change.join(', ')}. \`find\` is text copied exactly from the file, long enough to occur there once, and \`replace\` is what stands there afterwards.`,
};

async function attempt(c: Case, input: string, name: string, out: string): Promise<void> {
  const from = Date.now();
  const result: Record<string, unknown> = { name: c.name, way: c.way, busy: 0 };
  try {
    const ask = () => fetch(`${BASE}/interactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env['GEMINI_API_KEY'] ?? '', 'Api-Revision': '2026-05-20' },
      body: JSON.stringify({ model: c.model, input, generation_config: { thinking_level: c.thinking }, response_format: { type: 'text', mime_type: 'application/json', schema: schemas[c.way] } }),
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
    result['answer'] = JSON.parse((raw.steps ?? []).filter((s) => s.type === 'model_output').at(-1)?.content?.map((x) => x.text ?? '').join('') ?? '');
  } catch (e) {
    result['error'] = (e as Error).message;
  }
  result['seconds'] = Math.round((Date.now() - from) / 1000);
  writeFileSync(join(out, `${name}.json`), JSON.stringify(result));
  console.log(JSON.stringify({ ...result, answer: undefined }));
}

const out = process.argv[2] ?? 'result';
mkdirSync(out, { recursive: true });
const files = (await Promise.all([...plan.change, ...plan.read].map(source))).join('\n');
const waiting: Promise<void>[] = [];
let n = 0;
for (const c of plan.cases) {
  const again = c.repair ? `\n\n# Your last answer and the checks it failed\n${here(c.repair)}\nCorrect it.` : '';
  const input = `${here('context.md')}\n\n# Issue\n\n${here(plan.issue)}\n\n# Files\n${files}\n\n${ways[c.way]} If the issue cannot be done, return no files and say why in cannotDo; otherwise cannotDo is empty.${again}`;
  for (let i = 0; i < c.times; i++) {
    waiting.push(attempt(c, input, String(++n).padStart(2, '0'), out));
    await new Promise((r) => setTimeout(r, GAP));
  }
}
await Promise.all(waiting);
