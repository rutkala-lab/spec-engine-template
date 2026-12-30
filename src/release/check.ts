import { readBy } from '../review/owner-check.js';
import { ownerFault } from '../review/research.js';

/**
 * What has to be proven before a release (LIFECYCLE.md, step 5). `always`: no product goes without it.
 * `run`: a script decides it, so its proof is a run on GitHub.
 */
export const TYPES = [
  { name: 'rules', what: 'style, types, keys, licences and personal data', always: true, run: true },
  { name: 'unit', what: 'the parts alone', always: false, run: true },
  { name: 'scenarios', what: 'every scenario of the closed backlog', always: true, run: true },
  { name: 'together', what: 'the whole product, its main ways from start to end', always: false, run: false },
  { name: 'data', what: 'data stored by the version before is still there and right after the update', always: false, run: false },
  { name: 'access', what: 'accessibility', always: false, run: false },
  { name: 'speed', what: 'the limits of the specification for speed, size and load', always: false, run: false },
  { name: 'real', what: 'the product as users get it, in the real environment: address, device, accounts, hardware, real data', always: true, run: false },
  { name: 'undo', what: 'the way back', always: true, run: false },
  { name: 'users', what: 'the test users find nothing open', always: true, run: false },
  { name: 'owner', what: 'a second session finds no point of the owner unmet', always: true, run: false },
] as const;

/** The chapters of OWASP ASVS 5.0, https://github.com/OWASP/ASVS/tree/master/5.0/en */
export const AREAS = ['Encoding and Sanitization', 'Validation and Business Logic', 'Web Frontend Security', 'API and Web Service', 'File Handling', 'Authentication', 'Session Management', 'Authorization', 'Self-contained Tokens', 'OAuth and OIDC', 'Cryptography', 'Secure Communication', 'Configuration', 'Data Protection', 'Secure Coding and Architecture', 'Security Logging and Error Handling', 'WebRTC'].map((name, i) => ({ id: `V${i + 1}`, name }));

export interface Run { repo: string; commit: string; passed: boolean }
export interface Release {
  /** a file of the change folder */
  read(file: string): string | undefined;
  /** the commit that goes out, and the repository it is in (owner/name) */
  commit: string;
  repo: string;
  /** files outside the change folder that differ between two commits; undefined when one of them is not here */
  changed(from: string, to: string): string[] | undefined;
  /** is `a` before `b` in the history */
  before(a: string, b: string): boolean;
  /** every tracked file of the commit that goes out, without the change folder */
  files: string[];
  /** test files that lost or changed something between two commits */
  testsChanged(from: string, to: string): string[];
  /** a run on GitHub; undefined when GitHub does not show it */
  run(repo: string, id: string): Promise<Run | undefined>;
}

const linesOf = (text: string) => text.replace(/<!--[\s\S]*?-->/g, '').split('\n').map((l) => l.trimEnd());
const some = (list: string[], n = 10) => `${list.slice(0, n).join(', ')}${list.length > n ? ` and ${list.length - n} more` : ''}`;
const head = (lines: string[], name: string) => lines.flatMap((l) => (l.startsWith(`${name}: `) ? [l.slice(name.length + 2).trim()] : []))[0];
const inside = (path: string, file: string) => file === path || file.startsWith(`${path.replace(/\/+$/, '')}/`);

/** A proof counts for the commit that goes out when nothing but the change folder differs between the two. */
function stale(r: Release, what: string, commit: string | undefined): string[] {
  if (!commit || !/^[0-9a-f]{40}$/.test(commit)) return [`${what} names no full commit`];
  const files = r.changed(commit, r.commit);
  if (!files) return [`${what}: the commit ${commit} is not in this repository`];
  return files.length ? [`${what} is about ${commit.slice(0, 7)}, and since then ${files.length} files changed: ${some(files, 5)}. Prove it again`] : [];
}

/**
 * `release-check.md`: Release, Commit and Since, then one line for each of TYPES.
 * - scenarios | passed | <link to the run> | what ran and where
 * - data | does not apply | why
 */
