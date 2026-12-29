import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import ts from 'typescript';
import { loadDesign, type Design } from '../design.js';
import { BORDER, boundaryFindings, type Finding } from './boundaries.js';

/**
 * What a change made worse. A changed file may keep the faults it had, but no rule may have more of them than before,
 * so an old product can join the line without a clean-up first. A new file has no faults to keep, except the parts of a
 * divided file (`parts` holds it and them): what the old file did wrong moves with its lines, and they count as one file.
 */
export function newFindings(before: Finding[], after: Finding[], parts: string[] = []): Finding[] {
  if (parts.length) {
    const kept = new Set(before.filter((f) => f.rule === BORDER && parts.includes(f.file)).map((f) => f.message));
    [before, after] = [before, after].map((list) => list.filter((f) => !(f.rule === BORDER && parts.includes(f.file) && kept.has(f.message)))) as [Finding[], Finding[]];
  }
  const key = (f: Finding) => `${parts.includes(f.file) ? parts[0] : f.file}|${f.rule}`;
  const count = (list: Finding[]) => list.reduce((m, f) => m.set(key(f), (m.get(key(f)) ?? 0) + 1), new Map<string, number>());
  const was = count(before);
  const is = count(after);
  const named = (f: Finding) => `${key(f)}|${f.message}|${f.text ?? ''}`;
  const known = new Set(before.map(named));
  return after.filter((f) => is.get(key(f))! > (was.get(key(f)) ?? 0)).filter((f, _, worse) => {
    // Name the fault that is new. When every message was there before, name them all.
    const fresh = worse.filter((w) => key(w) === key(f) && !known.has(named(w)));
    return !fresh.length || fresh.includes(f);
  });
}

function ruff(repo: string, files: string[], config: string): Finding[] {
  const python = files.filter((f) => f.endsWith('.py'));
  if (!python.length) return [];
  const run = spawnSync('ruff', ['check', '--config', config, '--output-format', 'json', '--no-cache', '--force-exclude', ...python], { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28 });
  // 0: clean, 1: findings. Anything else means the rules did not run.
  if (run.error || (run.status !== 0 && run.status !== 1)) throw new Error(`ruff did not run: ${run.error?.message ?? run.stderr}`);
  return (JSON.parse(run.stdout) as { filename: string; code: string | null; message: string; location: { row: number } }[]).map((r) => ({
    file: r.filename.slice(resolve(repo).length + 1), rule: !r.code || r.code === 'invalid-syntax' ? 'syntax-error' : r.code, message: r.message, line: r.location.row,
  }));
}

/** Node says of a broken module only that it has no such export, which sends the coder the wrong way. */
export function syntaxFaults(file: string, text: string): Finding[] {
  if (!/\.[cm]?[jt]sx?$/.test(file) || /\.d\.[cm]?ts$/.test(file)) return []; // a file of types alone cannot be read this way
  const { diagnostics = [] } = ts.transpileModule(text, { fileName: file, reportDiagnostics: true, compilerOptions: { allowJs: true, jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } });
  return diagnostics.filter((d) => d.file && d.start !== undefined).map((d) => ({
    file, rule: 'syntax-error', message: ts.flattenDiagnosticMessageText(d.messageText, ' '), line: d.file!.getLineAndCharacterOfPosition(d.start!).line + 1,
  }));
}

function findings(repo: string, changed: string[], design: Design, ruffConfig?: string, checks = '', whole = false): Finding[] {
  const files = new Set(execFileSync('git', ['-C', repo, 'ls-files', '-co', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(Boolean));
  const here = changed.filter((f) => existsSync(join(repo, f)));
  const read = (f: string) => (existsSync(join(repo, f)) ? readFileSync(join(repo, f), 'utf8') : undefined);
  return [
    ...(whole ? [...files].filter((f) => /\.(py|[jt]sx?|sql)$/.test(f) && existsSync(join(repo, f))) : here).flatMap((f) => boundaryFindings(design, f, read(f)!, files, read)),
    ...here.flatMap((f) => syntaxFaults(f, read(f)!)),
    ...(ruffConfig ? ruff(repo, here, resolve(ruffConfig)).filter((f) => !isAgreed(repo, f, checks)) : []),
  ].map((f) => (f.line ? { ...f, text: read(f.file)?.split('\n')[f.line - 1]?.trim() } : f));
}

/** What to do, where the name of the rule alone does not tell a cheap model (trials/by-hand/RESULT.md). */
const ADVICE: Record<string, string> = {
  E402: 'put this import among the imports at the top of the file and delete it here',
  PLC0415: 'put this import among the imports at the top of the file and delete it here',
  F401: 'use it or delete the import',
  C901: 'cut this function into several: each step becomes a function of its own with a name that says what it does, and this one only calls them',
  PLR0912: 'cut this function into several: each step becomes a function of its own with a name that says what it does, and this one only calls them',
  PLR0915: 'cut this function into several: each step becomes a function of its own with a name that says what it does, and this one only calls them',
  PLR0913: 'put values that belong together into one dataclass, or work one of them out inside the function',
  BLE001: 'name the errors that the lines under "try" can raise, for example `except (OSError, ValueError) as fault:`; a mistake in the program is not caught',
  ANN001: 'write the type behind the parameter, for example `rows: list[dict[str, Any]]`',
  ANN201: 'write the type of the result, for example `-> None`',
  'syntax-error': 'the line is not valid code; look at its quotes and brackets',
};

/** The names agreed before the coding, and the check that calls the function, decide how many values it takes, not the rule. */
export function isAgreed(repo: string, f: Finding, checks = ''): boolean {
  if (f.rule !== 'PLR0913' || !f.line) return false;
  const name = /\bdef (\w+)\(/.exec(readFileSync(join(repo, f.file), 'utf8').split('\n')[f.line - 1] ?? '')?.[1];
  const folder = join(repo, '.assembly/agreed', dirname(f.file));
  if (name && new RegExp(`\\b${name}\\(`).test(checks)) return true;
  if (!name || !existsSync(folder)) return false;
  return readdirSync(folder).some((n) => (n === basename(f.file) || n.startsWith(`${basename(f.file)}.`)) && new RegExp(`\\bdef ${name}\\(`).test(readFileSync(join(folder, n), 'utf8')));
}

/**
 * New faults with the line, its text and what to do. At most four, so that the coder corrects the first ones first. With
 * `whole` the borders of the design are looked at in every file, because one group can move a file that others use.
 */
export function newRuleFaults(base: string, head: string, changed: string[], design: Design, ruffConfig?: string, parts: string[] = [], checks = '', whole = false): string[] {
  const worse = newFindings(findings(base, changed, design, ruffConfig, checks, whole), findings(head, changed, design, ruffConfig, checks, whole), parts);
  // One broken line gives many syntax faults; the first of a file tells it all.
  const told = worse.filter((f, i) => f.rule !== 'syntax-error' || worse.findIndex((g) => g.rule === f.rule && g.file === f.file) === i);
  return told.slice(0, 4).map((f) => {
    const shown = f.text;
    return `${f.file}${f.line ? `, line ${f.line}` : ''}: ${f.rule}: ${f.message}${shown ? `\n    ${shown}` : ''}${ADVICE[f.rule] ? `\n    To do: ${ADVICE[f.rule]}` : ''}`;
  });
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
