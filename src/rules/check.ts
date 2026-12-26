import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadDesign, type Design } from '../design.js';
import { boundaryFindings, type Finding } from './boundaries.js';

/**
 * What a change made worse. A changed file may keep the faults it had, but no rule may have more of them than before,
 * so an old product can join the line without a clean-up first. A new file has no faults to keep.
 */
export function newFindings(before: Finding[], after: Finding[]): Finding[] {
  const key = (f: Finding) => `${f.file}|${f.rule}`;
  const count = (list: Finding[]) => list.reduce((m, f) => m.set(key(f), (m.get(key(f)) ?? 0) + 1), new Map<string, number>());
  const was = count(before);
  const is = count(after);
  const known = new Set(before.map((f) => `${key(f)}|${f.message}`));
  return after.filter((f) => is.get(key(f))! > (was.get(key(f)) ?? 0)).filter((f, _, worse) => {
    // Name the fault that is new. When every message was there before, name them all.
    const fresh = worse.filter((w) => key(w) === key(f) && !known.has(`${key(w)}|${w.message}`));
    return !fresh.length || fresh.includes(f);
  });
}

function ruff(repo: string, files: string[], config: string): Finding[] {
  const python = files.filter((f) => f.endsWith('.py'));
  if (!python.length) return [];
  const run = spawnSync('ruff', ['check', '--config', config, '--output-format', 'json', '--no-cache', '--force-exclude', ...python], { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28 });
  // 0: clean, 1: findings. Anything else means the rules did not run.
  if (run.error || (run.status !== 0 && run.status !== 1)) throw new Error(`ruff did not run: ${run.error?.message ?? run.stderr}`);
  return (JSON.parse(run.stdout) as { filename: string; code: string | null; message: string }[]).map((r) => ({
    file: r.filename.slice(resolve(repo).length + 1), rule: r.code ?? 'syntax-error', message: r.message,
  }));
}

function findings(repo: string, changed: string[], design: Design, ruffConfig?: string): Finding[] {
  const files = new Set(execFileSync('git', ['-C', repo, 'ls-files', '-co', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(Boolean));
  const here = changed.filter((f) => existsSync(join(repo, f)));
  const read = (f: string) => (existsSync(join(repo, f)) ? readFileSync(join(repo, f), 'utf8') : undefined);
  return [
    ...here.flatMap((f) => boundaryFindings(design, f, read(f)!, files, read)),
    ...(ruffConfig ? ruff(repo, here, resolve(ruffConfig)) : []),
  ];
}

export function main(args: string[]): number {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { base: { type: 'string' }, head: { type: 'string' }, design: { type: 'string' }, ruff: { type: 'string' } },
  });
  if (!values.base || !values.head || !values.design || !positionals.length) {
    console.error('usage: --base <folder before> --head <folder after> --design <json> [--ruff <ruff.toml>] <changed file>...');
    return 2;
  }
  const design = loadDesign(readFileSync(values.design, 'utf8'));
  const worse = newFindings(findings(values.base, positionals, design, values.ruff), findings(values.head, positionals, design, values.ruff));
  for (const f of worse) console.log(`${f.file}: ${f.rule}: ${f.message}`);
  console.log(`${positionals.length} changed files, ${worse.length} new faults`);
  return worse.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
