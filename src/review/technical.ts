import { inside } from '../design.js';
import { isProof, type ProofRun } from './proof.js';
import { fault, LIMITS, type RuleId } from './rules.js';
import type { Ticket } from '../ticket/format.js';

/**
 * The part that needs no merged code: is the ticket small enough for a cheap model? `size` is 0 for a file that does not exist yet.
 * Removed files and those only a tool writes cost the coder nothing. A file to divide is too large by definition, so only its number counts.
 */
export function sizeReview(ticket: Ticket, size: (path: string) => number, generated: string[] = []): string[] {
  const failures: string[] = [];
  const written = (f: string) => !generated.some((g) => inside(f, g));
  const over = (rule: RuleId, what: string, value: number, limit: number) => {
    if (value > limit) failures.push(fault(rule, `${what}: ${value}, the limit is ${limit}`));
  };
  const check = (f: string) => ticket.divide.length > 0 && isProof(f); // the coder writes no check, and a divided file needs its places for parts
  over('T-01', 'changed and new files', [...ticket.change, ...ticket.create].filter((f) => written(f) && !check(f)).length, LIMITS.files);
  over('T-02', 'scenarios', ticket.scenarios.length, LIMITS.scenarios);
  over('T-03', 'bytes for the coder to read', [...ticket.change, ...ticket.read].filter((f) => written(f) && !ticket.divide.includes(f)).reduce((sum, f) => sum + size(f), 0), LIMITS.readBytes);
  return failures;
}

export interface Proof { text: string; run: ProofRun }

/** How an example's result may stand in program text: its quotes escaped, its spaces broken over lines. */
const plain = (text: string) => text.replace(/\\(["'`\\])/g, '$1').replace(/\s+/g, ' ');

/**
 * The scenario checks of a ticket, run on the code as it is before the coding. Every fault goes to the architect,
 * because a rework may not touch a check. `proof` gives the text and the run of a check, or undefined when it is missing.
 */
export function checkReview(ticket: Ticket, proof: (path: string) => Proof | undefined): string[] {
  const failures: string[] = [];
  const found: Proof[] = [];
  const paths = [...ticket.create, ...ticket.change].filter(isProof);
  // A divided file behaves as before, so the product's own tests are the proof (LIFECYCLE.md, levels of coder).
  if (ticket.divide.length && !paths.length) return [];
  for (const path of paths) {
    const p = proof(path);
    if (!p) failures.push(fault('C-01', `the check is not written: ${path}`));
    else if (p.run.crashed) failures.push(fault('C-03', `${path} did not run to its end: ${p.run.log.trim().split('\n').slice(-3).join(' / ')}`));
    else found.push(p);
  }
  if (failures.length) return failures;
  const texts = found.map((p) => plain(p.text));
  const cases = found.flatMap((p) => p.run.cases);
  for (const s of ticket.scenarios) {
    const mine = cases.filter((c) => c.scenario === s.id);
    if (!mine.length) {
      failures.push(fault('C-01', `scenario without a check: ${s.id}`));
      continue;
    }
    if (mine.some((c) => c.result === 'skipped')) failures.push(fault('C-03', `a case of ${s.id} is skipped`));
    else if (!mine.some((c) => c.result === 'FAILED')) failures.push(fault('C-03', `${s.id} passes before anything is coded`));
    for (const e of s.examples) if (!texts.some((t) => t.includes(plain(e.result)))) failures.push(fault('C-02', `the check of ${s.id} does not hold the result: ${e.result}`));
  }
  return failures;
}
