// Which version of each shared part is the newest recommended one, and which one a product uses. No packages, no AI.
//   node tools/versions.mjs                               the recommended versions
//   node tools/versions.mjs <folder | owner/repository>... what each product uses, and what is behind
// Run it in a full clone of the newest main. The versions stand in VERSIONS.md and in the README of each part, nowhere else.
// It ends with 1 when something is behind without a reason, and with 2 when something could not be read.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const LAB = resolve(import.meta.dirname, '..');
const REPO = 'rutkala-lab/spec-engine-template';
export const PARTS = ['safety', 'accessibility', 'testers', 'charts', 'stats', 'cloudflare', 'python', 'steps', 'theme'];

const git = (folder, ...args) => {
  const { status, stdout, stderr, error } = spawnSync('git', ['-C', folder, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  return { ok: status === 0, status, out: stdout ?? '', err: (stderr || error?.message || '').trim() };
};
const newer = (a, b) => a.localeCompare(b, 'en', { numeric: true });

/** The versions of one part from its README: the rows of the table, and commits listed under it as "- 1.2.3: `commit`". */
export function versionsOf(readme) {
  const all = [];
  for (const line of readme.split('\n')) {
    const m = /^(?:\| *(\d+\.\d+\.\d+) *\| *|- (\d+\.\d+\.\d+): )`([0-9a-f]{40})`(.*)$/.exec(line);
    if (m) all.push({ version: m[1] ?? m[2], commit: m[3], inTable: !!m[1], urgent: m[4].includes('**Urgent:**'), withdrawn: m[4].includes('**Withdrawn:**') });
  }
  const recommended = all.filter((v) => v.inTable && !v.withdrawn).sort((a, b) => newer(b.version, a.version))[0];
  return { all, recommended };
}

/** The line: the recommended commit, and the oldest one a paid run may start with. */
export function lineVersions(text) {
  const commit = /^\*\*Recommended for the assembly line: `([0-9a-f]{40})`/m.exec(text)?.[1];
  const oldest = /No paid run starts with a commit older than `([0-9a-f]{40})`/.exec(text)?.[1];
  if (!commit || !oldest) throw new Error('VERSIONS.md names no recommended commit, or no oldest one for a paid run');
  return { commit, oldest };
}

/** Every commit of the lab that a product names, from [file, line of text] pairs. `uses` says which parts a package gives it. */
export function pinsOf(lines, uses = () => []) {
  const pins = new Map();
  const add = (part, commit, file) => pins.set(`${part} ${commit}`, { part, commit, file });
  for (const [file, text] of lines) {
    if (/(^|\/)(bun\.lock|package-lock\.json|.*\.md)$/.test(file)) continue;
    let m;
    if ((m = /uses: *["']?rutkala-lab\/spec-engine-template\/([^@\s]+)@([0-9a-f]{40})/.exec(text))) {
      add(m[1].startsWith('.github/workflows/') ? 'line' : m[1].split('/')[0], m[2], file);
    } else if ((m = /\bLINE_COMMIT: *["']?([0-9a-f]{40})/.exec(text))) add('scripts of the line', m[1], file);
    else if (/testers\.config\.\w+$/.test(file) && (m = /\blab: *["']([0-9a-f]{40})/.exec(text))) add('testers', m[1], file);
    else if ((m = /rutkala-lab\/spec-engine-template(?:\.git)?(?:#|@|\/archive\/|\/tar\.gz\/)([0-9a-f]{40})/.exec(text))) {
      const name = /^\s*"(@?[\w./-]+)": *"/.exec(text)?.[1];
      const parts = text.includes('subdirectory=python') ? ['python'] : name ? uses(name) : [];
      for (const part of parts.length ? parts : ['unknown part']) add(part, m[1], file);
    }
  }
  return [...pins.values()];
}

/** Reasons a product stays behind on purpose: .spec-engine/lab-held.json, {"charts": {"reason": "...", "until": "..."}}. */
function heldIn(folder) {
  const file = join(folder, '.spec-engine/lab-held.json');
  if (!existsSync(file)) return {};
  const held = JSON.parse(readFileSync(file, 'utf8'));
  for (const [part, { reason, until } = {}] of Object.entries(held)) {
    if (!reason || !until) throw new Error(`${file}: ${part} needs "reason" and "until"`);
  }
  return held;
}

function lab() {
  if (git(LAB, 'rev-parse', '--is-shallow-repository').out.trim() !== 'false') throw new Error('this needs a full clone of the lab (git fetch --unshallow)');
  const parts = Object.fromEntries(PARTS.map((part) => [part, versionsOf(readFileSync(join(LAB, part, 'README.md'), 'utf8'))]));
  return { parts, line: lineVersions(readFileSync(join(LAB, 'VERSIONS.md'), 'utf8')) };
}

const holds = (commit, earlier) => git(LAB, 'merge-base', '--is-ancestor', earlier, commit).ok;

/** What a pin means today: the version it has, the one it should have, and the state. */
export function judge({ part, commit }, { parts, line }, contains = holds, known = (c) => git(LAB, 'cat-file', '-e', `${c}^{commit}`).ok) {
  if (!known(commit)) return { has: commit.slice(0, 7), want: '', state: 'unknown commit' };
  if (part === 'line' || part === 'scripts of the line') {
    const state = contains(commit, line.commit) ? 'newest' : contains(commit, line.oldest) || part !== 'line' ? 'behind' : 'too old for a paid run';
    return { has: commit.slice(0, 7), want: line.commit.slice(0, 7), state };
  }
  const versions = parts[part];
  if (!versions?.recommended) return { has: commit.slice(0, 7), want: '', state: 'unknown part' };
  const has = versions.all.filter((v) => contains(commit, v.commit)).sort((a, b) => newer(b.version, a.version))[0]?.version;
  const want = versions.recommended.version;
  if (!has) return { has: commit.slice(0, 7), want, state: 'behind' };
  if (newer(has, want) >= 0) return { has, want, state: 'newest' };
  const urgent = versions.all.some((v) => v.inTable && v.urgent && newer(v.version, has) > 0);
  return { has, want, state: urgent ? 'behind, urgent' : 'behind' };
}

/** The lines of a product that name the lab, and what it uses. */
function read(folder) {
  const found = git(folder, 'grep', '-nIE', 'rutkala-lab/spec-engine-template|LINE_COMMIT:|lab: *["\'][0-9a-f]{40}');
  if (found.status > 1) throw new Error(found.err);
  const lines = found.out.split('\n').filter(Boolean).map((l) => /^(.*?):\d+:(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]);
  const uses = (name) => PARTS.filter((part) => git(folder, 'grep', '-qE', `["']${name.replaceAll('.', '\\.')}/${part}["'/]`).ok);
  return pinsOf(lines, uses);
}

function product(name, versions) {
  const local = existsSync(name);
  const folder = local ? name : mkdtempSync(join(tmpdir(), 'versions-'));
  try {
    if (!local) {
      const { status, stderr } = spawnSync('git', ['clone', '-q', '--depth', '1', `https://github.com/${name}`, folder], { encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
      if (status !== 0) throw new Error(stderr.trim().split('\n').at(-1));
    }
    const held = heldIn(folder);
    // Whoever starts work in a product reads its AGENTS.md or CLAUDE.md first, so the link to the workflow stands there.
    const linked = git(folder, 'grep', '-lF', `${REPO}/blob/main/LIFECYCLE.md`, '--', 'AGENTS.md', 'CLAUDE.md').out.trim().split('\n')[0];
    const workflow = { part: 'workflow', has: linked ? 'main' : 'no link', want: 'main', state: linked ? 'newest' : 'behind', file: linked || 'AGENTS.md' };
    return [workflow, ...read(folder).map((pin) => {
      const seen = judge(pin, versions);
      const why = held[pin.part];
      return { ...pin, ...seen, ...(why && seen.state === 'behind' ? { state: `held: ${why.reason}, until ${why.until}` } : {}) };
    })];
  } finally {
    if (!local) rmSync(folder, { recursive: true, force: true });
  }
}

function main(names) {
  const versions = lab();
  if (!names.length) {
    console.log('| Part | Recommended | Commit |\n| :--- | :--- | :--- |');
    console.log(`| line | | \`${versions.line.commit}\` |`);
    for (const [part, { recommended }] of Object.entries(versions.parts)) console.log(`| ${part} | ${recommended?.version ?? 'none'} | ${recommended ? `\`${recommended.commit}\`` : ''} |`);
    return 0;
  }
  let end = 0;
  console.log('| Product | Part | Has | Recommended | State | Named in |\n| :--- | :--- | :--- | :--- | :--- | :--- |');
  for (const name of names) {
    try {
      const rows = product(name, versions);
      for (const r of rows) {
        console.log(`| ${name} | ${r.part} | ${r.has} | ${r.want} | ${r.state} | \`${r.file}\` |`);
        if (r.state !== 'newest' && !r.state.startsWith('held')) end = Math.max(end, r.state.startsWith('unknown') ? 2 : 1);
      }
    } catch (error) {
      console.log(`| ${name} | | | | not read: ${error.message} | |`);
      end = 2;
    }
  }
  return end;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
