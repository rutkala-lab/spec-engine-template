import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { git } from '../product.js';
import { refused, PublishError, type Change } from '../publish.js';
import { changeOf, isSteps, joinSteps, waitingOf, waitsFor } from '../review/proof.js';

/**
 * The branch of the run (design, L-31): the main branch and on top of it one commit for every issue that is written,
 * passed its tests and is not live yet. A round builds on it, and what goes live leaves it. Git holds the whole state,
 * so a run that broke goes on where it stopped.
 */
export const BUILD = 'line/build';
const ID = /^Line-Issue: (\d+)$/m;
// Moves are never guessed: the waiting checks of different issues look alike, and git would mix them up.
export const AS = ['-c', 'user.name=assembly-line', '-c', 'user.email=line@users.noreply.github.com', '-c', 'core.hooksPath=/dev/null', '-c', 'merge.renames=false', '-c', 'merge.directoryRenames=false'];

export interface Written { issue: number; commit: string; files: string[]; /** it passed the tests together with all that stood there before it */ together?: boolean }

export const has = (repo: string, ref: string): boolean => {
  try {
    git(repo, 'rev-parse', '-q', '--verify', `${ref}^{commit}`);
    return true;
  } catch {
    return false;
  }
};

export function fetchAll(repo: string): void {
  git(repo, 'fetch', '-q', '--prune', 'origin', '+refs/heads/*:refs/remotes/origin/*');
}

/** The commits of the run that are not on the main branch, oldest first. */
export function writtenOn(repo: string, on = `origin/${BUILD}`): Written[] {
  if (!has(repo, on)) return [];
  return git(repo, 'rev-list', '--reverse', `origin/main..${on}`).split('\n').filter(Boolean).flatMap((commit) => {
    const text = git(repo, 'log', '-1', '--format=%B', commit);
    const issue = ID.exec(text)?.[1];
    if (!issue) return [];
    return [{ commit, issue: Number(issue), together: /^Line-Together: yes$/m.test(text), files: git(repo, 'diff', '--name-only', '--no-renames', '-z', `${commit}^`, commit).split('\0').filter(Boolean) }];
  });
}

/** The architect corrected an answer of his after it was written, so what is written no longer counts. `place` holds his answer. */
export function replaced(repo: string, w: Written, place: string): boolean {
  const ready = /^Ready-Answer: ([0-9a-f]+)$/m.exec(git(repo, 'log', '-1', '--format=%B', w.commit))?.[1];
  if (ready) return has(repo, 'origin/main') && git(repo, 'ls-tree', 'origin/main', '--', place).split(/\s/)[2] !== ready;
  const at = (ref: string, path: string) => git(repo, 'ls-tree', '-r', '-z', ref, '--', path).split('\0').filter(Boolean).map((l) => l.split('\t') as [string, string]);
  return at('origin/main', `${place}/`).some(([blob, path]) => w.files.includes(path.slice(place.length + 1)) && at(w.commit, path.slice(place.length + 1))[0]?.[0] !== blob);
}

/**
 * The architect corrected a check on the main branch after an issue was written against it. The written issue takes the
 * corrected check, and the tests of its group ask it. False when anything else stands in the way. Without this the answer
 * was lost, and what was written on top of it stood on a broken product (29 Dec 2026).
 */
function corrected(repo: string, c: Written): boolean {
  for (const place of git(repo, 'diff', '--name-only', '--diff-filter=U', '-z').split('\0').filter(Boolean)) {
    const path = c.files.find((f) => waitsFor(place, f));
    const now = /^(\d+) ([0-9a-f]+) 2\t/m.exec(git(repo, 'ls-files', '-u', '--', place));
    if (!path || !now) return false;
    git(repo, 'update-index', '--force-remove', '--', place);
    git(repo, 'update-index', '--add', '--cacheinfo', `${now[1]},${now[2]},${path}`);
  }
  git(repo, ...AS, '-c', 'core.editor=true', 'cherry-pick', '--continue');
  git(repo, 'reset', '-q', '--hard');
  return true;
}

/** Puts these commits on top of another one. A commit that no longer fits is left out and named. */
export function replay(repo: string, onto: string, commits: Written[]): { head: string; left: Written[] } {
  git(repo, 'checkout', '-q', '-f', '--detach', onto);
  git(repo, 'clean', '-ffdqx');
  // Two issues may add a step to the same list; both lines stay.
  const attributes = resolve(repo, git(repo, 'rev-parse', '--git-path', 'info/attributes'));
  mkdirSync(dirname(attributes), { recursive: true });
  writeFileSync(attributes, 'steps.yaml merge=union\n');
  const left: Written[] = [];
  for (const c of commits) {
    try {
      git(repo, ...AS, 'cherry-pick', '--allow-empty', c.commit);
    } catch {
      if (corrected(repo, c)) continue;
      git(repo, 'cherry-pick', '--abort');
      left.push(c);
    }
  }
  return { head: git(repo, 'rev-parse', 'HEAD'), left };
}

/** Text of a commit of the run; GitHub reads the first line, the run reads the last. */
const message = (title: string, issue: number, together = false, ready?: string) => `${title}\n\nLine-Issue: ${issue}${together ? '\nLine-Together: yes' : ''}${ready ? `\nReady-Answer: ${ready}` : ''}`;