async function reviewTypes(r: Release): Promise<string[]> {
  const text = r.read('release-check.md');
  if (!text?.trim()) return ['release-check.md is missing: every type of test with its proof'];
  const lines = linesOf(text);
  const faults = [...(head(lines, 'Release') ? [] : ['release-check.md does not name the release (Release: <name>)']), ...stale(r, 'release-check.md', head(lines, 'Commit'))];
  const seen = new Set<string>();
  for (const row of lines.filter((l) => l.startsWith('- '))) {
    const m = /^- (\S+) \| (?:(passed|failed) \| (\S+) \| \S.*|(does not apply) \| \S.*)$/.exec(row);
    const type = TYPES.find((t) => t.name === m?.[1]);
    if (!m || !type) {
      faults.push(`bad line in release-check.md (it needs a type of test, passed with proof and what ran, or does not apply with the reason): ${row}`);
      continue;
    }
    const { name } = type;
    if (seen.has(name)) faults.push(`${name} stands twice in release-check.md`);
    seen.add(name);
    if (m[4]) {
      if (type.always) faults.push(`${name}: no product goes out without it (${type.what})`);
      continue;
    }
    if (m[2] === 'failed') faults.push(`${name}: failed`);
    const proof = m[3]!;
    const run = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)/.exec(proof);
    if (run) {
      const there = run[1]!.toLowerCase() === r.repo.toLowerCase() ? await r.run(run[1]!, run[2]!) : undefined;
      if (!there) faults.push(`${name}: GitHub shows no such run of ${r.repo}: ${proof}`);
      else faults.push(...(there.passed ? [] : [`${name}: the run did not pass: ${proof}`]), ...stale(r, `the run of ${name}`, there.commit));
    } else if (type.run) faults.push(`${name}: a script decides it, so its proof is a run on GitHub, not ${proof}`);
    else if (!/^https:\/\/\S/.test(proof) && r.read(proof) === undefined) faults.push(`${name}: no such proof: ${proof}`);
  }
  for (const t of TYPES) if (!seen.has(t.name)) faults.push(`${t.name} is not in release-check.md (${t.what})`);
  return faults;
}

/**
 * `security-check.md`: a session that did not build the product reads its code. Commit, Built by and Read by, then
 * - V8 | clean | what was read and tried        - V9, V17 | does not apply | why
 * - V5 | S-1, S-2 | what was read and tried
 * and one line for each finding: `- S-1 | high | src/a.ts:12 | what is wrong | fixed: how`, or `open: why` for a low one.
 */
function reviewSecurity(r: Release): string[] {
  const text = r.read('security-check.md');
  if (!text?.trim()) return ['security-check.md is missing: a second session, which did not build the product, reviews the code for security'];
  const lines = linesOf(text);
  const writer = head(lines, 'Built by');
  const faults = [...stale(r, 'security-check.md', head(lines, 'Commit')), ...(writer ? [] : ['security-check.md does not say who built the product (Built by: <link to the session>)']), ...readBy('security-check.md', lines, writer, 'built the product')];
  const [areas, named, found] = [new Set<string>(), new Set<string>(), new Set<string>()];
  for (const row of lines.filter((l) => l.startsWith('- '))) {
    const area = /^- (V\d+(?:, *V\d+)*) \| (clean|does not apply|S-\d+(?:, *S-\d+)*) \| \S.*$/.exec(row);
    const finding = /^- (S-\d+) \| (high|medium|low) \| [^|]*\S[^|]* \| [^|]*\S[^|]* \| (fixed|open): \S.*$/.exec(row);
    if (area) {
      for (const a of area[1]!.split(',').map((x) => x.trim())) {
        if (areas.has(a)) faults.push(`security-check.md names ${a} twice`);
        areas.add(a);
      }
      if (area[2]!.startsWith('S-')) for (const s of area[2]!.split(',')) named.add(s.trim());
    } else if (finding) {
      const [, id, weight, end] = finding as unknown as [string, string, string, string];
      if (found.has(id)) faults.push(`security-check.md holds ${id} twice`);
      found.add(id);
      if (end === 'open' && weight !== 'low') faults.push(`${id}: a security finding that is ${weight} is still open`);
    } else faults.push(`bad line in security-check.md (the form is in templates/security-check.md): ${row}`);
  }
  const left = AREAS.filter((a) => !areas.has(a.id));
  if (left.length) faults.push(`${left.length} areas are not in security-check.md: ${left.map((a) => `${a.id} ${a.name}`).join(', ')}`);
  for (const a of areas) if (!AREAS.some((x) => x.id === a)) faults.push(`security-check.md names an area that does not exist: ${a}`);
  for (const s of named) if (!found.has(s)) faults.push(`${s} has no line of its own in security-check.md`);
  for (const s of found) if (!named.has(s)) faults.push(`${s} belongs to no area in security-check.md`);
  return faults;
}

