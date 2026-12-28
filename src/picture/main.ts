import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Issue } from '../github.js';
import type { Batch } from '../round/round.js';
import type { Start } from '../stations.js';
import { stateLabel, STATES } from '../state.js';
import { modeOf, newest, pictureOf, type Job, type Mode } from './data.js';
import { draw } from './draw.js';
import { fileOf, PRODUCTS } from './where.js';

/**
 * `node dist/src/picture/main.js <folder>`: draws where every issue of each product stands. It only reads, needs
 * no key of the line and runs outside the run it shows, so it can neither slow it down nor break it.
 */
const api = async (path: string): Promise<Response> => {
  const answer = await fetch(`https://api.github.com/repos/${path}`, { headers: { accept: 'application/vnd.github+json', ...(process.env['GITHUB_TOKEN'] ? { authorization: `Bearer ${process.env['GITHUB_TOKEN']}` } : {}) } });
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  return answer;
};

async function pages<T>(path: string, list: (body: never) => T[]): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; ; page++) {
    const found = list((await (await api(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`)).json()) as never);
    all.push(...found);
    if (found.length < 100) return all;
  }
}

interface Raw { number: number; title: string; body: string | null; state: string; created_at: string; labels: { name: string }[]; user: { login: string }; pull_request?: unknown }

async function starts(product: string, id: number): Promise<Start[]> {
  const folder = mkdtempSync(join(tmpdir(), 'picture-'));
  try {
    const zip = join(folder, 'a.zip');
    writeFileSync(zip, Buffer.from(await (await api(`${product}/actions/artifacts/${id}/zip`)).arrayBuffer()));
    return (JSON.parse(execFileSync('unzip', ['-p', zip, 'batch.json'], { encoding: 'utf8', maxBuffer: 2 ** 28 })) as Batch).starts;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** A saved file never changes, so each is fetched once. */
const known = new Map<number, Start[]>();

async function one(product: string, folder: string): Promise<Mode> {
  const labels = STATES.filter((l) => l !== 'ignored').map(stateLabel);
  const raw = new Map((await Promise.all(labels.map((l) => pages(`${product}/issues?state=all&labels=${encodeURIComponent(l)}`, (b: Raw[]) => b)))).flat().filter((i) => !i.pull_request).map((i) => [i.number, i]));
  const issues = [...raw.values()].map((i): Issue => ({ number: i.number, title: i.title, body: i.body ?? '', labels: i.labels.map((l) => l.name), author: i.user.login, closed: i.state === 'closed', createdAt: i.created_at }));
  const [run] = ((await (await api(`${product}/actions/workflows/build.yml/runs?per_page=1`)).json()) as { workflow_runs: { id: number; status: string; updated_at: string; html_url: string }[] }).workflow_runs;
  const going = run && run.status !== 'completed' ? run : undefined;
  const jobs = going ? await pages(`${product}/actions/runs/${going.id}/jobs`, (b: { jobs: Job[] }) => b.jobs) : [];
  const saved = going ? await pages(`${product}/actions/runs/${going.id}/artifacts`, (b: { artifacts: { id: number; name: string }[] }) => b.artifacts) : [];
  const found: Start[][] = [];
  for (const name of newest(saved.map((a) => a.name)).files) {
    const { id } = saved.find((a) => a.name === name)!;
    if (!known.has(id)) known.set(id, await starts(product, id));
    found.push(known.get(id)!);
  }
  const now = new Map(found.flat().map((s) => [s.issue, s])); // the later file wins
  const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Warsaw' }).format(new Date());
  writeFileSync(join(folder, fileOf(product)), draw(pictureOf(issues, found[0] ?? [], now, jobs), when));
  const name = product.split('/')[1]!;
  writeFileSync(join(folder, `${name}.md.part`), `## ${name}\n\n[![The assembly line of ${name}](${fileOf(product)})](${run?.html_url ?? `https://github.com/${product}/actions`})\n\nReload the page for the newest state. A tap on the picture opens the ${going ? 'run that is going' : 'last run'}.\n`);
  return modeOf(run, Date.now());
}

/** Draws every product into the folder and says whether a run is going or one ended lately, so that the workflow knows if it should draw again. */
async function main([folder]: string[]): Promise<void> {
  if (!folder) throw new Error('needs the folder for the pictures');
  const modes: Mode[] = [];
  for (const product of PRODUCTS) modes.push(await one(product, folder));
  console.log(modes.includes('going') ? 'going' : modes.includes('watch') ? 'watch' : 'quiet');
}

await main(process.argv.slice(2));
