import { ModelError, QuotaError, type Reply } from './model.js';

/** Claude as the coder, paid by the request, in place of every free model. No key is stored: every job proves to Anthropic that it is this run. */

const API = process.env['ANTHROPIC_BASE'] ?? 'https://api.anthropic.com';
const SIGNED_IN = 'oauth-2025-04-20';
const TIMES_BUSY = 5;
/** Dollars for a million tokens, in and out. A model without a price is refused, so that the limit below always holds. */
const PRICES: Record<string, [number, number]> = { 'claude-haiku-5-5': [0.1, 0.5] };

export interface Sign { rule: string; organization: string; account: string; workspace: string }
export interface Claude {
  model: string;
  /** signs in; what is wrong with the sign-in stops the job before any issue is touched */
  ready(): Promise<void>;
  ask(input: string, effort: 'medium' | 'high'): Promise<Reply>;
  /** what this job used so far */
  used: { requests: number; input: number; output: number; dollars: number };
}

/** The four names the owner's settings hold, with a space between them. Undefined when one is missing. */
export function signOf(text = ''): Sign | undefined {
  const [rule, organization, account, workspace, more] = text.trim().split(/\s+/);
  return rule && organization && account && workspace && !more ? { rule, organization, account, workspace } : undefined;
}

export function claude(model: string, sign: Sign, github: { url: string; token: string }, limit: number, fetchFn: typeof fetch = fetch, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), now: () => number = Date.now): Claude {
  const price = PRICES[model];
  if (!price) throw new ModelError(`no price is known for ${model}`);
  const used = { requests: 0, input: 0, output: 0, dollars: 0 };
  let current: Promise<{ token: string; until: number }> | undefined;

  /** GitHub's word for this run is good for one use, so every new access asks for a new one. */
  const signIn = async () => {
    const proof = await fetchFn(`${github.url}&audience=${encodeURIComponent('https://api.anthropic.com')}`, { headers: { authorization: `Bearer ${github.token}` }, signal: AbortSignal.timeout(30_000) });
    if (!proof.ok) throw new ModelError(`GitHub gave no proof of this run: HTTP ${proof.status}`);
    const res = await fetchFn(`${API}/v1/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'anthropic-beta': `${SIGNED_IN},oidc-federation-2026-04-01` },
      body: JSON.stringify({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: ((await proof.json()) as { value: string }).value,
        federation_rule_id: sign.rule, organization_id: sign.organization, service_account_id: sign.account, workspace_id: sign.workspace,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    // The answer to a refused sign-in may repeat the proof, so only its number is shown.
    if (!res.ok) throw new ModelError(`Claude refused the sign-in of this run: HTTP ${res.status}. The Console shows why, under Workload identity federation, Authentication events.`);
    const got = (await res.json()) as { access_token: string; expires_in: number };
    return { token: got.access_token, until: now() + (got.expires_in - 120) * 1000 };
  };
  const token = async () => {
    const was = current;
    const have = await was?.catch(() => undefined);
    // Several questions are asked side by side: only the first of them signs in.
    if (current === was && (!have || have.until <= now())) current = signIn();
    return (await current!).token;
  };

  return {
    model, used,
    ready: async () => void (await token()),
    async ask(input, effort) {
      for (let busy = 0, again = false; ;) {
        if (used.dollars >= limit) throw new QuotaError('the money for the coder is used up');
        const res = await fetchFn(`${API}/v1/messages`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'anthropic-beta': SIGNED_IN, authorization: `Bearer ${await token()}` },
          body: JSON.stringify({ model, max_tokens: 32_000, output_config: { effort }, messages: [{ role: 'user', content: input }] }),
          signal: AbortSignal.timeout(600_000),
        }).catch((e: unknown) => {
          if (e instanceof ModelError) throw e;
          throw new ModelError(`no answer: ${(e as Error).message}`);
        });
        if (res.ok) {
          const raw = (await res.json()) as { stop_reason?: string; content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
          const [i, o] = [raw.usage?.input_tokens ?? 0, raw.usage?.output_tokens ?? 0];
          used.requests++;
          used.input += i;
          used.output += o;
          used.dollars += (i * price[0] + o * price[1]) / 1e6;
          if (raw.stop_reason === 'refusal') throw new ModelError('Claude gave no answer to this issue');
          return { text: (raw.content ?? []).flatMap((c) => (c.type === 'text' ? [c.text ?? ''] : [])).join(''), requests: 1, tokens: i + o };
        }
        const why = `HTTP ${res.status}: ${(await res.text()).slice(0, 600)}`;
        if (res.status === 401 && !again) {
          again = true;
          current = undefined;
        } else if ([429, 500, 503, 529].includes(res.status)) {
          if (++busy > TIMES_BUSY) throw new QuotaError(why);
          await wait(Math.min(120, Number(res.headers.get('retry-after')) || 10 * busy) * 1000);
        } else if ([401, 402, 403].includes(res.status) || /credit balance|usage limit/i.test(why)) throw new QuotaError(why);
        else throw new ModelError(why);
      }
    },
  };
}
