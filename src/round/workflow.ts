import { TRIAL } from '../control/stop.js';
import { posix } from 'node:path';
import { toTicket, type BacklogTicket } from '../import.js';
import { merge3 } from '../merge3.js';
import type { Plan } from '../plan.js';
import { changeOf, isProof, isSteps, waitingOf } from '../review/proof.js';
import { fault, LIMITS } from '../review/rules.js';
import { plain, sizeReview } from '../review/technical.js';
import { partnersOf } from './together.js';

export class NotReady extends Error {}

/** Every round takes what is open and chooses by the plan what can be written then; one after the last closed issue is left out. */
const ROUNDS = 13;
const AT = 'rutkala-lab/spec-engine-template/.github/workflows';
const NAME = 'build the backlog';
export const PICTURE = '.github/workflows/picture.yml';
/** These build the stored tables however few issues wait for them. */
const LAST = 3;

/**
 * One part of a backlog: the issues with these ids or of these modules, and everything they wait for or go live with that is not live yet.
 * Without names it is the whole backlog.
 */
export function partOf(tickets: BacklogTicket[], names?: string[], live: Set<string> = new Set()): BacklogTicket[] {
  if (!names) return tickets;
  const by = new Map(tickets.map((t) => [t.ticket_id, t]));
  const unknown = names.filter((n) => !by.has(n) && !tickets.some((t) => t.module === n));
  if (unknown.length) throw new Error(`no issue and no module of the backlog: ${unknown.join(', ')}`);
  const part = new Set(tickets.filter((t) => names.includes(t.ticket_id) || names.includes(t.module)).map((t) => t.ticket_id));
  const partners = partnersOf(tickets.map((t) => [t.ticket_id, t.lands_with ?? []] as const));
  for (const id of part) if (!live.has(id)) for (const d of [...(by.get(id)?.depends_on ?? []), ...partners(id)]) if (!live.has(d)) part.add(d);
  return tickets.filter((t) => part.has(t.ticket_id));
}

/** Every test and every text of a document of the backlog that is not written yet. No coder writes them. The run of its part does not start while there is one (owner, 27 Dec 2026). */
export function missingTests(tickets: BacklogTicket[], done: Set<string>, has: (path: string) => boolean): string[] {
  return tickets.filter((t) => !done.has(t.ticket_id)).flatMap((t) => t.target_files.filter((f) => (isProof(f) && !has(waitingOf(f, t.ticket_id, has))) || (changeOf(f) && !has(waitingOf(changeOf(f)!, t.ticket_id, has)) && !has(`.assembly/solved/${t.ticket_id}/${f}`))).map((f) => `${t.ticket_id}: ${f}`));
}

/**
 * Issues with scenarios that name no check at all. The line would hand each of them back to the architect in the middle of
 * the run (C-01). A divided file behaves as before, so the product's own tests decide there.
 */
export const withoutCheck = (tickets: BacklogTicket[]): string[] => tickets.filter((t) => t.acceptance_criteria_gherkin.length && !t.divide?.length && !t.target_files.some(isProof)).map((t) => t.ticket_id);

/** The texts of the shared programs that a check loads, and of those that these load. */
function helpersOf(path: string, text: string, has: (path: string) => boolean, read: (path: string) => string, seen = new Set<string>()): string[] {
  const python = [...text.matchAll(/^\s*(?:from\s+([\w.]+)\s+import\s+([\w, ]+)|import\s+([\w.]+))/gm)].flatMap((m) => (m[3] ? [m[3]] : [m[1]!, ...m[2]!.split(',').map((n) => `${m[1]}.${n.trim().split(' ')[0]}`)])).map((n) => `${n.replaceAll('.', '/')}.py`);
  const node = [...text.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)].map((m) => posix.join(posix.dirname(path), m[1]!));
  return [...python, ...node].filter((f) => /(^|\/)proof\//.test(f) && !seen.has(f) && has(f)).flatMap((f) => (seen.add(f), [read(f), ...helpersOf(f, read(f), has, read, seen)]));
}

/**
 * What no answer could pass, found before the run and not one round later. `lacks`: a check without the exact result of an
 * example of its issue; the run does not start. `early`: a check that names a file which only a later issue writes. Its notes
 * may name such a file rightly, so the architect looks at these.
 */
