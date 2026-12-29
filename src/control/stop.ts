import { HttpError, restCall, type Call } from '../github.js';

const LINE = '/actions/workflows/line.yml';
/** The full run of a backlog; only a product that builds one has it. */
export const FULL_RUN = '/actions/workflows/build.yml';
/** How the page names a run with only the first issues (src/round/workflow.ts). It never becomes a full run by itself. */
export const TRIAL = 'Trial with the first';
/** The job of a full run that changes the live product (src/round/workflow.ts). */
export const GO_LIVE = 'Go live';

interface Run { id: number; path: string; event: string; status: string; conclusion: string | null; display_title?: string }
const runs = async (call: Call, query: string) => (await call<{ workflow_runs: Run[] }>('GET', `/actions/runs?per_page=100${query}`)).workflow_runs;

const none = (e: unknown) => {
  if (!(e instanceof HttpError) || e.status !== 404) throw e;
  return undefined;
};

/** The button switched the full run off. A landing asks this before every group. */
export const isOff = async (call: Call): Promise<boolean> => (await call<{ state?: string } | undefined>('GET', FULL_RUN).catch(none))?.state === 'disabled_manually';

/** A landing is at work: cut off now, it would leave a group live that nobody checked, or tables half changed. */
async function goesLive(call: Call, run: number): Promise<boolean> {
  for (let page = 1; ; page++) {
    const { jobs } = await call<{ jobs: { name: string; status: string }[] }>('GET', `/actions/runs/${run}/jobs?per_page=100&page=${page}`);
    if (jobs.some((j) => j.name.startsWith(GO_LIVE) && j.status === 'in_progress')) return true;
    if (jobs.length < 100) return false;
  }
}

/** GitHub starts nothing of the line while its workflow is switched off. A deploy on its way is held as well. A full
 * run that brings a group to the live product keeps that group and its deploy, and ends itself after it (src/round/land.ts).
 * True when there is one. */
async function stop(call: Call): Promise<boolean> {
  await call('PUT', `${LINE}/disable`);
  await call('PUT', `${FULL_RUN}/disable`).catch(none);
  // Asked by state, so that an old run behind a hundred newer ones is found too.
  const active = await Promise.all(['in_progress', 'queued', 'pending', 'waiting'].map((state) => runs(call, `&status=${state}`)));
  const full = (r: Run) => r.path.startsWith('.github/workflows/build.yml');
  const landing = new Set<number>();
  for (const r of active.flat()) if (full(r) && (await goesLive(call, r.id))) landing.add(r.id);
  for (const r of active.flat()) {
    if (landing.has(r.id) || !(full(r) || r.path.startsWith('.github/workflows/line.yml') || (r.event === 'push' && !landing.size))) continue;
    await call('POST', `/actions/runs/${r.id}/cancel`).catch((e: unknown) => {
      if (!(e instanceof HttpError) || e.status !== 409) throw e; // it ended meanwhile
    });
  }
  return landing.size > 0;
}

/** The held deploy goes first; then the line goes on where it was. */
async function restart(call: Call): Promise<void> {
  await call('PUT', `${LINE}/enable`);
  const stopped = await isOff(call);
  if (stopped) await call('PUT', `${FULL_RUN}/enable`);
  const { object } = await call<{ object: { sha: string } }>('GET', '/git/ref/heads/main');
  for (const r of await runs(call, `&event=push&head_sha=${object.sha}`)) if (r.conclusion === 'cancelled') await call('POST', `/actions/runs/${r.id}/rerun`);
  await call('POST', `${LINE}/dispatches`, { ref: 'main', inputs: { ticket: '' } });
  // One that still finishes its group sees that the button is up again and goes on by itself.
  if (!stopped) return;
  const [last] = (await call<{ workflow_runs: Run[] }>('GET', `${FULL_RUN}/runs?per_page=1`)).workflow_runs;
  if (last?.conclusion === 'cancelled' && !last.display_title?.startsWith(TRIAL)) await call('POST', `${FULL_RUN}/dispatches`, { ref: 'main' });
}

export interface Repo { name: string; call: Call }

/** Stop reaches every product, because in a hurry nobody should look for the right one. Restart reaches only the product it is pressed in: it can start a paid run, and the others may have been stopped for a reason. */
export const reach = (names: string[], what: 'stop' | 'restart', own: string): string[] => (what === 'stop' ? names : names.filter((n) => n.toLowerCase() === own.toLowerCase()));

/** Does it in every repository that has the line. One that fails does not keep the others from stopping. */
export async function everywhere(repos: Repo[], what: 'stop' | 'restart'): Promise<{ done: string[]; failed: string[] }> {
  const done: string[] = [];
  const failed: string[] = [];
  for (const { name, call } of repos) {
    try {
      const later = await (what === 'stop' ? stop : restart)(call);
      done.push(later ? `${name} (after the group that is going live now)` : name);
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
  const { done, failed } = await everywhere(reach(await installed(token), what, process.env['GITHUB_REPOSITORY'] ?? '').map((name) => ({ name, call: restCall(name, token) })), what);
  console.log(`${what}: ${done.join(', ') || 'no repository has the line'}`);
  if (failed.length || !done.length) {
    console.log(`::error::${what} did not work in: ${failed.join('; ') || 'any repository'}`);
    process.exitCode = 1;
  }
}
