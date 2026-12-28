import { posix } from 'node:path';
import { moduleOf, type Design } from '../design.js';

export interface Finding { file: string; rule: string; message: string; line?: number; /** the line itself: an old line with an old fault is not the one that is new */ text?: string }

export const BORDER = 'module-boundary';
const TS_ENDINGS = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js'];

function python(file: string, text: string): string[][] {
  const at = (module: string): string => {
    const dots = /^\.*/.exec(module)![0].length;
    const rest = module.slice(dots).replaceAll('.', '/');
    if (!dots) return rest;
    let folder = posix.dirname(file);
    for (let i = 1; i < dots; i++) folder = posix.dirname(folder);
    return posix.join(folder, rest);
  };
  const paths = (p: string) => [`${p}.py`, `${p}/__init__.py`];
  const found: string[][] = [];
  for (const m of text.matchAll(/^[ \t]*from[ \t]+([.\w]+)[ \t]+import[ \t]+(\([^)]*\)|[^\n#]+)/gm)) {
    const names = m[2]!.replace(/#.*$/gm, '').replace(/[()]/g, '').split(',').map((n) => n.trim().split(/\s+/)[0]!).filter(Boolean);
    for (const name of names) found.push([...paths(posix.join(at(m[1]!), name)), ...paths(at(m[1]!))]);
  }
  for (const m of text.matchAll(/^[ \t]*import[ \t]+([^\n#]+)/gm)) {
    for (const name of m[1]!.split(',')) found.push(paths(at(name.trim().split(/\s+/)[0]!)));
  }
  return found;
}

function typescript(file: string, text: string): string[][] {
  return [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'](\.[^"']*)["']/g)].map((m) => {
    const path = posix.join(posix.dirname(file), m[1]!);
    return [...TS_ENDINGS.map((e) => path + e), ...TS_ENDINGS.map((e) => path.replace(/\.jsx?$/, '') + e)];
  });
}

type Read = (file: string) => string | undefined;

/** `model-paths: ["a", "b"]`, or the same as a list of `- a` lines. */
function yamlList(text: string, key: string): string[] | undefined {
  const m = new RegExp(`^${key}:[ \\t]*(?:\\[([^\\]]*)\\]|((?:\\r?\\n[ \\t]*-[^\\n]*)+))`, 'm').exec(text);
  return (m?.[1]?.split(',') ?? m?.[2]?.split('\n').map((l) => l.replace(/^[ \t]*-/, '')))
    ?.map((x) => x.replace(/#.*/, '').replace(/["']/g, '').trim().replace(/\/+$/, '')).filter(Boolean);
}

/** Where dbt looks for what `ref()` names: the model, seed and snapshot folders of the nearest project above the file. */
function refFolders(file: string, files: Set<string>, read: Read): string[] | undefined {
  for (let folder = posix.dirname(file); ; folder = posix.dirname(folder)) {
    const project = posix.join(folder, 'dbt_project.yml');
    if (files.has(project)) {
      const text = read(project) ?? '';
      return (['model', 'seed', 'snapshot'] as const).flatMap((k) => yamlList(text, `${k}-paths`) ?? [`${k}s`]).map((p) => posix.join(folder, p));
    }
    if (folder === '.' || folder === '/') return undefined;
  }
}

/** Files of the repository this file reads: Python and TypeScript imports, and `ref()` in dbt models. Packages are left out. */
export function importsOf(file: string, text: string, files: Set<string>, read: Read = () => undefined): string[] {
  let candidates: string[][] = [];
  if (file.endsWith('.py')) candidates = python(file, text);
  else if (/\.[jt]sx?$/.test(file)) candidates = typescript(file, text);
  else if (file.endsWith('.sql')) {
    const names = new Set([...text.matchAll(/\bref\(\s*(?:["'][^"']+["']\s*,\s*)?["']([^"']+)["']/g)].map((m) => m[1]!));
    const folders = refFolders(file, files, read);
    candidates = [...files].filter((f) => (!folders || folders.some((d) => d === '.' || f.startsWith(`${d}/`))) && /\.(sql|py|csv)$/.test(f) && names.has(posix.basename(f).replace(/\.\w+$/, ''))).map((f) => [f]);
  }
  return [...new Set(candidates.map((c) => c.find((f) => files.has(f))).filter((f) => f !== undefined))];
}

/** An import into another module that the design does not allow. */
export function boundaryFindings(design: Design, file: string, text: string, files: Set<string>, read?: Read): Finding[] {
  const from = design.modules.find((m) => m.name === moduleOf(design, file));
  if (!from) return [];
  return importsOf(file, text, files, read).flatMap((target) => {
    const to = moduleOf(design, target);
    if (!to || to === from.name || from.mayImport.includes(to)) return [];
    return [{ file, rule: BORDER, message: `${from.name} may not import ${to}: ${target}` }];
  });
}
