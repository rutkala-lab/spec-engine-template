import type { Claude } from './claude.js';

/** Every request to a free model goes through here: one place for the limits, the waiting and the counting. */
const BASE = process.env['GEMINI_BASE'] ?? 'https://generativelanguage.googleapis.com/v1beta';
const REVISION = '2026-05-20';
const TIMES_BUSY = 4;

export class ModelError extends Error {}
/** The free limit is used up, or the model stays overloaded. The ticket waits as `waiting-quota`, nobody is notified and no try is counted. */
export class QuotaError extends ModelError {}

export interface Usage { requests: number; tokens: number }
export interface Reply extends Usage { text: string; /** a summary of what a paid coder thought */ thoughts?: string; /** the longest answer was reached before it ended */ cut?: true }
export interface Question { model: string; input: string; /** without one the answer is plain text */ schema?: object; thinking?: 'low' | 'medium' | 'high' }

export interface Net { fetch: typeof fetch; wait: (ms: number) => Promise<void>; key: string; /** the paid coder, when the product has one; then no free model is asked */ claude?: Claude; /** models whose limit of the day is used up; they are not asked again by this job */ spent?: Set<string> }
export const net = (key: string): Net => ({ fetch, wait: (ms) => new Promise((r) => setTimeout(r, ms)), key });

export interface Interaction {
  id?: string;
  status?: string;
  environment_id?: string;
  usage?: { total_tokens?: number };
  steps?: { type?: string; content?: { text?: string }[] }[];
}

/** How long a used up limit of the minute lasts, or undefined when it is the limit of the day. */
function restOfMinute(answer: string): number | undefined {
  if (/per ?day|daily/i.test(answer)) return undefined;
  const seconds = Number(/retry in ([\d.]+) ?s|"retryDelay": ?"([\d.]+)s/i.exec(answer)?.slice(1).find(Boolean) ?? 60);
  return seconds <= 300 ? seconds * 1000 + 1000 : undefined;
}

/** One HTTP call. A busy model (503) and a used up limit of the minute (429) are asked again after a wait, at most four times each; then the ticket waits. */
export async function request(n: Net, path: string, body?: unknown): Promise<Response> {
  if (!n.key) throw new ModelError('no key for the model');
  for (let busy = 0, full = 0; ; ) {
    const res = await n.fetch(`${BASE}/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': n.key, 'api-revision': REVISION },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(150_000),
    }).catch((e: unknown) => {
      throw new ModelError(`no answer: ${(e as Error).message}`); // too slow, or the line was cut
    });
    if (res.ok) return res;
    const answer = await res.text();
    const why = `HTTP ${res.status}: ${answer.slice(0, 600)}`;
    if (res.status === 429) {
      const rest = restOfMinute(answer);
      if (rest === undefined || full++ === TIMES_BUSY) throw new QuotaError(why);
      await n.wait(rest);
      continue;
    }
    if (res.status !== 503) throw new ModelError(why);
    if (busy === TIMES_BUSY) throw new QuotaError(why);
    await n.wait(20_000 * ++busy);
  }
}

/** The text of the last answer; the steps before it are the model's thinking. */
export const lastText = (raw: Interaction): string =>
  (raw.steps ?? []).filter((s) => s.type === 'model_output').at(-1)?.content?.map((c) => c.text ?? '').join('') ?? '';

export async function ask(q: Question, n: Net): Promise<Reply> {
  if (!q.model.trim()) throw new ModelError('no model is set');
  const res = await request(n, 'interactions', {
    model: q.model,
    input: q.input,
    generation_config: { thinking_level: q.thinking ?? 'low' },
    ...(q.schema ? { response_format: { type: 'text', mime_type: 'application/json', schema: q.schema } } : {}),
  });
  const raw = (await res.json()) as Interaction;
  return { text: lastText(raw), requests: 1, tokens: raw.usage?.total_tokens ?? 0 };
}

/** Adds what a step used to the ticket's counters. */
export const spend = <C extends Usage>(counters: C, used: Usage): C => ({ ...counters, requests: counters.requests + used.requests, tokens: counters.tokens + used.tokens });
