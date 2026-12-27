import { readFileSync } from 'node:fs';
import type { App } from './app.js';
import { MODELS } from './coder.js';
import { ask, type Net } from './model.js';
import { stateOf } from './state.js';

export const READ_FIRST = 20;
const MARK = '<!-- assembly-line:reading -->';

interface Note { quote: string; note: string }

/**
 * Reads one pull request of the first twenty tickets and writes one comment on it. Nothing else of the line reads that
 * comment: the gate looks only at tests, and a coder gets only the issue and the last failure.
 */
export async function reading(a: App, pull: number, net: Net): Promise<'read' | 'not needed'> {
  const finished = (await a.gh.listTickets()).filter((i) => ['merged', 'live'].includes(stateOf(i.labels) ?? '')).length;
  if (finished >= READ_FIRST || (await a.gh.listComments(pull)).some((c) => c.author === a.login && c.body.startsWith(MARK))) return 'not needed';
  const { head } = await a.call<{ head: { ref: string } }>('GET', `/pulls/${pull}`);
  const number = /^line\/(\d+)$/.exec(head.ref)?.[1];
  if (!number) return 'not needed';
  const files = await a.call<{ filename: string; patch?: string }[]>('GET', `/pulls/${pull}/files?per_page=100`);
  const change = files.map((f) => `## ${f.filename}\n${f.patch ?? '(not shown)'}`).join('\n\n').slice(0, 200_000);
  const reply = await ask({
    model: MODELS.first,
    thinking: 'medium',
    input: `${readFileSync(new URL('../../prompts/reading.md', import.meta.url), 'utf8').trim()}\n\n# Issue\n${(await a.gh.getIssue(Number(number))).body}\n\n# Change\n${change}`,
    schema: { type: 'object', properties: { notes: { type: 'array', items: { type: 'object', properties: { quote: { type: 'string' }, note: { type: 'string' } }, required: ['quote', 'note'] } } }, required: ['notes'] },
  }, net);
  const all = (JSON.parse(reply.text) as { notes: Note[] }).notes;
  // A note about a line that is not there is made up.
  const notes = all.filter((n) => n.quote.trim() && change.includes(n.quote.trim()));
  const text = notes.map((n) => `- \`${n.quote.trim().replace(/`/g, "'").split('\n')[0]}\`\n  ${n.note.replace(/\s+/g, ' ')}`).join('\n');
  await a.gh.addComment(pull, `${MARK}\n**Notes of an AI reading.** They decide nothing.\n\n${text || 'Nothing found.'}${notes.length < all.length ? `\n\n${all.length - notes.length} left out: their quote is not in the change.` : ''}`);
  return 'read';
}
