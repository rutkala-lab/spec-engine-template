import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { HttpError, type Call } from '../src/github.js';
import { fakeGitHub, issue } from './helpers.js';

interface Pull { number: number; title: string; body: string; ref: string; login: string; open: boolean; merge?: string; reviews: { user: { login: string }; state: string; commit_id: string; body: string }[] }

/**
 * A GitHub that keeps its code in a real git repository, so that a whole run can be tried without a network: trees,
 * commits, pull requests, merges and check results behave like the real ones as far as the line uses them.
 */
export function fakeServer(files: Record<string, string>, tickets: { title: string; body: string; labels?: string[] }[]) {
  const folder = mkdtempSync(join(tmpdir(), 'server-'));
  const id = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.org', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.org' };
  // Every commit gets its own second, or two equal answers in one second would be the same commit.
  let second = 1_800_000_000;
  const run = (args: string[], input?: string, env: Record<string, string> = {}) => execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8', env: { ...process.env, ...id, GIT_COMMITTER_DATE: `${second++} +0000`, ...env }, ...(input === undefined ? {} : { input }) });
  const git = (...args: string[]) => run(args).trim();
  git('init', '-qb', 'main');
  git('config', 'uploadpack.allowAnySHA1InWant', 'true');
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  git('add', '-A');
  git('commit', '-qm', 'start');

  const github = fakeGitHub(tickets.map((t, i) => issue({ number: i + 1, title: t.title, body: t.body, labels: t.labels ?? ['line:inbox'], author: 'line[bot]' })));
  const pulls: Pull[] = [];
  const starts: string[] = [];
  /** by commit: the steps of the line's test job, and the product's own check */
  const steps = new Map<string, { name: string; conclusion: string }[]>();
  const checks = new Map<string, string>();
  const lineTests = new Map<string, string>();
  const logs: string[] = [];
  const reruns: string[] = [];
  /** workflows of the product that the line started and waited for, and which of them fail */
  const flows: string[] = [];
  /** what the page of releases shows */
  const releases: { draft: boolean; tag_name: string }[] = [];
  const flowRed = { is: (_: string): boolean => false };
  const attempt = { n: 1 };
  /** by commit: the number of the product's own check, a new one after every repeat; and what is to be asked again */
  const checkIds = new Map<string, number>();
  const repeat = new Set<string>();
  const sha = (ref: string) => git('rev-parse', ref);
  const closes = (message: string) => [...message.matchAll(/Closes #(\d+)/g)].forEach((m) => void github.gh.close(Number(m[1])));
  let made = 0;

  // Like GitHub: a file that only moved is one entry with no changed line.
  const filesOf = (from: string, to: string) => git('diff', '--name-status', '-M100%', from, to).split('\n').filter(Boolean).map((l) => {
    const [kind = '', path, moved] = l.split('\t');
    if (kind.startsWith('R')) return { filename: moved!, previous_filename: path, status: 'renamed', changes: 0 };
    return { filename: path!, status: kind === 'A' ? 'added' : kind === 'D' ? 'removed' : 'modified', changes: 1 };
  });
  const show = (p: Pull) => ({
    number: p.number, title: p.title, html_url: `https://example.org/pull/${p.number}`, user: { login: p.login }, draft: false, labels: [], mergeable: true,
    head: { sha: p.merge ? '' : sha(p.ref), ref: p.ref, repo: { full_name: 'o/r' } }, base: { repo: { full_name: 'o/r' } }, merged_at: p.merge ? '2027-01-01' : null, merge_commit_sha: p.merge,
  });

  const answer = (method: string, path: string, body: any): unknown => {
    const [where = '', query = ''] = path.split('?');
    const p = where.split('/').slice(1).map(decodeURIComponent);
    const q = new URLSearchParams(query);
    if (method === 'GET' && where === '/git/ref/heads/main') return { object: { sha: sha('main') } };
    if (method === 'GET' && where.startsWith('/git/trees/')) return { truncated: false, tree: git('ls-tree', '-r', p[2]!).split('\n').map((l) => { const [mode, type, s, ...name] = l.split(/\s/); return { mode, type, sha: s, path: name.join(' ') }; }) };
    if (method === 'GET' && p[0] === 'contents') {
      const found = git('ls-tree', q.get('ref')!, p.slice(1).join('/')).split(/\s/)[2];
      if (!found) throw new HttpError(404, 'not found');
      return { sha: found };
    }
    if (method === 'GET' && where.startsWith('/git/blobs/')) return { content: Buffer.from(run(['cat-file', 'blob', p[2]!])).toString('base64') };
    if (where === '/git/trees') {
      const env = { GIT_INDEX_FILE: join(folder, '.git', `index-${made++}`) };
      run(['read-tree', body.base_tree], undefined, env);
      for (const e of body.tree) {
        if (e.sha === null) run(['update-index', '--force-remove', e.path], undefined, env);
        else run(['update-index', '--add', '--cacheinfo', `${e.mode},${e.sha ?? run(['hash-object', '-w', '--stdin'], e.content).trim()},${e.path}`], undefined, env);
      }
      return { sha: run(['write-tree'], undefined, env).trim() };
    }
    if (method === 'GET' && where.startsWith('/git/commits/')) return { tree: { sha: sha(`${p[2]}^{tree}`) }, message: git('log', '-1', '--format=%B', p[2]!), parents: git('log', '-1', '--format=%P', p[2]!).split(' ').map((x) => ({ sha: x })) };
    if (where === '/git/commits') return { sha: git('commit-tree', body.tree, ...body.parents.flatMap((x: string) => ['-p', x]), '-m', body.message) };
    if (method === 'PATCH' && where.startsWith('/git/refs/heads/')) {
      const ref = p.slice(1).join('/');
      if (!git('for-each-ref', ref)) throw new HttpError(422, 'no such reference');
      git('update-ref', ref, body.sha);
      return {};
    }
    if (where === '/git/refs') return void git('update-ref', body.ref, body.sha);
    if (method === 'GET' && where === '/pulls') {
      const ref = q.get('head')?.split(':')[1];
      return Number(q.get('page') ?? 1) > 1 ? [] : pulls.filter((x) => x.open === (q.get('state') === 'open') && (!ref || x.ref === ref)).map(show);
    }
    if (method === 'POST' && where === '/pulls') {
      pulls.push({ number: 100 + pulls.length, title: body.title, body: body.body ?? '', ref: body.head, login: 'line[bot]', open: true, reviews: [] });
      return show(pulls.at(-1)!);
    }
    const pull = pulls.find((x) => p[0] === 'pulls' && x.number === Number(p[1]));
    if (pull && p[2] === 'files') return filesOf(git('merge-base', 'main', pull.ref), sha(pull.ref)); // like GitHub: only what the branch changed
    if (pull && p[2] === 'reviews') return pull.reviews;
    if (pull && p[2] === 'merge') {
      if (body.sha !== sha(pull.ref)) throw new HttpError(409, 'the head moved');
      const message = `${body.commit_title}\n\n${git('log', '-1', '--format=%B', pull.ref)}`;
      const merge = git('commit-tree', git('merge-tree', '--write-tree', 'main', pull.ref), '-p', sha('main'), '-m', message);
      git('update-ref', 'refs/heads/main', merge);
      Object.assign(pull, { open: false, merge });
      closes(`${message}\n${pull.body}`);
      return { sha: merge };
    }
    if (pull && method === 'PATCH') return void Object.assign(pull, { open: body.state !== 'closed' });
    if (pull && p[2] === 'update-branch') {
      const tree = git('merge-tree', '--write-tree', sha(pull.ref), 'main');
      return void git('update-ref', `refs/heads/${pull.ref}`, git('commit-tree', tree, '-p', sha(pull.ref), '-p', 'main', '-m', `Merge branch 'main' into ${pull.ref}`));
    }
    if (pull) return show(pull);
    if (p[0] === 'compare') return { behind_by: Number(git('rev-list', '--count', `${p[1]!.split('...')[1]}..main`)) };
    if (p[0] === 'commits' && p[2] === 'check-runs') return { check_runs: checks.has(p[1]!) ? [{ id: checkIds.get(p[1]!) ?? 5, name: 'check', status: 'completed', conclusion: checks.get(p[1]!), app: { slug: 'github-actions' } }, ...(lineTests.has(p[1]!) ? [{ id: 6, name: 'line / tests', status: 'completed', conclusion: lineTests.get(p[1]!), app: { slug: 'github-actions' } }] : [])] : [] };
    if (p[0] === 'commits') return { sha: p[1], parents: [{ sha: sha(`${p[1]}^`) }], files: filesOf(`${p[1]}^`, p[1]!) };
    if (/^\/actions\/runs\/9\d{3}/.test(where)) {
      const red = flowRed.is(flows[Number(p[2]) - 9001]!);
      return p[3] ? { jobs: [{ id: 8, conclusion: red ? 'failure' : 'success' }] } : { status: 'completed', conclusion: red ? 'failure' : 'success', html_url: `https://example.org/${p[2]}` };
    }
    if (method === 'GET' && where === '') return { has_pages: false };
    if (where === '/releases') return releases;
    if (where === '/actions/workflows/build.yml') return { state: 'active' };
    if (where === '/actions/runs') {
      const found = steps.get(q.get('head_sha')!);
      return { workflow_runs: found ? [{ id: 7, name: 'line', path: '.github/workflows/line.yml', status: 'completed', run_attempt: attempt.n, head: q.get('head_sha') }] : [] };
    }
    if (/^\/actions\/runs\/\d+\/jobs$/.test(where)) {
      const found = [...steps.values()].at(-1)!;
      return { jobs: [{ id: 6, name: 'line / tests', conclusion: found.some((s) => s.conclusion === 'failure') || found.every((s) => s.conclusion === 'skipped') ? 'failure' : 'success', steps: found }] };
    }
    if (where.endsWith('/rerun-failed-jobs')) {
      reruns.push(where);
      const of = [...checkIds].find(([, id]) => id === Number(p[2]) - 700_000)?.[0];
      if (of) repeat.add(of);
      return undefined;
    }
    if (/^\/actions\/jobs\/\d+$/.test(where)) return { run_id: 700_000 + Number(p[2]) };
    if (/^\/actions\/jobs\/\d+\/logs$/.test(where)) return logs.at(-1) ?? '';
    if (where.endsWith('/dispatches') && body.return_run_details) {
      flows.push(`${where.split('/')[3]} ${Object.values(body.inputs).join(' ')}`);
      return { workflow_run_id: 9000 + flows.length };
    }
    if (where.endsWith('/dispatches')) return void starts.push(body.inputs.ticket);
    if (/^\/issues\/\d+\/labels/.test(where)) return {};
    throw new Error(`the pretend GitHub does not know ${method} ${path}`);
  };
  const call: Call = async <T>(method: string, path: string, body?: unknown): Promise<T> => answer(method, path, body) as T;
  return { ...github, call, folder, git, pulls, starts, steps, checks, lineTests, logs, reruns, flows, releases, flowRed, attempt, checkIds, repeat, sha };
}
