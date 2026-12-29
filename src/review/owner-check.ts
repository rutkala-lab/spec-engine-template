import { ownerFault, reviewSources } from './research.js';
import { requirementIds } from './tree.js';

/** Who read it, and that it was not the session that decided. */
export function readBy(file: string, lines: string[], writer?: string, did = 'wrote down the decision'): string[] {
  const reader = lines.flatMap((l) => /^Read by: (https:\/\/\S+)\s*$/.exec(l)?.[1] ?? [])[0];
  if (!reader) return [`${file} does not say who read it (Read by: <link to the session>)`];
  return reader === writer ? [`${file} was read by the session that ${did}`] : [];
}

/**
 * `owner-check.md`: a second session, which did not write the specification, compares it with the owner's own words.
 * Read by: <link to that session>
 * - O-1 | "exact words of the owner" | <link to the message> | WS-1, WS-2
 * - O-2 | "exact words" | <link> | left out: reason
 * - O-3 | "exact words" | <link> | not met: what is wrong or missing
 */
export function reviewOwnerCheck(text: string | undefined, spec: string, writer?: string): string[] {
  if (!text?.trim()) return ['owner-check.md is missing: a second session compares the specification with the owner\'s own words before it is closed'];
  const lines = text.replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const faults = readBy('owner-check.md', lines, writer);
  const known = new Set(requirementIds(spec));
  const links = new Set<string>();
  const rows = lines.filter((l) => l.startsWith('- '));
  if (!rows.length) faults.push('owner-check.md holds no words of the owner');
  for (const row of rows) {
    const m = /^- (O-\d+) \| "(.+)" \| (https:\/\/\S+) \| (\S.*?)\s*$/.exec(row);
    if (!m) {
      faults.push(`bad line in owner-check.md (it needs id, quoted words, link and result): ${row}`);
      continue;
    }
    const [, id, , link, result] = m as unknown as [string, string, string, string, string];
    links.add(link);
    const wrong = ownerFault(link);
    if (wrong) faults.push(`${id}: ${wrong}`);
    if (/^left out: \S/.test(result)) continue;
    if (/^not met: \S/.test(result)) faults.push(`${id}: the specification does not do what the owner said, ${result}`);
    else for (const r of result.split(',').map((x) => x.trim())) if (!known.has(r)) faults.push(`${id}: not a requirement of the specification: ${r}`);
  }
  const named = [...reviewSources(spec, []).sources].flatMap(([r, list]) => list.filter((s) => s.startsWith('owner ')).map((s) => [r, s.slice(6)] as const));
  for (const [r, link] of named) if (!links.has(link)) faults.push(`${r} names words of the owner that owner-check.md does not have: ${link}`);
  return faults;
}

/**
 * `look-check.md`, for a website whose look Claude decided: a second session, which did not make the design, compares
 * pictures of the main pages with the specification.
 * Read by: <link to that session>
 * - home | phone | shots/home-phone.png | WS-1, WS-2
 * - home | computer | shots/home-computer.png | not met: what is wrong or missing
 */
export function reviewLookCheck(read: (file: string) => string | undefined, writer?: string): string[] {
  const text = read('look-check.md');
  if (!text?.trim()) return ['look-check.md is missing: a second session compares pictures of the main pages with the specification before the look is closed'];
  const lines = text.replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const faults = readBy('look-check.md', lines, writer);
  const known = new Set(requirementIds(read('01_SRS.md') ?? ''));
  const pages = new Map<string, Set<string>>();
  for (const row of lines.filter((l) => l.startsWith('- '))) {
    const m = /^- ([^|]+?) \| (phone|computer) \| (\S+) \| (\S.*?)\s*$/.exec(row);
    if (!m) {
      faults.push(`bad line in look-check.md (it needs page, phone or computer, picture and result): ${row}`);
      continue;
    }
    const [, page, size, picture, result] = m as unknown as [string, string, string, string, string];
    pages.set(page, (pages.get(page) ?? new Set()).add(size));
    if (!/^https:\/\//.test(picture) && read(picture) === undefined) faults.push(`${page}, ${size}: no such picture: ${picture}`);
    if (/^not met: \S/.test(result)) faults.push(`${page}, ${size}: the picture does not show what the specification says, ${result}`);
    else for (const r of result.split(',').map((x) => x.trim())) if (!known.has(r)) faults.push(`${page}, ${size}: not a requirement of the specification: ${r}`);
  }
  if (!pages.size) faults.push('look-check.md holds no page');
  for (const [page, sizes] of pages) if (sizes.size < 2) faults.push(`${page} was looked at on a ${[...sizes][0]} only`);
  return faults;
}