/** Documents a reader opens. Folders that begin with a dot belong to tools. */
const isText = (file: string) => /\.(md|mdx|rst|adoc)$/i.test(file) && !/(^|\/)\./.test(file);

/**
 * `text-check.md`: a session that did not write the texts tries each statement on the finished product.
 * Commit, Written by and Read by, then for each page, help text or document, by address, file or folder:
 * - README.md | holds | what was tried        - docs/old | left out | why        - https://... | wrong | what is wrong
 */
function reviewTexts(r: Release): string[] {
  const text = r.read('text-check.md');
  if (!text?.trim()) return ['text-check.md is missing: a second session, which did not write the texts, compares them with the finished product'];
  const lines = linesOf(text);
  const writer = head(lines, 'Written by');
  const faults = [...stale(r, 'text-check.md', head(lines, 'Commit')), ...(writer ? [] : ['text-check.md does not say who wrote the texts (Written by: <link to the session>)']), ...readBy('text-check.md', lines, writer, 'wrote the texts')];
  const places: string[] = [];
  let held = 0;
  for (const row of lines.filter((l) => l.startsWith('- '))) {
    const m = /^- ([^|]*[^|\s]) \| (holds|wrong|left out) \| (\S.*)$/.exec(row);
    if (!m) {
      faults.push(`bad line in text-check.md (it needs the place, holds, wrong or left out, and what was tried or why): ${row}`);
      continue;
    }
    for (const place of m[1]!.split(',').map((x) => x.trim())) {
      if (/^(\.|\/|\.\/)?$/.test(place)) faults.push('a line of text-check.md covers the whole repository');
      else places.push(place);
    }
    if (m[2] === 'holds') held++;
    if (m[2] === 'wrong') faults.push(`${m[1]}: the text does not fit the product: ${m[3]}`);
  }
  if (!held) faults.push('text-check.md holds no text that was compared');
  const left = r.files.filter(isText).filter((f) => !places.some((p) => inside(p, f)));
  if (left.length) faults.push(`${left.length} documents are not in text-check.md: ${some(left)}`);
  return faults;
}

/**
 * `test-changes.md`: every test that was there before and is different or gone now.
 * - tests/a.test.ts | same condition | why it was touched
 * - tests/b.test.ts | changed | before | now | why | <link to the message that told the owner>
 */
function reviewTestChanges(r: Release): { faults: string[]; told: string[] } {
  const lines = linesOf(r.read('release-check.md') ?? '');
  const [commit, since] = [head(lines, 'Commit') ?? '', head(lines, 'Since') ?? ''];
  const told: string[] = [];
  if (!/^[0-9a-f]{40}$/.test(since)) return { faults: ['release-check.md names no full commit in "Since": the release before, or for the first one the commit that closed the backlog'], told };
  if (since === commit || !r.before(since, r.commit)) return { faults: ['"Since" in release-check.md is not a commit before this release'], told };
  const faults: string[] = [];
  const places: string[] = [];
  for (const row of linesOf(r.read('test-changes.md') ?? '').filter((l) => l.startsWith('- '))) {
    const same = /^- ([^|]*[^|\s]) \| same condition \| \S.*$/.exec(row);
    const other = /^- ([^|]*[^|\s]) \| changed \| ([^|]*[^|\s]) \| ([^|]*[^|\s]) \| ([^|]*[^|\s]) \| (\S+)$/.exec(row);
    if (!same && !other) {
      faults.push(`bad line in test-changes.md (the form is in templates/test-changes.md): ${row}`);
      continue;
    }
    places.push(...(same ?? other)![1]!.split(',').map((x) => x.trim()));
    if (!other) continue;
    told.push(`${other[1]}: ${other[2]} -> ${other[3]}. Why: ${other[4]}`);
    if (ownerFault(other[5]!)) faults.push(`${other[1]}: the pass condition changed, and no link shows the message that told the owner: ${other[5]}`);
  }
  const left = r.testsChanged(since, r.commit).filter((f) => !places.includes(f));
  if (left.length) faults.push(`${left.length} tests changed since ${since.slice(0, 7)} and are not in test-changes.md: ${some(left)}`);
  return { faults, told };
}

/** Everything that keeps a release back, and the changed pass conditions for the report to the owner. */
export async function reviewRelease(r: Release): Promise<{ faults: string[]; told: string[] }> {
  const tests = reviewTestChanges(r);
  return { faults: [...(await reviewTypes(r)), ...reviewSecurity(r), ...reviewTexts(r), ...tests.faults], told: tests.told };
}
