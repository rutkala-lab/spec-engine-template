import { readFileSync } from 'node:fs';
import { ask, type Net, type Usage } from './model.js';
import type { Counters, State } from './state.js';
import { readTicket, type Ticket } from './ticket/format.js';
import { MODELS } from './coder.js';

export const REWORKS = 2;

/** What a rework may never touch. An issue whose fixed parts cannot be read is not for a rework. */
const fixed = (t: Ticket) => ({ goal: t.goal, requirements: t.requirements, scenarios: t.scenarios, 'issues it waits for': t.blockedBy, 'issues it goes live with': t.landsWith ?? [] });

/** The fixed parts that differ. Empty means that only form and names changed. */
export function changedParts(before: string, after: string): string[] {
  const a = fixed(readTicket(before).ticket);
  const b = fixed(readTicket(after).ticket);
  return (Object.keys(a) as (keyof typeof a)[]).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

export interface Rework extends Usage { body?: string; refused?: string }

export async function rework(body: string, faults: string[], names: string[], net: Net): Promise<Rework> {
  const prompt = readFileSync(new URL('../../prompts/rework.md', import.meta.url), 'utf8').trim();
  const reply = await ask({
    model: MODELS.first,
    input: `${prompt}\n\n# Faults\n${faults.map((f) => `- ${f}`).join('\n')}\n\n# Names\n${names.map((n) => `- ${n}`).join('\n')}\n\n# Issue\n${body}`,
    schema: { type: 'object', properties: { issue: { type: 'string' } }, required: ['issue'] },
  }, net);
  const used = { requests: reply.requests, tokens: reply.tokens };
  let next = '';
  try {
    next = String((JSON.parse(reply.text) as { issue?: unknown }).issue ?? '');
  } catch {
    return { ...used, refused: 'the answer was cut off or is not JSON' };
  }
  const changed = changedParts(body, next);
  if (changed.length) return { ...used, refused: `it changed: ${changed.join(', ')}` };
  // Marks such as the number of the backlog ticket stay with the issue.
  const mark = /^<!--.*?-->\n?/.exec(body)?.[0] ?? '';
  return { ...used, body: next.startsWith(mark) ? next : mark + next };
}

/** After a failed review: another rework, or the architect. A refused rework is counted like any other. */
export function afterFailedReview(c: Counters): State {
  return c.reworks < REWORKS ? 'working' : 'for-architect';
}
