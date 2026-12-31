import type { App } from '../app.js';

/** Issues of the line that tell the architect which test of the product needs a repair. Each has one open issue at a time. */
export const PAUSED = 'The landing waits: a test is red without a change';
export const SHAKY = 'Tests that change their result without a change';

const open = async (a: App, title: string) => (await a.gh.listIssues()).find((i) => i.title === title && i.author === a.login && !i.closed);

export async function notice(a: App, title: string, text: string): Promise<void> {
  const known = await open(a, title);
  if (known) await a.gh.addComment(known.number, text.slice(0, 60_000));
  else await a.gh.createIssue(title, `${text.slice(0, 58_000)}\n\n${title === PAUSED ? 'Repair the test or the product on the main branch. The landing sees the change by itself, goes on and closes this issue.' : 'Repair the test: let it wait for what it needs, or give it a limit that fits the machines of GitHub. Then close this issue.'}`, []);
}

export async function noticeDone(a: App, title: string, text: string): Promise<void> {
  const known = await open(a, title);
  if (!known) return;
  await a.gh.addComment(known.number, text);
  await a.gh.close(known.number);
}
