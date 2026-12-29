// Checks the files of the repository in the current folder; prints one error for each fault. No packages.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const LAB = 'https://github.com/rutkala-lab/spec-engine-template/blob/main/safety/README.md';
const read = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
const faults = [];
const fault = (file, line, text) => faults.push(`::error file=${file},line=${line}::${text}`);

// "uses" as a key: at the start of a line, after a dash, or inside { }. Text after # at the start is no key.
const USES = /^(?!\s*#)(?:\s*(?:-\s+)?|.*\{(?:.*,)?\s*)(["']?)uses\1\s*:\s+(["']?)([^\s"',}]+)\2(.*)$/;

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0');
const actions = files.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f) || /(^|\/)action\.ya?ml$/.test(f));
let count = 0;
for (const file of actions.filter((f) => existsSync(f))) {
  read(file).split('\n').forEach((text, i) => {
    const found = USES.exec(text);
    if (!found) return;
    const [, , , target, rest] = found;
    if (target.startsWith('./')) return; // a file of this repository
    count += 1;
    if (target.startsWith('docker://')) {
      if (!/@sha256:[0-9a-f]{64}$/.test(target)) fault(file, i + 1, `${target} is not pinned to a sha256 digest`);
    } else if (!/@[0-9a-f]{40}$/.test(target)) {
      fault(file, i + 1, `${target} is not pinned to a full commit SHA`);
    } else if (!/#\s*\S*(v\d|version)/.test(rest)) {
      fault(file, i + 1, `${target} has no comment that names its version, such as "# v7.0.1"`);
    }
  });
}

const settings = ['.github/dependabot.yml', '.github/dependabot.yaml'].find((f) => existsSync(f));
if (!settings) {
  fault('.github/dependabot.yml', 1, `Dependabot has no settings, so pinned actions grow old unseen. A start: ${LAB}`);
} else if (!/^\s*(?:-\s+)?["']?package-ecosystem["']?\s*:\s*["']?github-actions\b/m.test(read(settings))) {
  fault(settings, 1, 'Dependabot does not look after github-actions, so pinned actions grow old unseen');
}

if (process.env.POLICY !== 'false') {
  const path = '.github/SECURITY.md';
  const ours = read(new URL('SECURITY.md', import.meta.url));
  if (!existsSync(path)) fault(path, 1, `The security policy is missing. Copy it from ${LAB}`);
  else if (read(path) !== ours) fault(path, 1, `The security policy differs from the shared one. Copy it from ${LAB}`);
}

faults.forEach((f) => console.log(f));
if (faults.length > 0) process.exit(1);
console.log(`Files are safe: ${count} action references pinned.`);
