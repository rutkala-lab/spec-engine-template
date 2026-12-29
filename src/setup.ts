import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ConfigError, loadConfig } from './config.js';
import { productCommand } from './check.js';
import { DesignError, loadDesign } from './design.js';
import type { Call } from './github.js';
import { designPath } from './product.js';
import { shownAsReleased } from './released.js';

export interface Repository {
  private: boolean;
  /** text of `.assembly/config.json` and of the design file; undefined when the file is missing */
  config?: string;
  design?: string;
  /** where the design file has to be, as every other step of the line looks for it */
  designAt?: string;
  /** what GitHub shows against a product that says nobody has it (src/released.ts) */
  shown?: string;
}

/** Product types whose tests are all scripted. The others wait until theirs are built. */
const TESTED = ['web', 'data'];

interface Raw { kind?: unknown; spec?: unknown; commands?: { test?: unknown }; undoTried?: unknown; released?: unknown }

/** The settings as they stand; undefined when they cannot be read, and then loadConfig says why. */
function readable(json: string): Raw | undefined {
  try {
    const value = JSON.parse(json) as unknown;
    return typeof value === 'object' && value !== null ? value : undefined;
  } catch {
    return undefined;
  }
}

const readIn = (folder: string, file: string): string | undefined => (existsSync(join(folder, file)) ? readFileSync(join(folder, file), 'utf8') : undefined);

/** What setup needs of a product's folder. The settings may name another folder for the specification and the design. */
export function partsOf(folder: string): Omit<Repository, 'private'> {
  const config = readIn(folder, '.assembly/config.json');
  const spec = config === undefined ? undefined : readable(config)?.spec;
  const designAt = designPath(typeof spec === 'string' && spec.trim() ? { spec } : {}); // a wrong "spec" is named by loadConfig
  return { config, design: readIn(folder, designAt), designAt };
}

/** Everything that keeps a repository off the line, not only the first thing. Empty means it may join. */
export function missingParts(repo: Repository): string[] {
  const missing: string[] = [];
  // Free runs, environments with protection and required checks need a public repository.
  if (repo.private) missing.push('the repository is private');
  if (repo.design === undefined) missing.push(`no design file: ${repo.designAt ?? designPath({})}`);
  else {
    try {
      loadDesign(repo.design);
    } catch (e) {
      if (!(e instanceof DesignError)) throw e;
      missing.push(e.message);
    }
  }
  if (repo.config === undefined) return [...missing, 'no settings: .assembly/config.json, so no test command and no undo'];
  const raw = readable(repo.config);
  const known = missing.length;
  if (raw) {
    if (raw.kind !== undefined && !TESTED.includes(String(raw.kind))) missing.push(`no scripted tests for this type of product: ${String(raw.kind)}`);
    if (!raw.commands?.test) missing.push('no test command: commands.test');
    if (raw.released === false) { if (repo.shown) missing.push(repo.shown); }
    else if (!raw.undoTried) missing.push('the undo was never tried: undoTried');
  }
  if (missing.length === known) {
    try {
      loadConfig(repo.config);
    } catch (e) {
      if (!(e instanceof ConfigError)) throw e;
      missing.push(e.message);
    }
  }
  return missing;
}

