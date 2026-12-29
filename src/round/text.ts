import { pictureFor } from '../picture/where.js';

interface Held { issue: number; why: string }

const list = (numbers: number[]) => numbers.map((n) => `#${n}`).join(', ') || 'none';

/** The reason in a few words, the same for many issues. What names one issue or one file stays in the folded list. */
export function reasonOf(why: string): string {
  if (/^it waits for #/.test(why)) return 'wait for an earlier issue';
  if (why === 'the round is full') return 'find the round full';
  if (/^too many issues of this round/.test(why)) return 'stand behind too many others of this round';
  if (/^it stands at "(for-architect|waiting-owner)"/.test(why)) return 'wait for Claude or the owner';
  return 'wait for another reason';
}

function counted(held: Held[]): string[] {
  const by = new Map<string, number>();
  for (const h of held) by.set(reasonOf(h.why), (by.get(reasonOf(h.why)) ?? 0) + 1);
  return [...by].sort((x, y) => y[1] - x[1]).map(([words, n]) => `- **${n}** ${words}`);
}

/** Folded, because a list of 200 issues hides everything below it on a phone. */
const folded = (head: string, lines: string[]) => (lines.length ? ['', `<details><summary>${head}</summary>`, '', ...lines, '', '</details>', ''] : []);

/** GitHub shows the text of the first job highest, directly below its graph, so only the first round shows the picture. */
export const openText = (product: string, round: string, started: number, held: Held[]): string[] => [
  ...(Number(round) === 1 ? pictureFor(product) : []),
  `**${started} issues are written in this round, ${held.length} wait.**`, '', ...counted(held),
  ...folded('Every issue that waits', held.map((h) => `- #${h.issue}: ${h.why}`)),
];

export const closeText = (written: number[], left: number[]): string[] => [
  `**${written.length} issues are written and tested, ${left.length} not yet.**`, ...folded('Which ones', [`Written: ${list(written)}`, '', `Not yet: ${list(left)}`]),
];

export const landText = (done: { live: number[]; back: number[]; waits: Held[] }): string[] => [
  `**${done.live.length} issues went live, ${done.back.length} went back, ${done.waits.length} are written and wait.**`,
  ...folded('Which ones', [`Live: ${list(done.live)}`, '', `Went back: ${list(done.back)}`, '', ...done.waits.map((w) => `- #${w.issue} waits: ${w.why}`)]),
];

export const leftText = (closed: number, open: Held[], leftOut: string[] = []): string[] => [
  `**${closed} issues are closed, ${open.length} are open.**${leftOut.length ? ` This was one part of the backlog: ${leftOut.length} more issues were not in it.` : ''}`,
  ...folded('Every open issue', open.map((o) => `- #${o.issue}: ${o.why}`)),
  ...folded('Every issue that was not in this part', leftOut.map((o) => `- ${o}`)),
];
