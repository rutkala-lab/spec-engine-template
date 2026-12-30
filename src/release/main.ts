import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { reviewRelease, type Release, type Run } from './check.js';

const USAGE = 'usage: --repo <folder> --change <folder in the repo> --name <owner/repository> [--commit <commit that goes out, HEAD if not given>]';

/** Tests by the names that our products use. */
export const isTest = (file: string): boolean => /(^|\/)(tests?|__tests__|e2e|proof)\//.test(file) || /[._](test|spec)\.\w+$/.test(file) || /(^|\/)test_[^/]+\.py$/.test(file);

const WAITING = '.assembly/proof/';

/** What git knows about a release. Paths are as git writes them, also with letters outside ASCII. */
export function gitFacts(repo: string, change: string): Pick<Release, 'changed' | 'before' | 'testsChanged'> & { files(commit: string): string[] } {
  const git = (...a: string[]) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  const works = (...a: string[]) => {
    try {
      git(...a);
      return true;
    } catch {
      return false;
    }
  };
  // The branch of a merged pull request is gone, but GitHub still hands out its commit.
  const here = (commit: string) => works('cat-file', '-e', `${commit}^{commit}`) || (works('fetch', '-q', 'origin', commit) && works('cat-file', '-e', `${commit}^{commit}`));
  const tree = (commit: string) => new Map(git('ls-tree', '-r', '-z', commit).split('\0').filter(Boolean).map((l) => {
    const [about, path] = l.split('\t') as [string, string];
    return [path, about.split(' ')[2]!] as const;
  }));
  return {
    files: (commit) => [...tree(commit).keys()].filter((f) => !f.startsWith(`${change}/`)),
    changed: (from, to) => (here(from) && here(to) ? git('diff', '--name-only', '--no-renames', '-z', from, to).split('\0').filter((f) => f && !f.startsWith(`${change}/`)) : undefined),
    before: (a, b) => here(a) && here(b) && works('merge-base', '--is-ancestor', a, b),
    testsChanged(from, to) {
      const [old, now] = [tree(from), tree(to)];
      const blobs = new Set(now.values());
      const lines = (commit: string, file: string) => git('show', `${commit}:${file}`).split('\n').map((l) => l.trim()).filter(Boolean);
      // A check that waited for its issue goes to its place when the issue lands; lists of steps are added to theirs.
      const landed = (file: string) => {
        const place = file.startsWith(WAITING) ? file.slice(WAITING.length).replace(/\.lines\.[A-Z]+-\d+$|\.[A-Z]+-\d+$/, '') : undefined;
        if (!place || !now.has(place)) return false;
        const there = new Set(lines(to, place));
        return lines(from, file).every((l) => there.has(l));
      };
      const lost = (file: string) => /^(-|[1-9]\d*)$/.test(git('diff', '--numstat', '--no-renames', from, to, '--', `:(literal)${file}`).split('\t')[1] ?? '0');
      return [...old].filter(([f, blob]) => isTest(f) && !(f.startsWith(WAITING) && /\.patch(\.|$)/.test(f)) && now.get(f) !== blob)
        .filter(([f, blob]) => (now.has(f) ? lost(f) : !blobs.has(blob) && !landed(f))).map(([f]) => f);
    },
  };
}

async function askGitHub(repo: string, id: string): Promise<Run | undefined> {
  const token = process.env['GITHUB_TOKEN'];
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/runs/${id}`, { headers: { 'user-agent': 'release-check', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const run = (await res.json()) as { head_sha: string; conclusion: string | null };
  return { repo, commit: run.head_sha, passed: run.conclusion === 'success' };
}

export async function main(args: string[], run: Release['run'] = askGitHub): Promise<number> {
  const { values: v } = parseArgs({ args, options: { repo: { type: 'string', default: '.' }, change: { type: 'string' }, name: { type: 'string' }, commit: { type: 'string', default: 'HEAD' } } });
  const change = v.change?.replace(/^\.\//, '').replace(/\/+$/, '');
  if (!change || !v.name) {
    console.error(USAGE);
    return 2;
  }
  const commit = execFileSync('git', ['-C', v.repo, 'rev-parse', '--verify', `${v.commit}^{commit}`], { encoding: 'utf8' }).trim();
  const facts = gitFacts(v.repo, change);
  const read = (f: string) => (existsSync(join(v.repo, change, f)) ? readFileSync(join(v.repo, change, f), 'utf8') : undefined);
  const { faults, told } = await reviewRelease({ ...facts, files: facts.files(commit), read, commit, repo: v.name, run });
  if (told.length) console.log(`For the report to the owner, changed pass conditions:\n${told.map((t) => `- ${t}`).join('\n')}`);
  for (const f of faults) console.log(f);
  console.log(faults.length ? `${faults.length} faults: ${commit} is not released` : `${commit} may be released`);
  return faults.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = await main(process.argv.slice(2));