/** Writes the tested files of one issue as one commit on top of what is checked out. Nothing of them runs here. */
export function commitIssue(repo: string, c: Pick<Change, 'issue' | 'title' | 'ticket' | 'files' | 'proofs'> & { /** the folder of a ready answer whose files hold newer changes too, so they differ from it */ ready?: string; together?: boolean }): string {
  const faults = refused(c);
  if (faults.length) throw new PublishError(faults.join('; '));
  // Git itself writes the files, so a folder that is a link to another place cannot lead out of the product.
  for (const [path, text] of c.files) {
    const mode = /^(100755|100644) /.exec(git(repo, 'ls-files', '-s', '--', path))?.[1] ?? '100644';
    if (git(repo, 'ls-files', '-s', '--', path).startsWith('120000')) throw new PublishError(`the file is a link: ${path}`);
    const scratch = join(repo, '.git', 'line-text');
    mkdirSync(dirname(scratch), { recursive: true });
    writeFileSync(scratch, isSteps(path) && git(repo, 'ls-files', '--', path) ? joinSteps(git(repo, 'show', `:${path}`), text) : text);
    const blob = git(repo, 'hash-object', '-w', '--no-filters', scratch);
    rmSync(scratch);
    git(repo, 'update-index', '--add', '--cacheinfo', `${mode},${blob},${path}`);
  }
  const known = (path: string) => git(repo, 'ls-files', '--', path) !== '';
  for (const path of c.proofs) {
    const place = waitingOf(path, c.ticket.task, known);
    const waiting = /^(\d+) ([0-9a-f]+) /.exec(git(repo, 'ls-files', '-s', '--', place));
    if (!waiting) throw new PublishError(`the scenario check does not wait for it: ${path}`);
    git(repo, 'update-index', '--add', '--cacheinfo', `${waiting[1]},${waiting[2]},${path}`);
    git(repo, 'update-index', '--force-remove', '--', place);
  }
  for (const path of [...c.files.keys()].filter((p) => changeOf(p))) git(repo, 'rm', '-q', '--cached', '--ignore-unmatch', '--', waitingOf(changeOf(path)!, c.ticket.task, known));
  for (const path of c.ticket.remove) git(repo, 'rm', '-rq', '--cached', '--ignore-unmatch', '--', path);
  git(repo, ...AS, 'commit', '-q', '--allow-empty', '-m', message(c.title, c.issue, c.together, c.ready && git(repo, 'rev-parse', `HEAD:${c.ready}`)));
  git(repo, 'checkout', '-q', '-f', 'HEAD');
  git(repo, 'clean', '-ffdq');
  return git(repo, 'rev-parse', 'HEAD');
}

/** Branches without any change, by which the landing asks the product's own checks about the main branch. Not `line/`, so the line tests nothing there. */
export const TRIED = 'main-check/';

/** A push goes to branches and marks of the line only. */
export function push(repo: string, ref: string, commit: string): void {
  if (!/^refs\/(heads\/line|heads\/main-check|line)\/[\w./-]+$/.test(ref)) throw new PublishError(`not a branch of the line: ${ref}`);
  git(repo, 'push', '-q', '--force', 'origin', `${commit}:${ref}`);
  if (ref.startsWith('refs/heads/')) git(repo, 'update-ref', `refs/remotes/origin/${ref.slice(11)}`, commit);
}

export function drop(repo: string, branch: string): void {
  if (!branch.startsWith('line/') && !branch.startsWith(TRIED)) throw new PublishError(`not a branch of the line: ${branch}`);
  if (!has(repo, `origin/${branch}`)) return;
  try {
    git(repo, 'push', '-q', 'origin', `:refs/heads/${branch}`);
  } catch {
    // GitHub deletes a merged branch by itself in some repositories
  }
  git(repo, 'update-ref', '-d', `refs/remotes/origin/${branch}`);
}

/**
 * Changes the branch of the run. A round is written while an earlier one goes live, so two jobs change this branch: a push
 * counts only when nobody moved the branch meanwhile, else the change is made again on what stands there now.
 */
export function moveBuild<T extends { head: string }>(repo: string, change: () => T): T {
  const tip = () => (has(repo, `origin/${BUILD}`) ? git(repo, 'rev-parse', `origin/${BUILD}`) : '');
  for (let i = 0; ; i++) {
    fetchAll(repo);
    const before = tip();
    const done = change();
    try {
      git(repo, 'push', '-q', `--force-with-lease=refs/heads/${BUILD}:${before}`, 'origin', `${done.head}:refs/heads/${BUILD}`);
      git(repo, 'update-ref', `refs/remotes/origin/${BUILD}`, done.head);
      return done;
    } catch (e) {
      fetchAll(repo);
      if (i >= 9 || tip() === before) throw e;
    }
  }
}

/** Keeps these commits on the branch of the run, on top of the main branch. Those that no longer fit are named: they have to be written again. */
export const keep = (repo: string, stays: (w: Written) => boolean): Written[] => moveBuild(repo, () => replay(repo, 'origin/main', writtenOn(repo).filter(stays))).left;
