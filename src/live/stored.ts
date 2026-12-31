import { logTail, type App } from '../app.js';
import type { Config } from '../config.js';
import { HttpError } from '../github.js';

/** Stored tables around a change: they are marked before the merge, checked after they were built, and brought back on a fault. */
export type Stored = NonNullable<Config['stored']>;
export type Action = 'save' | 'check' | 'restore' | 'end';
type Run = { status: string; conclusion: string | null; html_url: string };
type Job = { id: number; conclusion: string | null };

const MINUTES = 210; // a full build of the first product takes two and a half hours (27 Dec 2026); the undo has to fit into the same job of six

/** Starts a workflow of the product on the main branch and waits for its end; what went wrong, or undefined. */
export async function runWorkflow(a: App, workflow: string, inputs: Record<string, string>, wait: (ms: number) => Promise<void>): Promise<string | undefined> {
  const { workflow_run_id: id } = await a.actions<{ workflow_run_id?: number }>('POST', `/actions/workflows/${workflow}/dispatches`, { ref: 'main', inputs, return_run_details: true });
  if (!id) throw new Error(`GitHub did not name the run of ${workflow}`);
  for (let left = MINUTES; ; left--) {
    const run = await a.call<Run>('GET', `/actions/runs/${id}`).catch((e: unknown) => {
      // GitHub shows a new run only after a moment (issue 233).
      if (!(e instanceof HttpError) || e.status !== 404 || left <= MINUTES - 2) throw e;
      return undefined;
    });
    if (!run) {
      await wait(60_000);
      continue;
    }
    if (run.status === 'completed') {
      if (run.conclusion === 'success') return undefined;
      const { jobs } = await a.call<{ jobs: Job[] }>('GET', `/actions/runs/${id}/jobs?per_page=100`);
      const red = jobs.find((j) => j.conclusion === 'failure');
      return `${run.html_url} ended with ${run.conclusion}${red ? `:\n${logTail(await a.call<string>('GET', `/actions/jobs/${red.id}/logs`))}` : ''}`;
    }
    if (left <= 0) return `${run.html_url} did not end in ${MINUTES} minutes`;
    await wait(60_000);
  }
}

export const storedStep = (a: App, stored: Stored, action: Action, name: string, wait: (ms: number) => Promise<void>): Promise<string | undefined> =>
  runWorkflow(a, stored.workflow, Object.fromEntries(Object.entries(stored.inputs).map(([k, v]) => [k, v.replaceAll('<action>', action).replaceAll('<name>', name)])), wait);

export const buildTables = (a: App, stored: Stored, wait: (ms: number) => Promise<void>): Promise<string | undefined> => runWorkflow(a, stored.build.workflow, stored.build.inputs, wait);
