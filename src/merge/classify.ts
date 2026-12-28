import type { Config } from '../config.js';
import { changeOf, waitsFor } from '../review/proof.js';

export interface FileChange {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  oldPath?: string;
  /** renamed, and not one character changed */
  exact?: boolean;
  /** what the file holds after the change, or held before it was deleted */
  blob?: string;
}

/** A waiting check that replaces the same check of an earlier issue is a move too: the text on the main branch is the architect's, not one character changed. */
export function joinChecks(changes: FileChange[]): FileChange[] {
  const gone = changes.filter((c) => c.status === 'deleted' && c.blob);
  const from = new Map(changes.filter((c) => c.status === 'modified' && c.blob).flatMap((c) => gone.filter((g) => g.blob === c.blob && waitsFor(g.path, c.path)).slice(0, 1).map((g): [string, string] => [c.path, g.path])));
  const used = new Set(from.values());
  return changes.filter((c) => !used.has(c.path)).map((c) => (from.has(c.path) ? { ...c, status: 'renamed', exact: true, oldPath: from.get(c.path)! } : c));
}

/** The architect's text of a document or lines of a list of steps: what waited is gone, because it stands in the file now. */
const textsOf = (changes: FileChange[]): FileChange[] => changes.filter((c) => changeOf(c.path) && c.status !== 'deleted' && changes.some((d) => d.status === 'deleted' && waitsFor(d.path, changeOf(c.path)!)));

/**
 * A waiting file that is gone because its part is done: the patch of a document that changed, or the check of an earlier
 * issue that the check of a later one of the same group replaced.
 */
export const isSpent = (c: FileChange, changes: FileChange[]): boolean =>
  c.status === 'deleted' && changes.some((o) => o.status !== 'deleted' && ((changeOf(o.path) && waitsFor(c.path, changeOf(o.path)!)) || (o.status === 'renamed' && o.exact === true && !!o.oldPath && waitsFor(o.oldPath, o.path) && waitsFor(c.path, o.path))));

/** Git calls it a rename when a new list of steps, or a new document, is little more than what waited for it. */
export const isFirstOf = (c: FileChange): boolean => c.status === 'renamed' && !!c.oldPath && !!changeOf(c.path) && waitsFor(c.oldPath, changeOf(c.path)!);

export interface PackageJson { before?: string; after?: string }

export interface Classification { sensitive: boolean; reasons: string[] }

/** `*` matches within a folder, `**` across folders; a trailing `/` means everything below. */
export function matches(path: string, pattern: string): boolean {
  const source = (pattern.endsWith('/') ? `${pattern}**` : pattern)
    .replace(/[.+^${}()|[\]\\?]/g, '\\$&')
    .replace(/\*\*\/|\*\*|\*/g, (m) => (m === '**/' ? '(?:.*/)?' : m === '**' ? '.*' : '[^/]*'));
  return new RegExp(`^${source}$`, 'i').test(path);
}

const RULES: [string, string[]][] = [
  ['rules or workflows', ['.github/', '.assembly/', '.spec-engine/', '**/AGENTS.md', '**/CLAUDE.md', '**/LIFECYCLE.md', '**/design.json', 'agents.json', 'repos.json']],
  ['secrets', ['**/.env*', '**/.dev.vars*']],
  ['test settings', ['**/playwright.config.*', '**/vitest.config.*', '**/vitest.workspace.*', '**/vite.config.*', '**/jest.config.*', '**/tsconfig*.json']],
  ['release settings', ['**/wrangler.toml', '**/wrangler.json', '**/wrangler.jsonc', '**/.npmrc']],
];

const TEST_FILES = ['**/*.test.*', '**/*.spec.*', '**/tests/', '**/test/', '**/e2e/', '**/__tests__/', '**/__snapshots__/', 'checks/', '**/proof/'];

const PACKAGE_KEYS = ['scripts', 'jest', 'vitest'];

function packageSettingsChanged(pkg: PackageJson | undefined): boolean {
  if (pkg?.before === undefined || pkg.after === undefined) return true;
  try {
    const before = JSON.parse(pkg.before) as Record<string, unknown>;
    const after = JSON.parse(pkg.after) as Record<string, unknown>;
    return PACKAGE_KEYS.some((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  } catch {
    return true;
  }
}

/** Fails closed: when something cannot be judged, the owner decides. */
export function classify(changes: FileChange[], config: Config, packages: Record<string, PackageJson> = {}): Classification {
  const reasons = new Set<string>();
  const texts = textsOf(changes);
  for (const c of changes) {
    if (texts.includes(c) || isSpent(c, changes)) continue;
    // The architect's check of this ticket moves from its waiting place to its own; nobody changed it.
    if (isFirstOf(c) || (c.status === 'renamed' && c.exact && c.oldPath && waitsFor(c.oldPath, c.path))) continue;
    for (const path of c.oldPath ? [c.path, c.oldPath] : [c.path]) {
      const add = (why: string) => reasons.add(`${why}: ${path}`);
      for (const [why, patterns] of RULES) if (patterns.some((p) => matches(path, p))) add(why);
      if (config.releaseFiles.some((p) => matches(path, p))) add('release settings');
      if (config.dataPaths.some((p) => matches(path, p))) add('stored data format');
      if (c.status !== 'added' && [...TEST_FILES, ...config.testPaths].some((p) => matches(path, p))) add('existing test');
      if (matches(path, '**/package.json') && packageSettingsChanged(packages[path])) add('package scripts or test settings');
    }
  }
  return { sensitive: reasons.size > 0, reasons: [...reasons] };
}
