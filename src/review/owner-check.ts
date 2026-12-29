import { ownerFault, reviewSources } from './research.js';
import { requirementIds } from './tree.js';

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
  const faults: string[] = [];
  const reader = lines.flatMap((l) => /^Read by: (https:\/\/\S+)\s*$/.exec(l)?.[1] ?? [])[0];
  if (!reader) faults.push('owner-check.md does not say who read it (Read by: <link to the session>)');
  else if (reader === writer) faults.push('owner-check.md was read by the session that wrote down the decision');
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