/** The product's one workflow file. It names a commit, because a branch or a tag can change after the owner has seen it. */
export function lineWorkflow(version: string, workflows: string[] = [], python = '3.12', paid = false): string {
  if (!/^[0-9a-f]{40}$/.test(version)) throw new Error(`the version of the line is a full commit, not "${version}"`);
  const unsafe = [...workflows, python].filter((w) => !/^[\p{L}\d_ .,:·&()/-]+$/u.test(w));
  if (unsafe.length) throw new Error(`not a name this file can hold: ${unsafe.join(', ')}`);
  return `# Written by the setup of the assembly line (src/setup.ts there). Raise the version by running it again.
name: line
on:
  workflow_dispatch:
    inputs:
      do:
        description: What to do
        type: choice
        options: [start, undo, corrected]
        default: start
      ticket:
        description: Number of the issue; empty takes the next one
        required: false
  schedule:
    - cron: '23 * * * *'
  pull_request:
    branches: [main]
  pull_request_review:
    types: [submitted]
${workflows.length ? `  workflow_run:
    workflows: [${workflows.map((w) => `'${w}'`).join(', ')}]
    types: [completed]
` : ''}permissions:
  contents: read
  issues: read
  pull-requests: read
  checks: read
  actions: write
# One run at a time for each issue, and one that hands out the work. GitHub keeps only the newest waiting one of each.
concurrency:
  group: line-\${{ github.event_name == 'schedule' && 'start-' || github.event_name == 'workflow_dispatch' && format('{0}-{1}', inputs.do, inputs.ticket) || github.event_name == 'pull_request' && github.event.pull_request.number || github.run_id }}
  cancel-in-progress: false
jobs:
  line:
    uses: rutkala-lab/spec-engine-template/.github/workflows/line.yml@${version}  # version of the line
    with:
      line-ref: ${version}
      app-client-id: \${{ vars.ORG_BOT_CLIENT_ID }}
      do: \${{ inputs.do || 'start' }}
      ticket: \${{ inputs.ticket }}
      python: '${python}'
    secrets:
      APP_PRIVATE_KEY: \${{ secrets.ORG_BOT_PRIVATE_KEY }}
${paid ? '' : `      GEMINI_API_KEY: \${{ secrets.GEMINI_API_KEY }}\n`}`;
}

/** The button that stops the line in every repository of the organisation at once, and restarts it in this one. */
export function stopWorkflow(version: string): string {
  if (!/^[0-9a-f]{40}$/.test(version)) throw new Error(`the version of the line is a full commit, not "${version}"`);
  return `# Written by the setup of the assembly line (src/setup.ts there).
name: line stop
on:
  workflow_dispatch:
    inputs:
      do:
        description: Stop works for every repository at once, restart only for this one
        type: choice
        options: [stop, restart]
        default: stop
permissions:
  contents: read
jobs:
  all:
    uses: rutkala-lab/spec-engine-template/.github/workflows/stop.yml@${version}  # version of the line
    with:
      line-ref: ${version}
      app-client-id: \${{ vars.ORG_BOT_CLIENT_ID }}
      do: \${{ inputs.do }}
    secrets:
      APP_PRIVATE_KEY: \${{ secrets.ORG_BOT_PRIVATE_KEY }}
`;
}

/** `node dist/src/setup.js <folder of the product> <owner/name> <commit of the line>` */
async function main([folder = '', name = '', version = '']: string[]): Promise<void> {
  const parts = partsOf(folder);
  const token = process.env['GITHUB_TOKEN'];
  const ask = (path: string) => fetch(`https://api.github.com/repos/${name}${path}`, { headers: { 'user-agent': 'assembly-line', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  const res = await ask('');
  const call: Call = async <T>(_: string, path: string) => {
    const more = await ask(path);
    if (!more.ok) throw new Error(`GitHub answered ${more.status}`);
    return (await more.json()) as T;
  };
  if (!res.ok && res.status !== 404) throw new Error(`GitHub answered ${res.status}`);
  const closed = !res.ok || ((await res.json()) as { private: boolean }).private;
  const shown = closed || (readable(parts.config ?? '') ?? {}).released !== false ? undefined : await shownAsReleased(call);
  const missing = missingParts({ private: closed, ...parts, ...(shown ? { shown } : {}) });
  if (missing.length) {
    console.log(`refused:\n${missing.map((m) => `- ${m}`).join('\n')}`);
    process.exitCode = 1;
    return;
  }
  const { commands, pullRequest, coder } = loadConfig(parts.config!);
  const installed = commands.install ? productCommand(folder, commands.install) : { ok: true, log: '' };
  if (!installed.ok) {
    console.log(`refused:\n- the product does not install the way the line does it (ready-built packages only):\n${installed.log}`);
    process.exitCode = 1;
    return;
  }
  const file = join(folder, '.github/workflows/line.yml');
  mkdirSync(dirname(file), { recursive: true });
  const python = readIn(folder, '.python-version')?.trim();
  writeFileSync(file, lineWorkflow(version, pullRequest?.workflows, python, coder !== undefined));
  writeFileSync(join(folder, '.github/workflows/line-stop.yml'), stopWorkflow(version));
  console.log(`allowed: ${file} names ${version}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main(process.argv.slice(2));
