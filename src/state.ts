import type { GitHub, Issue } from './github.js';

export const STATES = ['inbox', 'ready', 'working', 'written', 'merged', 'live', 'waiting-owner', 'waiting-quota', 'for-architect', 'ignored'] as const;
export type State = (typeof STATES)[number];

/** `written` is tested and lies on the branch of the run, not on the main branch yet. `merged` counts for the tickets that wait. `live` is the end: deployed, and its main pages open. */

const MOVES: Record<State, readonly State[]> = {
  inbox: ['written', 'working', 'ready', 'waiting-quota', 'for-architect', 'waiting-owner', 'ignored'],
  ready: ['written', 'working', 'waiting-quota', 'for-architect', 'waiting-owner'],
  working: ['inbox', 'written', 'merged', 'ready', 'waiting-owner', 'waiting-quota', 'for-architect'],
  written: ['merged', 'live', 'working', 'for-architect'],
  merged: ['live', 'working', 'ready', 'waiting-owner', 'for-architect'],
  live: ['waiting-owner'], // only the owner's undo
  'waiting-owner': ['working', 'ready', 'merged', 'for-architect'],
  'waiting-quota': ['written', 'for-architect', 'working', 'inbox'],
  'for-architect': ['inbox', 'waiting-owner'],
  ignored: ['inbox'],
};

/** Label of an issue whose undo failed. */
export const HALT = 'stops the line';

export class StateError extends Error {}

export const stateLabel = (s: State) => (s === 'for-architect' ? s : `line:${s}`);

export function stateOf(labels: string[]): State | undefined {
  const unknown = labels.find((l) => l.startsWith('line:') && !STATES.some((s) => stateLabel(s) === l));
  if (unknown) throw new StateError(`unknown state: ${unknown}`);
  const states = STATES.filter((s) => labels.includes(stateLabel(s)));
  if (states.length > 1) throw new StateError(`more than one state: ${states.join(', ')}`);
  return states[0];
}

export function move(labels: string[], to: State): string[] {
  const from = stateOf(labels);
  if (from ? !MOVES[from].includes(to) : to !== 'inbox' && to !== 'ignored') throw new StateError(`illegal move: ${from ?? 'new'} to ${to}`);
  return [...labels.filter((l) => !from || l !== stateLabel(from)), stateLabel(to)];
}

/** Moves the ticket; one that is live is also closed. */
export async function setState(gh: Pick<GitHub, 'setLabels' | 'close'>, ticket: Pick<Issue, 'number' | 'labels'>, to: State): Promise<void> {
  await gh.setLabels(ticket.number, move(ticket.labels, to));
  if (to === 'live') await gh.close(ticket.number);
}

export type Level = 1 | 2 | 3;

export interface Counters {
  requests: number;
  tokens: number;
  /** corrections of the ticket's text after a failed review */
  reworks: number;
  /** who codes now: 1 our script, 2 the agent, 3 Claude */
  level: Level;
  /** failed tries at this level; back to 0 at the next one */
  tries: number;
  /** the quick models had their tries a second time */
  second?: true;
  /** the paid model that makes the tries; when it changes, the tries start again */
  coder?: string;
  /** the words of the issue and of its check at the last try; when they change, the tries start again and nothing of the old answer is shown */
  told?: string;
  /** the words of the issue or of its check changed after a try (src/round/last.ts) */
  reworded?: true;
  /** the coder once used its whole answer for thinking; it is asked to think little from then on */
  thinksLong?: true;
  /** failed tries at all levels */
  fixTries: number;
  /** times the architect corrected the ticket after the coders failed */
  corrections: number;
  /** declines by the owner, nothing else */
  rejections: number;
  /** tokens used at each level of coder; the rest of `tokens` went to reworks */
  levelTokens?: Partial<Record<Level, number>>;
  /** links to every start of the line for this ticket */
  runs?: string[];
  startedAt?: string;
  finishedAt?: string;
  outcome?: string;
}

export const emptyCounters = (): Counters => ({ requests: 0, tokens: 0, reworks: 0, level: 1, tries: 0, fixTries: 0, corrections: 0, rejections: 0 });

export interface Comment { author: string; body: string }

const MARKER = /<!-- assembly-line:counters (\{.*?\}) -->/;

/** Only a comment written by the line's own app counts. */
export function readCounters(comments: Comment[], appLogin: string): Counters {
  for (const c of comments) {
    const m = c.author === appLogin ? MARKER.exec(c.body) : null;
    if (m) return { ...emptyCounters(), ...(JSON.parse(m[1]!) as Partial<Counters>) };
  }
  return emptyCounters();
}

export const isCounterComment = (c: Comment, appLogin: string) => c.author === appLogin && MARKER.test(c.body);

export function renderCounters(c: Counters): string {
  const minutes = c.startedAt && c.finishedAt ? Math.round((Date.parse(c.finishedAt) - Date.parse(c.startedAt)) / 60000) : undefined;
  const lines = [
    `Requests: ${c.requests}`,
    `Tokens: ${c.tokens}`,
    `Coder level: ${c.level}, failed tries at it: ${c.tries}`,
    `Fix tries: ${c.fixTries}`,
    `Reworks: ${c.reworks}`,
    `Rejections: ${c.rejections}`,
    `Duration: ${minutes === undefined ? 'not finished' : `${minutes} min`}`,
    `Outcome: ${c.outcome ?? 'in progress'}`,
    ...(c.runs?.length ? [`Starts: ${c.runs.map((r, i) => `[${i + 1}](${r})`).join(', ')}`] : []),
  ];
  return `<!-- assembly-line:counters ${JSON.stringify(c).replace(/>/g, '\\u003e')} -->\n**Assembly line**\n\n${lines.join('\n')}`;
}
