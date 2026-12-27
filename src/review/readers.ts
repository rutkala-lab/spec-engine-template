import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { inside } from '../design.js';
import { importsOf } from '../rules/boundaries.js';
import { isProof } from './proof.js';

/** Data files are too large to search, and a name in them is a value. */
const LARGEST = 1_000_000;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Relative links of a document: `[x](../team.md#a)`. */
const links = (file: string, text: string) =>
  file.endsWith('.md') ? [...text.matchAll(/\]\((?!\w+:)([^)#\s]+)/g)].map((m) => posix.join(posix.dirname(file), m[1]!)) : [];

/**
 * Which files name a file or folder: by its path, as a Python module, by an import, by `ref()`, or by a link.
 * The specifications and designs under `.spec-engine/` are left out: they tell the history on purpose. So is what waits
 * under `.assembly/`. A scenario check may search for a dead name, so in one only imports count; all checks run anyway.
 */
export function findReaders(removed: string, files: Map<string, string | undefined>): string[] {
  const all = new Set(files.keys());
  const gone = [...all].filter((f) => inside(f, removed));
  const modules = gone.filter((f) => f.endsWith('.py')).map((f) => f.replace(/(\/__init__)?\.py$/, '').replaceAll('/', '.')).filter((m) => m.includes('.'));
  const paths = [...new Set([removed, ...gone])].filter((p) => p.includes('/') || p.includes('.'));
  const names = [...paths, ...modules].map(escape);
  // A name without a slash or a dot, such as Makefile, is an ordinary word: only links and imports count for it.
  const named = names.length ? new RegExp(`(?<![\\w./-])(?:\\./)?(?:${names.join('|')})(?![\\w-]|\\.\\w)`) : undefined;
  const read = (f: string) => files.get(f);
  return [...files].filter(([f, text]) => {
    if (!text || inside(f, removed) || /^\.(spec-engine|assembly)\//.test(f)) return false;
    if (!isProof(f) && named?.test(text) || links(f, text).some((l) => inside(l, removed))) return true;
    // Resolving imports is slow, so only where the bare name stands in the text.
    return gone.some((g) => text.includes(posix.basename(g).replace(/\.\w+$/, ''))) && importsOf(f, text, all, read).some((t) => inside(t, removed));
  }).map(([f]) => f).sort();
}

export function readersOf(repo: string): (path: string) => string[] {
  let files: Map<string, string | undefined> | undefined;
  const load = () => new Map(execFileSync('git', ['-C', repo, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean).map((f): [string, string | undefined] => {
    try {
      const path = join(repo, f);
      return [f, statSync(path).size > LARGEST ? undefined : readFileSync(path, 'utf8')];
    } catch {
      return [f, undefined]; // a link to nowhere, or a submodule
    }
  }));
  return (path) => findReaders(path, (files ??= load()));
}
