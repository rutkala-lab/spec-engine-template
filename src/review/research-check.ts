import type { Finding } from './research.js';
import { readBy } from './owner-check.js';

/**
 * `research-check.md`: a second session, which did not write the research, tries to disprove each finding.
 * Research by: <link to the session that wrote it>
 * Read by: <link to the session that checked it>
 * - R-1 | holds | what was tried against it
 * - R-2, R-3 | not checked | why
 * - R-4 | wrong | what is wrong
 */
export function reviewResearchCheck(text: string | undefined, findings: Finding[]): { faults: string[]; notChecked: string[] } {
  const notChecked: string[] = [];
  if (!findings.length) return { faults: [], notChecked };
  if (!text?.trim()) return { faults: ['research-check.md is missing: a second session, which did not write the research, tries to disprove each finding'], notChecked };
  const lines = text.replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const writer = lines.flatMap((l) => /^Research by: (https:\/\/\S+)\s*$/.exec(l)?.[1] ?? [])[0];
  const faults = writer ? [] : ['research-check.md does not say who wrote the research (Research by: <link to the session>)'];
  faults.push(...readBy('research-check.md', lines, writer, 'wrote the research'));
  const known = new Set(findings.map((f) => f.id));
  const seen = new Set<string>();
  for (const row of lines.filter((l) => l.startsWith('- '))) {
    const m = /^- (R-\d+(?:, *R-\d+)*) \| (holds|not checked|wrong) \| (\S.*?)\s*$/.exec(row);
    if (!m) {
      faults.push(`bad line in research-check.md (it needs ids, holds, not checked or wrong, and what was tried or why): ${row}`);
      continue;
    }
    for (const id of m[1]!.split(',').map((x) => x.trim())) {
      if (!known.has(id)) faults.push(`research-check.md names a finding that the research does not have: ${id}`);
      else if (seen.has(id)) faults.push(`research-check.md names a finding twice: ${id}`);
      seen.add(id);
      if (m[2] === 'wrong') faults.push(`${id}: the second session disproved it: ${m[3]}. Correct the research, then have it read again`);
      if (m[2] === 'not checked') notChecked.push(id);
    }
  }
  const left = findings.map((f) => f.id).filter((id) => !seen.has(id));
  if (left.length) faults.push(`${left.length} findings are not in research-check.md: ${left.slice(0, 20).join(', ')}${left.length > 20 ? ', ...' : ''}`);
  return { faults, notChecked };
}
