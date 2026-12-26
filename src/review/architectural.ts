import { mayUse, moduleOf, type Design } from '../design.js';
import { fault } from './rules.js';
import type { Ticket } from '../ticket/format.js';

/** The ticket stays inside its module and uses only what the approved design names. */
export function architecturalReview(ticket: Ticket, design: Design): string[] {
  const failures: string[] = [];
  // a missing module is a fault of the formal review
  if (ticket.module && !design.modules.some((m) => m.name === ticket.module)) failures.push(fault('A-01', `module is not in the design: ${ticket.module}`));
  else if (ticket.module) {
    for (const f of [...ticket.change, ...ticket.create, ...ticket.remove]) {
      const owner = moduleOf(design, f);
      if (owner !== ticket.module) failures.push(fault('A-02', `file is outside module ${ticket.module}: ${f} (${owner ? `belongs to ${owner}` : 'belongs to no module'})`));
    }
  }
  for (const u of ticket.uses) if (!mayUse(design, u.kind, u.name)) failures.push(fault('A-03', `${u.kind} is not in the design: ${u.name}`));
  return failures;
}
