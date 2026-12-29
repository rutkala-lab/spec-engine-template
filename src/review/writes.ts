import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Files of the product: those Git knows and new ones it does not ignore. Undefined outside a repository. */
function filesOf(folder: string): string[] | undefined {
  const done = spawnSync('git', ['-C', folder, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  return done.status === 0 ? done.stdout.split('\0').filter(Boolean) : undefined;
}

const stamp = (path: string): string => {
  const s = statSync(path, { bigint: true, throwIfNoEntry: false });
  return s ? `${s.mtimeNs} ${s.size}` : 'gone';
};

/**
 * What a check writes into the product while it runs (C-05). Another check may read that folder at the same moment. A file
 * that is made and taken away again leaves no file, but the time of its folder changes. What Git ignores does not count.
 * Call it before the run; the result says what changed since.
 */
export function watchWrites(folder: string): () => string[] {
  const before = filesOf(folder);
  if (!before) return () => [];
  const folders = [...new Set(before.flatMap((f) => { const all: string[] = []; for (let d = dirname(f); ; d = dirname(d)) { all.push(d); if (d === '.') return all; } }))];
  const files = new Map(before.map((f) => [f, stamp(join(folder, f))]));
  const names = (d: string) => { try { return readdirSync(join(folder, d)).sort().join('\0'); } catch { return ''; } };
  const places = new Map(folders.map((d) => [d, { time: stamp(join(folder, d)), names: names(d) }]));
  return () => {
    const after = new Set(filesOf(folder));
    const changed = [...files].filter(([f, was]) => stamp(join(folder, f)) !== was).map(([f]) => f);
    const added = [...after].filter((f) => !files.has(f));
    const named = [...changed, ...added];
    // The names are the same and the time is not: something came and went. A new name that is not listed is ignored by Git.
    const passed = [...places].filter(([d, was]) => stamp(join(folder, d)) !== was.time && names(d) === was.names && !named.some((f) => dirname(f) === d)).map(([d]) => `a file for a moment in ${d === '.' ? 'the main folder' : d}`);
    return [...named, ...passed].sort();
  };
}
