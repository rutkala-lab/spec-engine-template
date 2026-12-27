import type { Counters, State } from './state.js';

/**
 * Level 3: Claude, started by hand, first decides whether the issue is wrong or hard (prompts/level3.md).
 * Wrong: the issue or its scenario check is corrected and everything starts again, without a try counted. It happens
 * once; a second time the owner is told, because then the design may be wrong and not the text.
 */
export function afterCorrection(c: Counters): { counters: Counters; state: State } {
  if (c.corrections) return { counters: c, state: 'waiting-owner' };
  return { counters: { ...c, corrections: 1, reworks: 0, level: 1, tries: 0 }, state: 'inbox' };
}
