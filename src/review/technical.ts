import type { Ticket } from '../ticket/format.js';

/** Starting values (design L-5). The scoreboard shows whether to move them. */
export const LIMITS = { files: 5, scenarios: 6, readBytes: 60_000 };

/** The part that needs no merged code: is the ticket small enough for a cheap model? `size` is 0 for a file that does not exist yet. */
export function sizeReview(ticket: Ticket, size: (path: string) => number): string[] {
  const failures: string[] = [];
  const over = (what: string, value: number, limit: number) => {
    if (value > limit) failures.push(`${what}: ${value}, the limit is ${limit}`);
  };
  over('changed and new files', ticket.change.length + ticket.create.length, LIMITS.files);
  over('scenarios', ticket.scenarios.length, LIMITS.scenarios);
  over('bytes for the coder to read', [...ticket.change, ...ticket.read].reduce((sum, f) => sum + size(f), 0), LIMITS.readBytes);
  return failures;
}