export function unfitTests(tickets: BacklogTicket[], done: Set<string>, has: (path: string) => boolean, read: (path: string) => string): { lacks: string[]; early: string[] } {
  const by = new Map(tickets.map((t) => [t.ticket_id, t]));
  const writers = new Map<string, string[]>();
  for (const t of tickets) for (const f of t.target_files) if (!/(^|\/)proof\//.test(f) && !has(f)) writers.set(f, [...(writers.get(f) ?? []), t.ticket_id]);
  const below = (id: string) => behind(by, id);
  const lacks: string[] = [];
  const early: string[] = [];
  for (const t of tickets.filter((x) => !done.has(x.ticket_id))) {
    const checks = t.target_files.filter(isProof).map((f) => [f, waitingOf(f, t.ticket_id, has)] as const).filter(([, w]) => has(w)).map(([f, w]) => [f, read(w)] as const);
    if (!checks.length) continue;
    const texts = checks.map(([, text]) => plain(text));
    // What the check takes from its helpers counts as its own.
    const whole = checks.map(([f, text]) => [f, [text, ...helpersOf(f, text, has, read)].join('\n')] as const);
    lacks.push(...t.acceptance_criteria_gherkin.flatMap((s) => s.examples.filter((e) => !texts.some((x) => x.includes(plain(e.result)))).map((e) => `${t.ticket_id}: the check of ${s.id} does not hold the result: ${e.result}`)));
    const first = below(t.ticket_id);
    early.push(...whole.flatMap(([f, text]) => [...writers].filter(([m, ids]) => text.includes(m) && names(text, m) && !ids.some((i) => first.has(i))).map(([m, ids]) => `${t.ticket_id}: ${f} names ${m}, which only ${ids.join(', ')} writes later`)));
  }
  return { lacks, early };
}
/** The issue itself and all that it waits for, directly or behind others. */
function behind(by: Map<string, BacklogTicket>, id: string, found = new Set([id])): Set<string> {
  for (const n of by.get(id)?.depends_on ?? []) if (!found.has(n)) behind(by, n, found.add(n));
  return found;
}

/**
 * Issues that are over the limits of size on the product of today. Files grow when issues go live, so a backlog that was
 * inside the limits when it was accepted can be over them later (29 Dec 2026: 15 issues). The run does not start while there
 * is one. An issue with a ready answer asks nobody, so its size does not matter.
 */
export function grownTooLarge(tickets: BacklogTicket[], done: Set<string>, generated: string[], has: (path: string) => boolean, read: (path: string) => string, size: (path: string) => number): string[] {
  return tickets.filter((t) => !done.has(t.ticket_id) && !has(`.assembly/solved/${t.ticket_id}`)).flatMap((t) => {
    const waits = (f: string) => waitingOf(f, t.ticket_id, has);
    const long = t.target_files.filter((f) => isProof(f) && has(waits(f))).reduce((sum, f) => sum + read(waits(f)).length, 0);
    return [
      ...sizeReview(toTicket(t, []), size, generated, (f) => has(waits(f))),
      ...(long >= LIMITS.checkChars ? [fault('C-04', `characters of the check: ${long}, the limit is ${LIMITS.checkChars}`)] : []),
    ].map((f) => `${t.ticket_id}: ${f}`);
  });
}

/**
 * Ready answers that hold the same file. `unordered`: no link says which comes first, so the one that lands last would
 * decide by chance; the run does not start. `lost`: the later one lacks lines that the earlier one adds. It may do so on
 * purpose, so the architect looks at these. Steps of a list are joined, never replaced.
 */
export function clashes(tickets: BacklogTicket[], done: Set<string>, has: (path: string) => boolean, read: (path: string) => string, onto: (ticket: string, file: string) => string | undefined = () => undefined): { unordered: string[]; lost: string[] } {
  const by = new Map(tickets.map((t) => [t.ticket_id, t]));
  const held = new Map<string, string[]>();
  for (const t of tickets) if (!done.has(t.ticket_id)) for (const f of new Set(t.target_files)) if (!isSteps(f) && has(`.assembly/solved/${t.ticket_id}/${f}`)) held.set(f, [...(held.get(f) ?? []), t.ticket_id]);
  const unordered: string[] = [];
  const lost: string[] = [];
  for (const [file, ids] of held) for (const [i, a] of ids.entries()) for (const b of ids.slice(i + 1)) {
    const [first, later] = behind(by, b).has(a) ? [a, b] : behind(by, a).has(b) ? [b, a] : [];
    if (!first || !later) {
      unordered.push(`${file}: ${a} and ${b}, and no link says which comes first`);
      continue;
    }
    // The line takes the changes of both, as long as they do not touch the same place (broughtUp in src/stations.ts).
    const old = onto(later, file);
    if (old !== undefined && merge3(old, read(`.assembly/solved/${first}/${file}`), read(`.assembly/solved/${later}/${file}`)) !== undefined) continue;
    const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);
    const known = new Set([...(has(file) ? lines(read(file)) : []), ...lines(read(`.assembly/solved/${later}/${file}`))]);
    const gone = lines(read(`.assembly/solved/${first}/${file}`)).filter((l) => !known.has(l));
    if (gone.length) lost.push(`${file}: ${later} comes after ${first} and lacks ${gone.length} of its new lines, the first is: ${gone[0]!.slice(0, 120)}`);
  }
  return { unordered, lost };
}
const names = (text: string, path: string) => new RegExp(`(?<![\\w/])${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w/])`).test(text);

