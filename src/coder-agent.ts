import { coderFiles, type Files, type Tried, type Work } from './coder.js';
import { request, type Interaction, type Net } from './model.js';
import { renderTicket } from './ticket/format.js';

/** Level 2 of the coder: Google's agent writes and tries the code in its own closed sandbox. */
export const LIMITS = { tokens: 300_000, minutes: 12 };
const ROOT = '/workspace/product';
const REFUSAL = 'CANNOT_DO.txt';

/** Naming a model made the agent hang (trial of 26 Dec 2026), so none is named. */
export const settings = () => ({
  agent: 'antigravity-preview-09-2026',
  agent_config: { type: 'antigravity', max_total_tokens: LIMITS.tokens },
  tools: [{ type: 'code_execution' }],
  background: true,
});

/** The same ticket, files and checks as level 1, and the last try with its failed tests. */
export function task(work: Work) {
  const mine = coderFiles(work.ticket, work.given);
  const files = new Map([...work.files, ...(work.last?.files ?? [])]);
  const again = work.last ? `\n\nThe files hold the last try of another coder. It failed these tests:\n\n${work.last.failed}` : '';
  return {
    files,
    body: {
      ...settings(),
      input: `${work.context.trim()}\n\n# Issue\n\n${renderTicket(work.ticket).trim()}\n\nPart of the product is in ${ROOT}. Change or create only: ${mine.join(', ')}. The files under a folder \`proof\` are the scenarios as programs: run them where the sandbox allows it, and never change them. Make the goal true for every input, not only for the examples. If the issue cannot be done as it is written, write the reason to ${ROOT}/${REFUSAL}.${again}`,
      environment: { type: 'remote', network: 'disabled', sources: [...files].map(([path, content]) => ({ type: 'inline', target: `${ROOT}/${path}`, content })) },
    },
  };
}

export async function codeWithAgent(work: Work, net: Net, now: () => number = Date.now): Promise<Tried> {
  const { files, body } = task(work);
  const mine = coderFiles(work.ticket, work.given);
  let raw = (await (await request(net, 'interactions', body)).json()) as Interaction;
  const used = () => ({ requests: 1, tokens: raw.usage?.total_tokens ?? 0 });
  const end = now() + LIMITS.minutes * 60_000;
  while (raw.status === 'in_progress') {
    if (now() > end) {
      await request(net, `interactions/${raw.id}/cancel`, {}).catch(() => undefined); // it may have ended meanwhile
      return { ...used(), failed: `no result after ${LIMITS.minutes} minutes` };
    }
    await net.wait(10_000);
    raw = (await (await request(net, `interactions/${raw.id}`)).json()) as Interaction;
  }
  if (raw.status !== 'completed') return { ...used(), failed: `the run ended as ${raw.status}` };
  const read = async (path: string): Promise<string | undefined> => {
    try {
      return await (await request(net, `environments/${raw.environment_id}/files${ROOT}/${path}?alt=media`)).text();
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('HTTP 404')) return undefined;
      throw e;
    }
  };
  const reason = await read(REFUSAL);
  if (reason?.trim()) return { ...used(), cannotDo: reason.trim() };
  for (const [path, before] of files) {
    if (!mine.includes(path) && (await read(path)) !== before) return { ...used(), failed: `changed a file the issue does not name: ${path}` };
  }
  const answer: Files = new Map();
  for (const path of mine) {
    const content = await read(path);
    if (!content?.trim()) return { ...used(), failed: `no content for ${path}` };
    answer.set(path, content);
  }
  return { ...used(), files: answer };
}
