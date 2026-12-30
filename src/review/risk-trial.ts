import { requirementIds } from './tree.js';

/**
 * `risk-trial.md`: the part most likely to fail is tried from start to end before the design closes, so nothing else is built on it first.
 * - riskiest | what it is | why it is the riskiest | FR-001, FR-002
 * - tried | 2026-12-30 | where it ran | works | <link, or file beside this one> | what was done from start to end, and what was seen
 * The last try counts. One that fails changes the design and is followed by another.
 */
export function reviewRiskTrial(read: (file: string) => string | undefined): string[] {
  const text = read('risk-trial.md');
  if (!text?.trim()) return ['risk-trial.md is missing: the riskiest part is named and tried from start to end before the design closes'];
  const faults: string[] = [];
  const known = new Set(requirementIds(read('01_SRS.md') ?? ''));
  let named = 0;
  let last: string | undefined;
  for (const row of text.replace(/<!--[\s\S]*?-->/g, '').split('\n').filter((l) => l.startsWith('- '))) {
    const risk = /^- riskiest \| [^|]*\S[^|]* \| [^|]*\S[^|]* \| ([^|]+?)\s*$/.exec(row);
    const tried = /^- tried \| \d{4}-\d\d-\d\d \| [^|]*\S[^|]* \| (works|fails) \| (\S+) \| \S.*$/.exec(row);
    if (risk) {
      named++;
      for (const r of risk[1]!.split(',').map((x) => x.trim())) if (!known.has(r)) faults.push(`risk-trial.md: not a requirement of the specification: ${r}`);
    } else if (tried) {
      last = tried[1]!;
      if (!/^https:\/\/\S/.test(tried[2]!) && read(tried[2]!) === undefined) faults.push(`risk-trial.md: no such proof: ${tried[2]}`);
    } else faults.push(`bad line in risk-trial.md (the form is in templates/risk-trial.md): ${row}`);
  }
  if (named !== 1) faults.push(`risk-trial.md names ${named} riskiest parts, it names one`);
  if (!last) faults.push('risk-trial.md holds no try');
  else if (last === 'fails') faults.push('the last try of the riskiest part failed: change the design and try again');
  return faults;
}
