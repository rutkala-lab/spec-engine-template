import { createSign } from 'node:crypto';

/**
 * The key of the app lives for one hour, and a round works longer. So a round makes its keys itself, always for this one
 * repository and with these rights only. Git gets the same key through its environment, never through a command line.
 */
const RIGHTS = { contents: 'write', issues: 'write', pull_requests: 'write', actions: 'read', checks: 'read' };
const LIFE = 45 * 60_000;

export interface AppKey { login: string; fetch: typeof fetch }

export async function appKey(clientId: string, privateKey: string, repository: string, fetchFn: typeof fetch = fetch, now = Date.now, env: NodeJS.ProcessEnv = process.env): Promise<AppKey> {
  const api = async (method: string, path: string, body?: unknown) => {
    const part = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const at = Math.floor(now() / 1000);
    const claim = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iat: at - 60, exp: at + 540, iss: clientId })}`;
    const sign = createSign('RSA-SHA256').update(claim).sign(privateKey, 'base64url');
    const res = await fetchFn(`https://api.github.com${path}`, { method, headers: { authorization: `Bearer ${claim}.${sign}`, accept: 'application/vnd.github+json', 'user-agent': 'assembly-line' }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!res.ok) throw new Error(`the app has no key for this repository: ${res.status} on ${path}`);
    return (await res.json()) as Record<string, unknown>;
  };
  const { slug } = await api('GET', '/app');
  const { id } = await api('GET', `/repos/${repository}/installation`);
  let token = '';
  let made = -LIFE;
  const renew = async () => {
    if (token && now() - made < LIFE) return;
    made = now();
    token = String((await api('POST', `/app/installations/${String(id)}/access_tokens`, { repositories: [repository.split('/')[1]], permissions: RIGHTS }))['token']);
    if (env['GITHUB_ACTIONS']) console.log(`::add-mask::${token}`);
    Object.assign(env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader', GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}` });
  };
  await renew();
  return {
    login: `${String(slug)}[bot]`,
    fetch: async (url, init) => {
      await renew();
      return fetchFn(url, { ...init, headers: { ...(init?.headers as Record<string, string>), authorization: `Bearer ${token}` } });
    },
  };
}
