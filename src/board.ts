import type { App } from './app.js';
import { stateLabel, stateOf, readCounters, type Counters, type Level, type State } from './state.js';
import { readTicket } from './ticket/format.js';
import { HttpError, type Issue } from './github.js';
import { pictureFor } from './picture/where.js';
import { PICTURE } from './round/workflow.js';

export const TITLE = 'Assembly line: board and numbers';
/** The list of tickets holds only issues with a label of a state, so the board needs one; without it every step wrote a new board. */
const LABEL = stateLabel('ignored');
const DATA = /<!-- assembly-line:numbers (\[.*?\]) -->/;

/** One finished ticket in short, kept in the board itself, so that its comments are read only once. */
type Row = [number: number, level: Level, reworks: number, failed: number, corrections: number, l1: number, l2: number, l3: number];

const rowOf = (n: number, c: Counters): Row => [n, c.level, c.reworks, c.fixTries, c.corrections, c.levelTokens?.[1] ?? 0, c.levelTokens?.[2] ?? 0, c.levelTokens?.[3] ?? 0];

const WORDS: [State, string][] = [
  ['working', 'At work'], ['waiting-owner', 'Waits for the owner'], ['for-architect', 'With the architect'], ['waiting-quota', 'Waits for the free limit'], ['merged', 'Merged, live check running'],
];

const table = (head: string[], rows: (string | number)[][]) => [`| ${head.join(' | ')} |`, `| ${head.map((_, i) => (i ? '---:' : ':---')).join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');

export function render(issues: Issue[], rows: Row[], repository: string, picture = false): string {
  const mine = issues.flatMap((i) => { const state = stateOf(i.labels); return state && state !== 'ignored' ? [{ ...i, state, module: readTicket(i.body).ticket.module || 'other' }] : []; });
  const of = (state: State) => mine.filter((i) => i.state === state);
  const now = WORDS.flatMap(([state, words]) => (of(state).length ? [`**${words}:** ${of(state).map((i) => `#${i.number}`).join(', ')}`] : []));
  const modules = [...new Set(mine.map((i) => i.module))].sort();
  const sum = (at: number) => rows.reduce((n, r) => n + r[at]!, 0);
  const levels = ([[1, 'The cheap model, first tries'], [2, 'Second level'], [3, 'Claude']] as [Level, string][]).map(([level, name]) => [name, rows.filter((r) => r[1] === level).length, sum(level + 4)]);
  return [
    ...(picture ? [pictureFor(repository).join('\n').trim()] : []),
    `Written by script after every step. ${of('live').length} of ${mine.length} issues are live.`,
    now.join('\n\n') || 'Nothing is at work.',
    `**Waits for its turn:** ${of('inbox').length + of('ready').length}`,
    '## By module', table(['Module', 'Live', 'All'], modules.map((m) => [m, mine.filter((i) => i.module === m && i.state === 'live').length, mine.filter((i) => i.module === m).length])),
    `## Numbers of the ${rows.length} finished issues`,
    table(['What', 'Number'], [
      ['Merged at the first try', rows.filter((r) => !r[2] && !r[3]).length], ['Reworks of an issue', sum(2)], ['Failed tries', sum(3)], ['Corrected by the architect', sum(4)],
    ]),
    table(['Coder', 'Issues finished', 'Tokens'], levels),
    `[All issues of the line](https://github.com/${repository}/issues?q=label%3Aline%3Aworking)`,
    `<!-- assembly-line:numbers ${JSON.stringify(rows)} -->`,
  ].join('\n\n');
}

/** Rewrites the one issue. A failure here never stops a ticket: it is only in the log. */
export async function updateBoard(a: App, repository: string): Promise<void> {
  try {
    const issues = await a.gh.listTickets();
    const isBoard = (i: Issue) => i.title === TITLE && i.author === a.login;
    let board = issues.find(isBoard);
    if (!board) {
      board = (await a.gh.listIssues()).filter(isBoard).sort((x, y) => x.number - y.number)[0]; // somebody took its label away
      if (board) await a.gh.setLabels(board.number, [...board.labels, LABEL]);
    }
    const rows = JSON.parse(DATA.exec(board?.body ?? '')?.[1] ?? '[]') as Row[];
    const live = issues.filter((i) => stateOf(i.labels) === 'live');
    const known = new Set(rows.map((r) => r[0]));
    // One that was undone after it was live counts again when it is finished.
    const next = rows.filter((r) => live.some((i) => i.number === r[0]));
    for (const i of live) if (!known.has(i.number)) next.push(rowOf(i.number, readCounters(await a.gh.listComments(i.number), a.login)));
    // A product whose issues go one by one has no run to draw.
    const picture = await a.call('GET', `/repos/${repository}/contents/${PICTURE}`).then(() => true, (e: unknown) => !(e instanceof HttpError && e.status === 404));
    const text = render(issues, next, repository, picture);
    if (board) await a.gh.setBody(board.number, text);
    else await a.gh.createIssue(TITLE, text, [LABEL]);
  } catch (e) {
    console.log(`::warning::the board was not updated: ${(e as Error).message}`);
  }
}
