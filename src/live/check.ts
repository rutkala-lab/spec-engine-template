import type { Config } from '../config.js';
import { matches, type FileChange } from '../merge/classify.js';

export type Live = NonNullable<Config['live']>;

/** A change that no deploy brings out, such as a data step, is used by the next normal run. */
export const deploys = (changes: FileChange[], live: Live | undefined): boolean =>
  live !== undefined && changes.some((c) => [c.path, c.oldPath ?? c.path].some((p) => live.paths.some((x) => matches(p, x))));

/** Every main page has to open and show its text. A page gets three chances, because a deploy needs a moment to arrive. */
export async function pageFaults(live: Live, fetchFn: typeof fetch = fetch, wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<string[]> {
  const faults: string[] = [];
  for (const { url, text } of live.pages) {
    let fault = '';
    for (let i = 0; i < 3; i++) {
      if (i) await wait(20_000);
      try {
        const res = await fetchFn(url, { signal: AbortSignal.timeout(30_000), headers: { 'cache-control': 'no-cache' } });
        const page = await res.text();
        fault = !res.ok ? `${url} answers ${res.status}` : page.includes(text) ? '' : `${url} opens, but does not show "${text}"`;
      } catch (e) {
        fault = `${url} does not open: ${(e as Error).message}`;
      }
      if (!fault) break;
    }
    if (fault) faults.push(fault);
  }
  return faults;
}

export type Deploy = 'success' | 'failure' | 'running';

/** How the deploy of a merge ended. It is one check of the product on the merge commit. */
export function deployState(runs: { name: string; status: string; conclusion: string | null }[], name: string): Deploy {
  const mine = runs.filter((r) => r.name === name);
  if (!mine.length || mine.some((r) => r.status !== 'completed')) return 'running';
  return mine.every((r) => r.conclusion === 'success') ? 'success' : 'failure';
}

export interface LiveResult { live: boolean; faults: string[] }

export async function checkLive(live: Live, state: () => Promise<Deploy>, pages: () => Promise<string[]>, wait: (ms: number) => Promise<void>, minutes = 20): Promise<LiveResult> {
  let deploy = await state();
  for (let i = 0; deploy === 'running' && i < minutes * 3; i++) {
    await wait(20_000);
    deploy = await state();
  }
  if (deploy !== 'success') return { live: false, faults: [deploy === 'failure' ? `the deploy failed: ${live.deploy}` : `the deploy did not end in ${minutes} minutes: ${live.deploy}`] };
  const faults = await pages();
  return { live: !faults.length, faults };
}
