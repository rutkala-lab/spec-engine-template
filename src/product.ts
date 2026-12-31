import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, type Config } from './config.js';
import { loadDesign, type Design } from './design.js';
import type { Files } from './coder.js';
import { agreedOf, isAgreed } from './plan.js';
import { isList, isProof, pendingOf } from './review/proof.js';
import type { RepoFacts } from './review/formal.js';
import { requirementIds } from './review/tree.js';
import type { Ticket } from './ticket/format.js';

/** A checkout of the product, and what the line knows about it from its own files. */
export interface Product { folder: string; config: Config; design: Design; context: string; facts: RepoFacts }

/** The words of git when the line to GitHub broke, not when GitHub refused (issue 233). */
const LINE_BROKE = /returned error: 50[0234]|HTTP 50[0234]|Could not resolve host|Connection (reset|timed out|refused)|Failed to connect|unexpected disconnect|early EOF|remote end hung up/;

/** What talks to GitHub is asked again after a passing fault. Everything the line pushes may be pushed twice. */
export function git(folder: string, ...args: string[]): string {
  for (const seconds of ['fetch', 'push', 'ls-remote'].includes(args[0]!) ? [1, 10, 30] : []) {
    try {
      return gitOnce(folder, args);
    } catch (e) {
      if (!LINE_BROKE.test((e as Error).message)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000);
    }
  }
  return gitOnce(folder, args);
}
const gitOnce = (folder: string, args: string[]) => execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 }).trim();

export const designPath = (config: Pick<Config, 'spec'>): string => (config.spec ? `${config.spec}/design.json` : '.assembly/design.json');

export function openProduct(folder: string): Product {
  const read = (path: string) => readFileSync(join(folder, path), 'utf8');
  const config = loadConfig(read('.assembly/config.json'));
  const spec = config.spec ? `${config.spec}/01_SRS.md` : '.assembly/01_SRS.md';
  // Requirements the product already meets are named in the baseline specifications.
  const older = join(folder, '.spec-engine/brownfield');
  const baseline = existsSync(older) ? readdirSync(older, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md')).map((f) => `.spec-engine/brownfield/${f}`) : [];
  return {
    folder, config, design: loadDesign(read(designPath(config))), context: read('.assembly/context.md'),
    facts: {
      fileExists: (p) => existsSync(join(folder, p)),
      agreed: (p) => isAgreed(p, (x) => existsSync(join(folder, x))),
      specIds: new Set([spec, ...baseline].flatMap((f) => requirementIds(read(f)))),
      isMerged: () => true, // the scheduler starts only what waits for nothing
      hasSample: (source) => existsSync(join(folder, '.assembly/samples', source)),
    },
  };
}

export const sizeIn = (folder: string) => (path: string): number => (existsSync(join(folder, path)) ? statSync(join(folder, path)).size : 0);

/** The first rows of a long list are enough to write what reads it. The agent has room for all of it. */
export function listOf(folder: string, path: string, waiting: string, whole: boolean): string {
  const text = readFileSync(join(folder, waiting), 'utf8');
  const rows = text.trimEnd().split('\n');
  return whole || rows.length <= 6 || !path.endsWith('.csv') ? text : `${rows.slice(0, 6).join('\n')}\n[${rows.length - 1} rows in all]\n`;
}

const SMALL = 20_000;

/**
 * What a coder sees of the product: the ticket's files that exist, its scenario checks, which wait in their own place,
 * and the agreed names of the files it makes and of those another issue makes.
 */
export function filesFor(p: Product, ticket: Ticket, waiting: (path: string) => string): Files {
  const files: Files = new Map();
  for (const path of [...ticket.change, ...ticket.read]) if (existsSync(join(p.folder, path))) files.set(path, readFileSync(join(p.folder, path), 'utf8'));
  // What other files still need from a removed file moves, so the coder has to see it; a folder or a long file would cost more than it helps.
  for (const path of ticket.remove) {
    const at = join(p.folder, path);
    if (existsSync(at) && statSync(at).isFile() && statSync(at).size <= SMALL) files.set(path, readFileSync(at, 'utf8'));
  }
  for (const path of [...ticket.create, ...ticket.read].filter((f) => !files.has(f))) {
    if (existsSync(join(p.folder, agreedOf(path)))) files.set(agreedOf(path), readFileSync(join(p.folder, agreedOf(path)), 'utf8'));
    else if (ticket.read.includes(path) && isList(path) && existsSync(join(p.folder, pendingOf(path)))) files.set(path, listOf(p.folder, path, pendingOf(path), false));
  }
  for (const path of [...ticket.create, ...ticket.change].filter(isProof)) {
    const from = join(p.folder, waiting(path));
    if (existsSync(from)) files.set(path, readFileSync(from, 'utf8'));
  }
  return files;
}
