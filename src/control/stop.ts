import { HttpError, restCall, type Call } from '../github.js';

const LINE = '/actions/workflows/line.yml';

interface Run { id: number; path: string; event: string; status: string; conclusion: string | null }
const runs = async (call: Call, query: string) => (await call<{ workflow_runs: Run[] }>('GET', `/actions/runs?per_page=100${query}`)).workflow_runs;

/** GitHub starts nothing of the line while its workflow is switched off. A deploy on its way is held as well. */
async function stop(call: Call): Promise<void> {
  await call('PUT', `${LINE}/disable`);
  // Asked by state, so that an old run behind a hundred newer ones is found too.
  const active = await Promise.all(['in_progress', 'queued', 'pending', 'waiting'].map((state) => runs(call, `&status=${state}`)));
  for (const r of active.flat()) {
    if (!(r.path.startsWith('.github/workflows/line.yml') || r.event === 'push')) continue;
    await call('POST', `/actions/runs/${r.id}/cancel`).catch((e: unknown) => {
      if (!(e instanceof HttpError) || e.status !== 409) throw e; // it ended meanwhile
    });
  }
}

/** The held deploy goes first; then the line goes on where it was. */
async function restart(call: Call): Promise<void> {
  await call('PUT', `${LINE}/enable`);
  const { object } = await call<{ object: { sha: string } }>('GET', '/git/ref/heads/main');
  for (const r of await runs(call, `&event=push&head_sha=${object.sha}`)) if (r.conclusion === 'cancelled') await call('POST', `/actions/runs/${r.id}/rerun`);
  await call('POST', `${LINE}/dispatches`, { ref: 'main', inputs: { ticket: '' } });
}

export interface Repo { name: string; call: Call }

/** Does it in every repository that has the line. One that fails does not keep the others from stopping. */
export async function everywhere(repos: Repo[], what: 'stop' | 'restart'): Promise<{ done: string[]; failed: string[] }> {
  const done: string[] = [];
  const failed: string[] = [];
  for (const { name, call } of repos) {
    try {
      await (what === 'stop' ? stop : restart)(call);
      done.push(name);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) continue; // no line here
      failed.push(`${name}: ${(e as Error).message}`);
    }
  }
  return { done, failed };
}

async function installed(token: string): Promise<string[]> {
  const names: string[] = [];
  for (let page = 1; ; page++) {
    const res = await fetch(`https://api.github.com/installation/repositories?per_page=100&page=${page}`, { headers: { authorization: `Bearer ${token}`, 'user-agent': 'assembly-line' } });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const { repositories } = (await res.json()) as { repositories: { full_name: string; archived: boolean }[] };
    names.push(...repositories.filter((r) => !r.archived).map((r) => r.full_name));
    if (repositories.length < 100) return names;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const token = process.env['APP_TOKEN'] ?? '';
  const what = process.argv[2];
  if (what !== 'stop' && what !== 'restart') throw new Error('usage: stop.js stop | restart');
  const { done, failed } = await everywhere((await installed(token)).map((name) => ({ name, call: restCall(name, token) })), what);
  console.log(`${what}: ${done.join(', ') || 'no repository has the line'}`);
  if (failed.length || !done.length) {
    console.log(`::error::${what} did not work in: ${failed.join('; ') || 'any repository'}`);
    process.exitCode = 1;
  }
}
