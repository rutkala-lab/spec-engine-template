import { inside } from '../design.js';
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
  over('T-01', 'changed and new files', [...ticket.change, ...ticket.create].filter(written).length, LIMITS.files);
  over('T-02', 'scenarios', ticket.scenarios.length, LIMITS.scenarios);
  over('T-03', 'bytes for the coder to read', [...ticket.change, ...ticket.read].filter((f) => written(f) && !ticket.divide.includes(f)).reduce((sum, f) => sum + size(f), 0), LIMITS.readBytes);
  return failures;
}
