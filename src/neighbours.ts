import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, posix } from 'node:path';
import ts from 'typescript';

/** Characters of all neighbours together, and of one that is shown whole. */
const ROOM = 24_000;
const WHOLE = 3_000;
const HEADS = 7_500;
const IMPORT = 'your files import from it';

const git = (folder: string, ...args: string[]) => {
  try {
    return execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return ''; // git grep ends with 1 when it finds nothing
  }
};

const SCRIPT = /\.(tsx?|m?js)$/;

/** Notes in plain lines above an export are the only word about the parameters of a JavaScript file, but only the other form is kept. */
const noted = (text: string) => text.replace(/^((?:\/\/.*\n)+)(?=export )/gm, (_, note: string) => `/**\n${note.trimEnd().split('\n').map((l) => ` * ${l.replace(/^\/\/ ?/, '').replaceAll('*/', '* /')}`).join('\n')}\n */\n`);

/** What a TypeScript or JavaScript file gives to others: its exports with their parameters, types and notes, without their bodies. `only`: those with these names, when there are any. */
function exportsOf(path: string, text: string, only?: string[]): string {
  const js = /js$/.test(path);
  const out = ts.transpileDeclaration(js ? noted(text) : text, { fileName: path, compilerOptions: { jsx: ts.JsxEmit.Preserve, allowJs: true } }).outputText.replace(/^(?:import .*|export \{\};)\n/gm, '').trim();
  if (!only?.length) return out;
  const file = ts.createSourceFile('heads.d.ts', out, ts.ScriptTarget.Latest);
  const names = (s: ts.Statement): string[] => (ts.isVariableStatement(s) ? s.declarationList.declarations.map((d) => d.name.getText(file)) : 'name' in s && s.name ? [(s.name as ts.Identifier).getText(file)] : []);
  const kept = file.statements.filter((s) => names(s).some((n) => only.includes(n)));
  return kept.length ? kept.map((s) => s.getFullText(file).trim()).join('\n') : out;
}

interface Wanted { path: string; only?: string[]; why?: string }

/**
 * What stands around the coder's files and is named to it without being shown: files and folders that the issue, its
 * checks and the agreed names speak of, functions such as `inspect.landing_versions`, what the coder's own files import,
 * and files that go, with those who still use them. A short file is shown whole, of a longer one only the heads of what it
 * offers. In round 1 of 28 Dec 2026 coders made up parameters or refused an issue because they could not see these.
 */
