import type { FileChange } from '../merge/classify.js';

const KEYS: [string, RegExp][] = [
  ['a private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ['a GitHub key', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{60,})/],
  ['a Google key', /\bAIza[\w-]{35}\b/],
  ['an Amazon key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['a key of a model provider', /\bsk-[\w-]{32,}/],
  ['a password or key as text', /\b\w*(?:password|passwd|secret|token|api_?key)\w*["']?\s*[:=]\s*["'](?=[^"']*\d)(?=[^"']*[A-Za-z])[^"'\s]{16,}["']/i],
];

/** The number of a Polish identity record: a real date and a right last digit, so an ordinary number is not taken for one. */
function isPesel(digits: string): boolean {
  const n = [...digits].map(Number);
  const month = (n[2]! * 10 + n[3]!) % 20;
  const day = n[4]! * 10 + n[5]!;
  const sum = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3].reduce((s, w, i) => s + w * n[i]!, 0);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 && (10 - (sum % 10)) % 10 === n[10];
}

function inLine(line: string): string[] {
  const found = KEYS.filter(([, r]) => r.test(line)).map(([what]) => what);
  // Only with the code of the country or a word for it: nine digits alone are an ordinary value in a data product.
  if (/(?:\+48[ -]?|\b(?:tel|phone|telefon|mobile)\b\D{0,5})\d{3}[ -]?\d{3}[ -]?\d{3}\b/i.test(line)) found.push('a phone number');
  for (const m of line.matchAll(/\b[\w.+-]+@([\w-]+\.)+[a-z]{2,}\b/gi)) if (!/@(?:[\w-]+\.)*(?:example\.(?:com|org|net)|test|invalid)$/i.test(m[0]) && !/^git@/.test(m[0])) found.push('an e-mail address');
  for (const m of line.matchAll(/(?<![\d.])\d{11}(?![\d.])/g)) if (isPesel(m[0])) found.push('a PESEL number');
  return found;
}

/** Keys and personal data in the added lines. The text itself is not repeated, because the log is public. */
export function leaks(added: { path: string; line: number; text: string }[]): string[] {
  return added.flatMap((a) => inLine(a.text).map((what) => `${a.path}, line ${a.line}: looks like ${what}. Use an invented value, such as anna@example.org.`));
}

/** The added lines of `git diff -U0`. */
export function addedLines(diff: string): { path: string; line: number; text: string }[] {
  const found = [];
  let path = '';
  let line = 0;
  let body = false;
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) body = false;
    else if (!body && l.startsWith('+++ ')) path = l.replace(/^\+\+\+ (?:b\/)?/, '');
    else if (l.startsWith('@@ ')) {
      body = true;
      line = Number(/\+(\d+)/.exec(l)![1]);
    } else if (body && l.startsWith('+')) found.push({ path, line: line++, text: l.slice(1) });
  }
  return found;
}

export interface Package { kind: 'npm' | 'pypi'; name: string; version: string }

/** Packages of a list of dependencies. A lock file is not read: it only fixes what these lists ask for. */
export function packagesIn(path: string, text: string | undefined): Package[] {
  if (!text) return [];
  if (/(^|\/)package\.json$/.test(path)) {
    const p = JSON.parse(text) as Record<string, Record<string, string> | undefined>;
    return ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap((k) => Object.entries(p[k] ?? {})).map(([name, version]) => ({ kind: 'npm', name, version }));
  }
  if (/(^|\/)requirements[\w.-]*\.(txt|in)$/.test(path)) {
    return [...text.matchAll(/^([A-Za-z0-9][\w.-]*)(?:\[[^\]]*\])?\s*(?:==\s*([^\s;\\]+))?/gm)].map((m) => ({ kind: 'pypi', name: m[1]!.toLowerCase(), version: m[2] ?? '' }));
  }
  return [];
}

export const isPackageList = (path: string) => /(^|\/)(package\.json|requirements[\w.-]*\.(txt|in))$/.test(path);

/** Licences that ask for nothing but their own text. Any other waits for the owner. */
export const ALLOWED = ['MIT', 'MIT-0', 'ISC', '0BSD', 'BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'Unlicense', 'CC0-1.0', 'Zlib', 'PSF-2.0', 'Python-2.0', 'BlueOak-1.0.0'];

/** `(MIT OR GPL-3.0)` is allowed, `MIT AND GPL-3.0` is not. */
export function allowed(licence: string): boolean {
  const text = licence.trim().replace(/^\((.*)\)$/, '$1');
  if (!text) return false;
  if (/\sOR\s/.test(text) && !/[()]/.test(text)) return text.split(/\sOR\s/).some(allowed);
  if (/\sAND\s/.test(text) && !/[()]/.test(text)) return text.split(/\sAND\s/).every(allowed);
  return ALLOWED.some((a) => a.toLowerCase() === text.toLowerCase());
}

/** The licence as the public package index states it; undefined when it states none. */
export async function licenceOf(p: Package, fetchFn: typeof fetch = fetch): Promise<string | undefined> {
  const exact = /^\d[\w.+-]*$/.test(p.version) ? p.version : undefined;
  const url = p.kind === 'npm' ? `https://registry.npmjs.org/${p.name.replace('/', '%2F')}/${exact ?? 'latest'}` : `https://pypi.org/pypi/${p.name}/${exact ? `${exact}/` : ''}json`;
  const res = await fetchFn(url);
  if (!res.ok) return undefined;
  const raw = (await res.json()) as { license?: unknown; info?: { license_expression?: string | null; license?: string | null; classifiers?: string[] } };
  if (p.kind === 'npm') return typeof raw.license === 'string' ? raw.license : undefined;
  const words: Record<string, string> = { 'MIT License': 'MIT', 'BSD License': 'BSD', 'Apache Software License': 'Apache-2.0', 'ISC License (ISCL)': 'ISC', 'Python Software Foundation License': 'PSF-2.0', 'The Unlicense (Unlicense)': 'Unlicense' };
  const named = (raw.info?.classifiers ?? []).filter((c) => c.startsWith('License :: ')).map((c) => c.split(' :: ').at(-1)!).filter((c) => c !== 'OSI Approved');
  return raw.info?.license_expression || (named.length ? named.map((c) => words[c] ?? c).join(' AND ') : raw.info?.license?.split('\n')[0]) || undefined;
}

/** Reasons to ask the owner. A new version of a known package is asked again, because its licence can change. */
export async function licenceReasons(changes: FileChange[], text: (path: string, when: 'before' | 'after') => Promise<string | undefined>, licence: (p: Package) => Promise<string | undefined> = licenceOf): Promise<string[]> {
  const reasons: string[] = [];
  for (const { path } of changes.filter((c) => isPackageList(c.path) && c.status !== 'deleted')) {
    const key = (p: Package) => `${p.name}@${p.version}`;
    const before = new Set(packagesIn(path, await text(path, 'before')).map(key));
    for (const p of packagesIn(path, await text(path, 'after')).filter((x) => !before.has(key(x)))) {
      const found = await licence(p);
      if (!found || !allowed(found)) reasons.push(`licence of ${p.name}: ${found ?? 'none stated'}`);
    }
  }
  return reasons;
}
