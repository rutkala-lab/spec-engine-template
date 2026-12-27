/** Asks the model for the test of every case that has no good one yet. Holds the key and runs nothing it receives. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ask, net } from '../../dist/src/model.js';
import { cases, load, product, save } from './common.mjs';

const model = process.argv[2];
const state = load();
const text = { type: 'string' };
const schema = { type: 'object', properties: { check: text, cannotTest: text }, required: ['check', 'cannotTest'] };
const prompt = readFileSync('prompts/check.md', 'utf8');

function question(c) {
  const folder = product(c);
  const read = (p) => (existsSync(join(folder, p)) ? readFileSync(join(folder, p), 'utf8') : undefined);
  const { ticket } = c;
  const spec = read('.spec-engine/changes/zohelo-data/01_SRS.md').split('\n');
  const needs = ticket.requirements.map((id) => spec.find((l) => l.startsWith(`- ${id} `)) ?? id);
  const files = [...new Set([...ticket.change, ...ticket.read, ...ticket.startedBy])].filter((p) => p !== c.path && read(p) !== undefined);
  const last = state[c.issue];
  return {
    model, thinking: process.argv[3] ?? 'medium', schema,
    input: [
      prompt,
      `# The issue\n${readFileSync(new URL(`issues/${c.issue}.md`, import.meta.url), 'utf8')}`,
      `# The requirements it fulfils\n${needs.join('\n')}`,
      `# The product\n${read('.assembly/context.md') ?? ''}`,
      `# Files of the product as they are today\n${files.map((p) => `--- ${p}\n${read(p).slice(0, 24_000)}`).join('\n')}`,
      `# Your file\n${c.path}`,
      ...(last?.check ? [`# What to correct\nYour last text of the test:\n\n${last.check}\n\nA script refused it on the code of today:\n${last.faults.join('\n')}\n\nWhat it printed:\n${last.log.slice(-4000)}\n\nCorrect it.`] : []),
    ].join('\n\n'),
  };
}

const open = cases.filter((c) => !state[c.issue]?.good && !state[c.issue]?.cannotTest);
const n = net(process.env['GEMINI_API_KEY'] ?? '');
async function one(c) {
  const before = state[c.issue] ?? { rounds: 0, tokens: 0 };
  try {
    const reply = await ask(question(c), n);
    const answer = JSON.parse(reply.text);
    state[c.issue] = { ...before, id: c.ticket.id, rounds: before.rounds + 1, tokens: before.tokens + reply.tokens, check: answer.check, cannotTest: answer.cannotTest, faults: [], log: '', error: undefined };
  } catch (e) {
    state[c.issue] = { ...before, id: c.ticket.id, error: String(e).slice(0, 300) };
  }
}
for (let i = 0; i < open.length; i += 3) await Promise.all(open.slice(i, i + 3).map(one));
save(state);