/**
 * The product's own workflow, written from the plan of its backlog: one run holds every issue. A round gets all that
 * are open and starts those whose needs are written, the ones that hold up most others first (openRound).
 */
export function buildWorkflow(version: string, plan: Plan, numbers: Record<string, number>, python = '3.12', paid = false, left: string[] = []): string {
  if (!/^[0-9a-f]{40}$/.test(version)) throw new Error(`the version of the line is a full commit, not "${version}"`);
  if (!/^[\d.]+$/.test(python)) throw new Error(`not a version of Python: ${python}`);
  const number = (id: string) => {
    if (!numbers[id]) throw new NotReady(`${id} is no issue yet; the backlog has to be imported first`);
    return numbers[id];
  };
  const rounds = Array.from({ length: ROUNDS }, (_, i) => i);
  const all = plan.rounds.flatMap((r) => r.write.map(number));
  // Imported issues are named by their number; one that is not imported yet by its id.
  const outside = left.map((id) => (numbers[id] ? `#${numbers[id]}` : id));
  const kind = left.length ? `Part of the backlog, ${all.length} of ${all.length + left.length} open issues` : `Full run, ${all.length} issues`;
  const job = (i: number) => `  round${i + 1}:
    name: Round ${i + 1}
${i ? `    needs: round${i}\n    if: \${{ !cancelled() && needs.round${i}.result == 'success' && needs.round${i}.outputs.left != '' && inputs.first == '' }}\n` : ''}    uses: ${AT}/round.yml@${version}  # version of the line
    with:
      line-ref: ${version}
      app-client-id: \${{ vars.ORG_BOT_CLIENT_ID }}
      round: '${String(i + 1).padStart(2, '0')}'
      issues: '${i ? `\${{ needs.round${i}.outputs.left }}` : all.join(' ')}'
${i ? '' : `      first: \${{ inputs.first }}\n`}      python: '${python}'
    secrets:
      APP_PRIVATE_KEY: \${{ secrets.ORG_BOT_PRIVATE_KEY }}
${paid ? `      CLAUDE_SIGN: \${{ vars.ANTHROPIC_FEDERATION_RULE_ID }} \${{ vars.ANTHROPIC_ORGANIZATION_ID }} \${{ vars.ANTHROPIC_SERVICE_ACCOUNT_ID }} \${{ vars.ANTHROPIC_WORKSPACE_ID }}  # as a secret, so that GitHub hides it in the log\n` : `      GEMINI_API_KEY: \${{ secrets.GEMINI_API_KEY }}\n`}`;
  // What a round wrote goes live while the next round is written, one landing after the other.
  // The first one takes what an earlier run left written, so it waits for nothing.
  const landing = (i: number) => `  live${i}:
    name: Go live ${i}
${i ? `    needs: [round${i}, live${i - 1}]
    if: \${{ !cancelled() && needs.round${i}.result == 'success' }}
` : ''}    uses: ${AT}/round-land.yml@${version}  # version of the line
    with:
      line-ref: ${version}
      app-client-id: \${{ vars.ORG_BOT_CLIENT_ID }}
      issues: '${all.join(' ')}'
${i === 1 ? `      sparing: \${{ inputs.first == '' }}  # after a trial nothing more comes, so the stored tables are built for a few issues too\n` : i <= ROUNDS - LAST ? '      sparing: true  # the stored tables are built only when many issues need it\n' : ''}    secrets:
      APP_PRIVATE_KEY: \${{ secrets.ORG_BOT_PRIVATE_KEY }}
`;
  return `# Written by the assembly line from the plan of the backlog (src/round/workflow.ts there). One run builds ${left.length ? 'one part of it' : 'all of it'}:
# ${all.length} issues, each in the first round that finds what it needs. It is done when every one of them is closed.${left.length ? `
# Not in this part, ${left.length} open issues: ${outside.join(' ')}
#` : ''} A change of the backlog writes this file again.
name: ${NAME}
run-name: \${{ inputs.first != '' && format('${TRIAL} {0} issues', inputs.first) || '${kind}' }}
on:
  workflow_dispatch:
    inputs:
      first:
        description: Only the first N issues, in one round, for a trial (empty for all)
        type: string
        default: ''
permissions:
  contents: read
  actions: write # the step to the live product starts the product's own runs around a change of stored tables
  id-token: write # the proof of this run for the paid coder (round-try.yml); no other job asks for it
concurrency:
  group: line-build
  cancel-in-progress: false
jobs:
${landing(0)}${rounds.map((i) => job(i) + landing(i + 1)).join('')}  end:
    name: Every issue ${left.length ? 'of this part ' : ''}is closed
    needs: [${['live0', ...rounds.flatMap((i) => [`round${i + 1}`, `live${i + 1}`])].join(', ')}]
    if: \${{ !cancelled() && inputs.first == '' }}
    uses: ${AT}/round-end.yml@${version}  # version of the line
    with:
      line-ref: ${version}
      app-client-id: \${{ vars.ORG_BOT_CLIENT_ID }}
      issues: '${all.join(' ')}'
${left.length ? `      left-out: '${outside.join(' ')}'\n` : ''}    secrets:
      APP_PRIVATE_KEY: \${{ secrets.ORG_BOT_PRIVATE_KEY }}
`;
}

/** Draws the run while it is going, into the product's own repository. GitHub starts it with every run of the backlog. */
export function pictureWorkflow(version: string): string {
  if (!/^[0-9a-f]{40}$/.test(version)) throw new Error(`the version of the line is a full commit, not "${version}"`);
  return `# Written by the assembly line (src/round/workflow.ts there). Draws where every issue stands, every few minutes while a run is going,
# and puts the picture on the branch "picture" of this repository. It starts with every run of the backlog; no AI, and no key of the line.
name: picture of the line
on:
  workflow_run:
    workflows: ['${NAME}']
    types: [requested]
  workflow_dispatch:
permissions:
  contents: write # only for the branch "picture"
  actions: write # reads the run, and starts its own successor, because a job may last six hours at most
  issues: read
concurrency:
  group: picture
  cancel-in-progress: false
jobs:
  draw:
    name: Draw
    uses: ${AT}/picture.yml@${version}  # version of the line
    with:
      line-ref: ${version}
`;
}

/** The free limit of the model starts again every day; then a new run takes the issues that wait for it, with what depends on them. */
export const resumeWorkflow = (): string => `# Written by the assembly line (src/round/workflow.ts there). Goes on with the backlog after a used up daily limit.
name: go on with the backlog
on:
  schedule:
    - cron: '20 8,14,20 * * *'
  workflow_dispatch:
permissions:
  actions: write
  issues: read
jobs:
  go-on:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - env:
          GH_TOKEN: \${{ github.token }}
        run: |
          api="repos/$GITHUB_REPOSITORY"
          last=$(gh api "$api/actions/workflows/build.yml/runs?per_page=1" --jq '.workflow_runs[0] | select((.display_title // "" | startswith("${TRIAL}")) | not) | .conclusion // empty')
          waiting=$(gh api "$api/issues?state=open&labels=line:waiting-quota&per_page=100" --jq length)
          echo "last run: \${last:-none}, waiting for the free limit: $waiting"
          if [ "$last" = failure ] && [ "$waiting" != 0 ]; then gh api -X POST "$api/actions/workflows/build.yml/dispatches" -f ref=main; fi
`;
