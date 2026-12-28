import type { Start } from '../stations.js';
import type { Issue } from '../github.js';
import { stateOf } from '../state.js';
import { readTicket } from '../ticket/format.js';

/** Where an issue stands on the assembly line, in the order of the belt. */
export const PLACES = ['waits', 'later', 'limit', 'part', 'again', 'writing', 'testing', 'passed', 'written', 'live', 'claude', 'owner'] as const;
export type Place = (typeof PLACES)[number];

export interface Job { name: string; status: string; conclusion: string | null }
type StepState = 'done' | 'now' | 'open' | 'failed';
export interface Step { name: string; state: StepState }
export interface Holder { issue: number; title: string; behind: number }
export interface Picture {
  places: Record<Place, number[]>;
  /** undefined when no run is going */
  round?: { number: number; steps: Step[] };
  holders: Holder[];
}

/** The saved files of a round are named round-<round>-<try>-<a or b>[-<worker>]; b is the test of what a wrote. */
export function newest(names: string[]): { round: number; files: string[] } {
  const found = names.flatMap((name) => {
    const m = /^round-(\d+)-(\d+)-([ab])(?:-\d+)?$/.exec(name);
    return m ? [{ name, round: Number(m[1]), at: Number(m[2]) * 2 + (m[3] === 'b' ? 1 : 0) }] : [];
  });
  const round = Math.max(0, ...found.map((f) => f.round));
  return { round, files: found.filter((f) => f.round === round).sort((x, y) => x.at - y.at || x.name.localeCompare(y.name)).map((f) => f.name) };
}

/** GitHub may start a schedule hours late, so the drawing itself watches for the next run, up to a day after the last one. */
const WATCH = 24 * 3600_000;
export type Mode = 'going' | 'watch' | 'quiet';
export const modeOf = (run: { status: string; updated_at: string } | undefined, now: number): Mode => (!run ? 'quiet' : run.status !== 'completed' ? 'going' : now - Date.parse(run.updated_at) < WATCH ? 'watch' : 'quiet');

const TRIES = 6;
const stateOfJobs = (jobs: Job[]): StepState => {
  if (jobs.some((j) => j.status === 'completed' && !['success', 'skipped'].includes(j.conclusion ?? ''))) return 'failed';
  if (jobs.length && jobs.every((j) => j.status === 'completed')) return 'done';
  return jobs.some((j) => j.status === 'in_progress' || j.status === 'completed') ? 'now' : 'open';
};

/** The steps of the newest round that has started. GitHub lists a job only when its turn comes, so what is not listed is still open. */
export function roundOf(jobs: Job[]): Picture['round'] {
  const numbers = jobs.flatMap((j) => /^Round (\d+) \//.exec(j.name)?.[1] ?? []).map(Number);
  if (!numbers.length) return undefined;
  const number = Math.max(...numbers);
  const mine = jobs.filter((j) => j.name.startsWith(`Round ${number} /`)).map((j) => ({ ...j, name: j.name.replace(/^Round \d+ \/ /, '').toLowerCase() }));
  const of = (test: RegExp) => stateOfJobs(mine.filter((j) => test.test(j.name)));
  const steps: Step[] = [{ name: 'Choose', state: of(/^(open|choose)/) }, { name: 'Check', state: of(/^(review|check)/) }];
  for (let i = 1; i <= TRIES; i++) {
    const one = mine.filter((j) => j.name.replace(' ', '').startsWith(`try${i}`));
    const state = stateOfJobs(one);
    // The tests come after the answers, so a try with answers alone is not finished.
    steps.push({ name: `Try ${i}`, state: state === 'done' && !one.some((j) => / test/.test(j.name)) ? 'now' : state });
  }
  steps.push({ name: 'Test together', state: of(/^(group|test together)/) }, { name: 'Save', state: of(/^(close|save)/) }, { name: 'Go live', state: of(/^(land|go live)/) });
  // A round needs fewer tries when everything passed earlier; those are over too.
  const last = steps.findLastIndex((s) => s.state !== 'open');
  steps.forEach((s, i) => { if (i < last && s.state !== 'failed') s.state = 'done'; });
  return { number, steps };
}

/**
 * Puts every issue of the line at its place. The label says what is settled; the saved files of the running round say
 * more about the issues in it. `first` is the round as it began, `now` the newest result of each of its issues.
 */
export function pictureOf(issues: Issue[], first: Start[], now: Map<number, Start>, jobs: Job[]): Picture {
  const places = Object.fromEntries(PLACES.map((p) => [p, [] as number[]])) as Picture['places'];
  const mine = issues.filter((i) => { const s = stateOf(i.labels); return s && s !== 'ignored'; }).sort((x, y) => x.number - y.number);
  const at = new Map(mine.map((i) => [i.number, i]));
  const settled = (n: number) => { const i = at.get(n); return !i || i.closed === true || ['written', 'merged', 'live'].includes(stateOf(i.labels)!); };
  const begun = new Map(first.map((s) => [s.issue, s]));
  const blockers = new Map(mine.map((i) => [i.number, readTicket(i.body).ticket.blockedBy]));
  const placeOf = (i: Issue): Place => {
    const state = stateOf(i.labels)!;
    if (state === 'live' || i.closed) return 'live';
    if (state === 'written' || state === 'merged') return 'written';
    const s = now.get(i.number);
    if (s?.result === 'passed') return 'passed';
    if (s?.result === 'for-architect' || (!s && state === 'for-architect')) return 'claude';
    if (!s && state === 'waiting-owner') return 'owner';
    if (s?.result === 'waiting-quota' || (!s && state === 'waiting-quota')) return 'limit';
    if (s) {
      if ((s.needs ?? []).some((n) => now.get(n)?.result !== 'passed')) return 'part';
      if (s.answer) return 'testing';
      return s.failures.length > (begun.get(i.number)?.failures.length ?? 0) ? 'again' : 'writing';
    }
    return blockers.get(i.number)!.some((b) => !settled(b)) ? 'waits' : 'later';
  };
  for (const i of mine) places[placeOf(i)].push(i.number);

  const behind = new Map<number, number[]>();
  for (const i of mine) if (!settled(i.number)) for (const b of blockers.get(i.number)!) behind.set(b, [...(behind.get(b) ?? []), i.number]);
  const all = (n: number, seen = new Set<number>()): Set<number> => {
    for (const x of behind.get(n) ?? []) if (!seen.has(x)) all(x, seen.add(x));
    return seen;
  };
  const holders = mine.filter((i) => !settled(i.number)).map((i) => ({ issue: i.number, title: i.title.replace(/^[A-Z]+-\d+: /, ''), behind: all(i.number).size }))
    .filter((h) => h.behind).sort((x, y) => y.behind - x.behind || x.issue - y.issue).slice(0, 3);
  const round = roundOf(jobs);
  return { places, holders, ...(round ? { round } : {}) };
}
