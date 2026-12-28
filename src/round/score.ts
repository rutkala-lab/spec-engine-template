import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { causes } from '../lessons.js';
import type { Start } from '../stations.js';
import { readTicket } from '../ticket/format.js';
import { latest, type Batch } from './round.js';

/**
 * How good the coder and the preparation were in one round, counted from its saved batches. The owner's goal is that the
 * coder works alone (28 Dec 2026), so the numbers are those that show it: how many issues it got, at which try they
 * passed, why the others did not, and which of them held up how many.
 */
export interface Score {
  chosen: number;
  /** passed without a question to the coder: files divided by a script, prepared texts, saved answers */
  alone: number;
  asked: number;
  /** how many passed with their own first, second, … answer */
  at: number[];
  missed: { issue: string; tries: number; why: string }[];
  holding: { issue: string; others: number }[];
  waiting: number;
}

const id = (s: Start) => s.title.split(':')[0]!;
const asks = (s?: Start) => s?.counters.requests ?? 0;

export function scoreOf(folder = 'in'): Score {
  const files = readdirSync(folder).flatMap((name) => {
    const step = /^round-\d+-(\d+)-(a|b-\d+)$/.exec(name);
    return step ? [{ step: Number(step[1]), name }] : [];
  }).sort((a, b) => a.step - b.step || a.name.localeCompare(b.name, 'en', { numeric: true }));
  const until = (step: number) => latest(files.filter((f) => f.step <= step).map((f) => JSON.parse(readFileSync(join(folder, f.name, 'batch.json'), 'utf8')) as Batch)).starts;
  const before = new Map(until(0).map((s) => [s.issue, s]));
  const steps = [...new Set(files.map((f) => f.step))].filter((n) => n >= 1 && n <= 6);
  const states = steps.map((n) => new Map(until(n).map((s) => [s.issue, s])));
  const end = states.at(-1) ?? before;
  const starts = [...end.values()];
  const good = (s?: Start) => s?.result === 'passed';
  const asked = starts.filter((s) => asks(s) > asks(before.get(s.issue)));
  // An issue that waited for others joins at a later try of the round, so its tries are counted from its own first question.
  const own = asked.filter(good).map((s) => states.filter((now, i) => asks(now.get(s.issue)) > asks((states[i - 1] ?? before).get(s.issue))).length);
  const at = states.map((_, i) => own.filter((n) => n === i + 1).length);
  const needs = new Map(starts.map((s) => [s.issue, readTicket(s.body).ticket.blockedBy]));
  const holds = (issue: number, seen = new Set<number>()): Set<number> => {
    for (const [n, all] of needs) if (all.includes(issue) && !seen.has(n) && !good(end.get(n))) holds(n, seen.add(n));
    return seen;
  };
  const left = starts.filter((s) => !good(s));
  const waiting = left.filter((s) => needs.get(s.issue)!.some((n) => end.has(n) && !good(end.get(n))));
  return {
    chosen: starts.length, alone: starts.filter((s) => good(s) && !asked.includes(s)).length, asked: asked.length, at,
    missed: asked.filter((s) => !good(s)).map((s) => ({
      issue: id(s), tries: s.failures.length,
      why: s.result === 'for-architect' && s.why[0] ? s.why[0] : [...causes(s.failures.at(-1)?.failed ?? s.why[0] ?? '').values()][0] ?? '',
    })),
    holding: left.filter((s) => !waiting.includes(s)).map((s) => ({ issue: id(s), others: holds(s.issue).size })).filter((h) => h.others > 0).sort((a, b) => b.others - a.others).slice(0, 10),
    waiting: waiting.length,
  };
}

const share = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)}%` : 'none');
const cell = (text: string) => text.replace(/[|`]/g, "'").replace(/\s+/g, ' ').slice(0, 220);
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);

export function scoreText(s: Score): string[] {
  return [
    '### How well the coder worked alone', '',
    `- The coder got **${s.asked}** of ${s.chosen} issues. ${s.alone} passed without it, ${s.waiting} waited for others.`,
    `- **${share(s.at[0] ?? 0, s.asked)}** passed at the first try, **${share(sum(s.at.slice(0, 3)), s.asked)}** within three, ${share(sum(s.at), s.asked)} in the end (${s.at.map((n, i) => `try ${i + 1}: ${n}`).join(', ')}).`,
    ...(s.holding.length ? [`- Held up most others: ${s.holding.map((h) => `${h.issue} (${h.others})`).join(', ')}.`] : []),
    ...(s.missed.length ? ['', '| Not passed | Failed tries | Why |', '| :--- | :--- | :--- |', ...s.missed.map((m) => `| ${m.issue} | ${m.tries} | ${cell(m.why)} |`)] : []), '',
  ];
}