export function neighbours(folder: string, texts: string[], shown: Map<string, string>, mine: string[], removed: string[]): string[] {
  const all = git(folder, 'ls-files', '-z').split('\0').filter((f) => f && !/^\.assembly\/|^\.spec-engine\/|(^|\/)proof\/|(^|\/)package-lock\.json$/.test(f));
  const files = new Set(all);
  const said = texts.join('\n');
  const wanted = new Map<string, Wanted>();
  const want = (w: Wanted) => {
    const has = wanted.get(w.path);
    if (shown.has(w.path) || mine.includes(w.path) || !files.has(w.path)) return;
    if (!has) wanted.set(w.path, w);
    else if (has.only) wanted.set(w.path, w.only ? { ...has, only: [...new Set([...has.only, ...w.only])] } : w);
  };
  for (const path of removed) want({ path, why: 'it is removed by a script' });
  const words = [...new Set(said.match(/[\w.-]+(?:\/[\w.-]+)*\/?/g) ?? [])];
  for (const word of words) {
    const path = word.replace(/\.$/, '');
    if (files.has(path) && path.includes('/')) want({ path });
    else if (path.endsWith('/')) {
      // A folder stands for the way its files are written; the shortest one shows it.
      const near = all.filter((f) => dirname(f) === path.slice(0, -1) && !basename(f).startsWith('_') && /\.(py|sql|tsx?|m?js|ya?ml)$/.test(f)).sort((a, b) => statSync(join(folder, a)).size - statSync(join(folder, b)).size);
      if (near[0]) want({ path: near[0], why: `one of the ${near.length} files of ${path}` });
    }
  }
  const python = all.filter((f) => f.endsWith('.py'));
  const defines = (path: string, name: string) => new RegExp(`^(?:async def|def|class) ${name}\\b`, 'm').test(readFileSync(join(folder, path), 'utf8'));
  for (const [, module, name] of said.matchAll(/\b([a-z]\w+)\.([a-z_]\w+)\b(?!\.?\/)/g)) {
    const found = python.filter((f) => basename(f, '.py') === module && defines(f, name!));
    if (found.length && found.length <= 3) for (const path of found) want({ path, only: [name!] });
  }
  for (const path of mine.filter((f) => f.endsWith('.py'))) {
    for (const [, module, line, block] of (shown.get(path) ?? '').matchAll(/^from ([\w.]+) import (?:([^(\n]+)|\(([^)]*)\))/gm)) {
      const names = (line ?? block ?? '').replace(/#.*/g, '').split(',').map((n) => n.trim().split(' ')[0]!).filter(Boolean);
      want({ path: `${module!.replaceAll('.', '/')}.py`, only: names });
    }
  }
  for (const path of mine.filter((f) => SCRIPT.test(f))) {
    for (const [, from] of (shown.get(path) ?? '').matchAll(/\bfrom ["']((?:@|\.{1,2})\/[^"']+)["']/g)) {
      const at = from!.startsWith('@') ? `${path.slice(0, path.indexOf('/src/') + 5)}${from!.slice(2)}` : posix.normalize(join(dirname(path), from!));
      const found = [at, `${at}.ts`, `${at}.tsx`, `${at}/index.ts`, `${at}/index.tsx`, `${at}.mjs`, `${at}.js`].find((f) => files.has(f));
      if (found) want({ path: found, why: IMPORT });
    }
  }
  const read = [...wanted.values()].filter((w) => existsSync(join(folder, w.path))).map((w) => ({ ...w, text: readFileSync(join(folder, w.path), 'utf8') }));
  const heads = headsOf(read.filter((w) => w.path.endsWith('.py') && (w.only || w.text.length > WHOLE)));
  let room = ROOM;
  return read.flatMap((w) => {
    const whole = !w.only && w.text.length <= (w.why === IMPORT ? WHOLE / 3 : WHOLE);
    const text = whole ? w.text.trimEnd() : SCRIPT.test(w.path) ? exportsOf(w.path, w.text) : w.path.endsWith('.py') ? heads[w.path] : w.path.endsWith('.md') ? '' : w.text.split('\n').slice(0, 25).join('\n');
    if (!text?.trim()) return [];
    const users = removed.includes(w.path) ? usersOf(folder, w.path, removed) : [];
    const block = `--- ${w.path} (${[...(w.why ? [w.why] : []), whole ? 'whole' : 'only the heads'].join('; ')})\n${text.slice(0, w.why === IMPORT ? HEADS / 3 : HEADS)}${users.length ? `\nStill used by:\n${users.join('\n')}` : ''}`;
    room -= block.length;
    return room >= 0 ? [block] : [];
  });
}

/** Characters of all helpers of the checks together, and of the words at the top of one. */
const HELPERS = { all: 14_000, one: 3_000 };

/**
 * What stands in for the outside while a check runs. A check says what it wants, but its helpers say what they can answer:
 * in round 1 of 28 Dec 2026 a coder asked the stand-in of the lakehouse for SQL, which only reads whole tables, and gave up.
 */
export function helpers(folder: string, shown: Map<string, string>): string[] {
  const wanted = new Map<string, string[]>();
  const want = (path: string, names: string) => {
    if (shown.has(path) || /\/cases\.\w+$/.test(path) || !existsSync(join(folder, path))) return;
    wanted.set(path, [...new Set([...(wanted.get(path) ?? []), ...names.replace(/#.*/g, '').split(',').map((n) => n.trim().split(/\s/)[0]!).filter(Boolean)])]);
  };
  for (const [path, text] of shown) {
    if (!/(^|\/)proof\//.test(path)) continue;
    for (const [, module, line, block] of text.matchAll(/^from ([\w.]+\.proof\.[\w.]+) import (?:([^(\n]+)|\(([^)]*)\))/gm)) want(`${module!.replaceAll('.', '/')}.py`, line ?? block ?? '');
    for (const [, names, from] of text.matchAll(/^import \{([^}]*)\} from ["'](\.{1,2}\/[^"']+\.mjs)["']/gm)) want(posix.normalize(join(dirname(path), from!)), names!);
  }
  const read = [...wanted].map(([path, only]) => ({ path, only, text: readFileSync(join(folder, path), 'utf8') }));
  const heads = headsOf(read.filter((w) => w.path.endsWith('.py')));
  let room = HELPERS.all;
  return read.flatMap((w) => {
    const top = (/^(?:#.*\n)*(?:"{3}([\s\S]*?)"{3}|\/\*+([\s\S]*?)\*\/)/.exec(w.text)?.slice(1).find(Boolean) ?? '').trim().slice(0, HELPERS.one);
    const offers = SCRIPT.test(w.path) ? exportsOf(w.path, w.text, w.only) : heads[w.path];
    const text = [top, offers?.slice(0, HELPERS.one)].filter(Boolean).join('\n\n');
    const block = `--- ${w.path}\n${text}`;
    if (!text || (room -= block.length) < 0) return [];
    return [block];
  });
}

/** The lines in which files that stay take something from a file that goes. */
function usersOf(folder: string, path: string, removed: string[]): string[] {
  const name = basename(path).replace(/\.\w+$/, '');
  return git(folder, 'grep', '-nE', `(from|import) .*\\b${name}\\b`, '--', ':!.assembly', ':!.spec-engine').split('\n').filter((l) => l && !removed.includes(l.split(':')[0]!) && l.split(':')[0] !== path).slice(0, 12).map((l) => l.slice(0, 240));
}

function headsOf(files: { path: string; text: string; only?: string[] }[]): Record<string, string> {
  if (!files.length) return {};
  const done = spawnSync('python3', ['-I', new URL('../../tools/outline.py', import.meta.url).pathname], { input: JSON.stringify(files), encoding: 'utf8', maxBuffer: 1 << 26 });
  return done.status === 0 ? (JSON.parse(done.stdout) as Record<string, string>) : {}; // only a help: without it the try goes on
}
