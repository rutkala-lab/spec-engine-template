import type { BacklogTicket } from '../import.js';
import type { Plan } from '../plan.js';
import { isProof, waitingOf } from '../review/proof.js';

export class NotReady extends Error {}

/** Rounds at the end for what an earlier round could not finish. */
const MORE = 3;
/** A round of the plan may be too large for one job, and the first one is small, so that a fault of the line shows early. */
const FIRST = 30;
const LARGEST = 80;

/** The rounds of the plan as the run does them. Issues of one round do not wait for each other, so a round may be cut anywhere. */
export function cut(rounds: number[][]): number[][] {
  const parts: number[][] = [];
  for (const round of rounds) for (let i = 0; i < round.length;) {
    const size = parts.length ? LARGEST : FIRST;
    parts.push(round.slice(i, i + size));
    i += size;
  }
  return parts;
}

/** Every test of the backlog that is not written yet. The run does not start while there is one (owner, 27 Dec 2026). */
export function missingTests(tickets: BacklogTicket[], done: Set<string>, has: (path: string) => boolean): string[] {
  return tickets.filter((t) => !done.has(t.ticket_id)).flatMap((t) => t.target_files.filter((f) => isProof(f) && !has(waitingOf(f, t.ticket_id, has))).map((f) => `${t.ticket_id}: ${f}`));
}

/**
 * The product's own workflow, written from the plan of its backlog: one run holds every issue. A round takes its own
 * issues and those the round before left open.
 */
export function buildWorkflow(version: string, plan: Plan, numbers: Record<string, number>, python = '3.12', kind = 'Full run'): string {
  if (!/^[0-9a-f]{40}$/.test(version)) throw new Error(`the version of the line is a full commit, not "${version}"`);
  if (!/^[\d.]+$/.test(python)) throw new Error(`not a version of Python: ${python}`);
  const number = (id: string) => {
    if (!numbers[id]) throw new NotReady(`${id} is no issue yet; the backlog has to be imported first`);
    return numbers[id];
  };
  const own = cut(plan.rounds.map((r) => r.write.map(number)));
  const rounds = [...own, ...Array.from({ length: MORE }, (): number[] => [])];
  const all = plan.rounds.flatMap((r) => r.write.map(number));
  const at = 'rutkala/spec-engine-template/.github/workflows';
  const job = (own: number[], i: number) => `  round${i + 1}:
    name: Round ${i + 1}${own.length ? `, ${own.length} issues` : ', what is left'}
${i ? `    needs: round${i}\n    if: \${{ !cancelled() && needs.round${i}.result == 'success'${own.length ? '' : ` && needs.round${i}.outputs.left != ''`} }}\n` : ''}    uses: ${at}/round.yml@${version}  # version of the line
    with:
      line-ref: ${version}
      app-client-id: \${{ vars.ORG_BOT_CLIENT_ID }}
      round: '${String(i + 1).padStart(2, '0')}'
      issues: '${[...(i ? [`\${{ needs.round${i}.outputs.left }}`] : []), ...own].join(' ')}'
      python: '${python}'
${own.length ? '      sparing: true  # the stored tables are built only when many issues need it\n' : ''}    secrets:
      APP_PRIVATE_KEY: \${{ secrets.ORG_BOT_PRIVATE_KEY }}
      GEMINI_API_KEY: \${{ secrets.GEMINI_API_KEY }}
`;
  return `# Written by the assembly line from the plan of the backlog (src/round/workflow.ts there). One run builds all of it:
# ${all.length} issues in ${own.length} rounds. It is done when every issue is closed. A change of the backlog writes this file again.
name: build the backlog
run-name: '${kind}, ${all.length} issues'
on:
  workflow_dispatch:
permissions:
  contents: read
  actions: write # the step to the live product starts the product's own runs around a change of stored tables
concurrency:
  group: line-build
  cancel-in-progress: false
jobs:
${rounds.map(job).join('')}  end:
    name: Every issue is closed
    needs: [${rounds.map((_, i) => `round${i + 1}`).join(', ')}]
    if: \${{ !cancelled() }}
    uses: ${at}/round-end.yml@${version}  # version of the line
    with:
      line-ref: ${version}
      app-client-id: \${{ vars.ORG_BOT_CLIENT_ID }}
      issues: '${all.join(' ')}'
    secrets:
      APP_PRIVATE_KEY: \${{ secrets.ORG_BOT_PRIVATE_KEY }}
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
          last=$(gh api "$api/actions/workflows/build.yml/runs?per_page=1" --jq '.workflow_runs[0].conclusion // empty')
          waiting=$(gh api "$api/issues?state=open&labels=line:waiting-quota&per_page=100" --jq length)
          echo "last run: \${last:-none}, waiting for the free limit: $waiting"
          if [ "$last" = failure ] && [ "$waiting" != 0 ]; then gh api -X POST "$api/actions/workflows/build.yml/dispatches" -f ref=main; fi
`;
