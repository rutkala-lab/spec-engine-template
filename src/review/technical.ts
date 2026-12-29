import { inside } from '../design.js';
import { changeOf, isList, isProof, type ProofRun } from './proof.js';
import { fault, LIMITS, type RuleId } from './rules.js';
import type { Ticket } from '../ticket/format.js';

/**
 * The part that needs no merged code: is the ticket small enough for a cheap model? `size` is 0 for a file that does not exist yet.
 * Removed files and those only a tool writes cost the coder nothing. A file to divide is too large by definition, so only its number counts.
 * `prepared` knows the lists that wait finished for this issue. A product may cut its checks and lists later than its issues, so
 * the same review runs again before an issue is asked.
 */
export function sizeReview(ticket: Ticket, size: (path: string) => number, generated: string[] = [], prepared: (path: string) => boolean = () => false): string[] {
  const failures: string[] = [];
  const written = (f: string) => !generated.some((g) => inside(f, g));
  const over = (rule: RuleId, what: string, value: number, limit: number) => {
    if (value > limit) failures.push(fault(rule, `${what}: ${value}, the limit is ${limit}`));
  };
  const own = [...ticket.change, ...ticket.create].filter((f) => written(f) && !isProof(f) && !f.endsWith('.csv') && !changeOf(f) && !(isList(f) && prepared(f)));
  const files = own.length;
  over('T-01', 'files the coder writes', files, LIMITS.files);
  over('T-02', files > 1 && !ticket.divide.length ? 'scenarios of an issue with two files' : 'scenarios', ticket.scenarios.length, files > 1 && !ticket.divide.length ? LIMITS.scenariosOfTwo : LIMITS.scenarios);
  over('T-03', 'bytes for the coder to read', [...ticket.change, ...ticket.read].filter((f) => written(f) && !ticket.divide.includes(f)).reduce((sum, f) => sum + size(f), 0), LIMITS.readBytes);
  return failures;
}

export interface Proof { text: string; run: ProofRun; /** what it changed in the product while it ran */ wrote?: string[] }

/** How an example's result may stand in program text: its quotes escaped, its spaces broken over lines. */
export const plain = (text: string) => text.replace(/\\(["'`\\])/g, '$1').replace(/\s+/g, ' ');

/** The end of the fault of a scenario that is true already. */
export const TRUE_ALREADY = 'passes before anything is coded';

/**
 * The scenario checks of a ticket, run on the code as it is before the coding. Every fault goes to the architect,
 * because a rework may not touch a check. `proof` gives the text and the run of a check, or undefined when it is missing.
 * `sized` is false for an issue that has its answer already: nobody is asked, so its size does not matter.
 */
export function checkReview(ticket: Ticket, proof: (path: string) => Proof | undefined, sized = true): string[] {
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
  for (const p of found) if (p.wrote?.length) failures.push(fault('C-05', `the check writes into the product: ${p.wrote.slice(0, 5).join(', ')}`));
  if (failures.length) return failures;
  const texts = found.map((p) => plain(p.text));
  const cases = found.flatMap((p) => p.run.cases);
  const long = found.reduce((sum, p) => sum + p.text.length, 0);
  if (sized && long >= LIMITS.checkChars) failures.push(fault('C-04', `characters of the check: ${long}, the limit is ${LIMITS.checkChars}`));
  for (const s of ticket.scenarios) {
    const mine = cases.filter((c) => c.scenario === s.id);
    if (!mine.length) {
      failures.push(fault('C-01', `scenario without a check: ${s.id}`));
      continue;
    }
    if (mine.some((c) => c.result === 'skipped')) failures.push(fault('C-03', `a case of ${s.id} is skipped`));
    else if (!mine.some((c) => c.result === 'FAILED')) failures.push(fault('C-03', `${s.id} ${TRUE_ALREADY}`));
    for (const e of s.examples) if (!texts.some((t) => t.includes(plain(e.result)))) failures.push(fault('C-02', `the check of ${s.id} does not hold the result: ${e.result}`));
  }
  return failures;
}
