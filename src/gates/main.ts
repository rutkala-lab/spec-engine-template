import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { main as reviewBacklog } from '../review/backlog.js';
import { compareElements, loadSets, printComparison } from '../review/elements.js';
import { printStudy, reviewFeasibility } from '../review/feasibility.js';
import { readTree } from '../review/tree.js';
import { checkContent, type Facts } from './content.js';
import { checkOrder, seal, STEPS, type State, type StepName } from './steps.js';

const USAGE = `usage: close <step> | check   --repo <folder> --change <folder in the repo> --issues <file with open issue numbers> [--finished <file with the ids of merged tickets>] [--answered <file with the ids of written tickets>]
  close: [--words <the owner's words> --link <message> --date <yyyy-mm-dd>]   check: [--base <git ref of main>]`;

export function main(args: string[]): number {
  const { values: v, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { repo: { type: 'string', default: '.' }, change: { type: 'string' }, issues: { type: 'string' }, finished: { type: 'string' }, answered: { type: 'string' }, base: { type: 'string' }, words: { type: 'string' }, link: { type: 'string' }, date: { type: 'string' } },
  });
  const [command, step] = positionals;
  const change = v.change?.replace(/\/+$/, '');
  if (!change || !v.issues || !(command === 'check' || (command === 'close' && STEPS.some((s) => s.name === step)))) {
    console.error(USAGE);
    return 2;
  }
  const folder = join(v.repo, change);
  const read = (f: string) => (existsSync(join(folder, f)) ? readFileSync(join(folder, f), 'utf8') : undefined);
  const git = (...a: string[]) => execFileSync('git', ['-C', v.repo, ...a], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  const state = JSON.parse(readFileSync(join(folder, 'state.json'), 'utf8')) as State;
  if (state.kind !== 'new' && state.kind !== 'existing') throw new Error('state.json: kind is new or existing');
  const facts: Facts = {
    kind: state.kind, read,
    files: git('ls-files').split('\n').filter((f) => f && !f.startsWith(`${change}/`)),
    openIssues: readFileSync(v.issues, 'utf8').split(/\s+/).filter(Boolean).map(Number),
  };
  const content = (name: StepName) => {
    const faults = checkContent(name, facts).map((f) => `${name}: ${f}`);
    if (name === 'specification' && !state.sets?.length) {
      console.log(`note: state.json names no element list for the type of this product, so ${state.sets ? 'only the list for every product was compared' : 'no list was compared'}. Name it in "sets". A type without a list in elements/ gets one first: file a finding in rutkala-lab/spec-engine-template.`);
    }
    if (name === 'specification' && state.sets) {
      const c = compareElements(loadSets(state.sets), read('elements.md') ?? '', read('01_SRS.md') ?? '');
      printComparison(c);
      faults.push(...c.faults.map((f) => `${name}: ${f}`));
    }
    if (name === 'design' && state.sets) {
      const study = reviewFeasibility(read('feasibility.md') ?? '', readTree(read('01_SRS.md') ?? ''));
      printStudy(study);
      faults.push(...study.faults.map((f) => `${name}: ${f}`));
    }
    if (name !== 'backlog') return faults;
    const at = (f: string) => join(folder, f);
    const built = existsSync(at('baseline.md')) ? ['--baseline', at('baseline.md')] : [];
    const later = existsSync(at('releases.json')) ? ['--releases', at('releases.json')] : [];
    const failed = reviewBacklog(['--backlog', at('03_BACKLOG.json'), ...later, '--spec', at('01_SRS.md'), ...built, '--design', at('design.json'), '--repo', v.repo, '--initial', at('initial-spec.md'), '--research', at('research.md'), '--notes', at('backlog-notes.md'), ...(v.finished ? ['--finished', v.finished] : []), ...(v.answered ? ['--answered', v.answered] : [])]);
    return failed ? [...faults, 'backlog: the review of the whole backlog fails, see above'] : faults;
  };

  let faults: string[];
  if (command === 'close') {
    const name = step as StepName;
    const i = STEPS.findIndex((s) => s.name === name);
    // Closing a step again opens every step after it.
    for (const later of STEPS.slice(i)) delete state.steps[later.name];
    const earlier = STEPS.slice(0, i).filter((s) => !state.steps[s.name]).map((s) => `${name} cannot be closed before ${s.name}`);
    faults = earlier.length ? earlier : content(name);
    if (!faults.length) {
      state.steps[name] = {
        seal: seal(name, i ? state.steps[STEPS[i - 1]!.name]!.seal : '', read, state.sets),
        ...(v.words && v.link && v.date ? { approval: { words: v.words, link: v.link, date: v.date } } : {}),
      };
      faults = checkOrder(state, read);
    }
    if (!faults.length) writeFileSync(join(folder, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
  } else {
    let base: State | undefined;
    if (v.base) {
      try {
        base = JSON.parse(git('show', `${v.base}:${change}/state.json`)) as State;
      } catch {
        base = { change_id: state.change_id, kind: state.kind, steps: {} };
      }
    }
    // The input is compared with the repository only when it is closed: the product changes afterwards.
    const closed = STEPS.filter((s) => state.steps[s.name] && (s.name !== 'input' || !base?.steps.input));
    faults = [...checkOrder(state, read, base), ...closed.flatMap((s) => content(s.name))];
  }
  for (const f of faults) console.log(f);
  console.log(faults.length ? `${faults.length} faults` : `closed: ${STEPS.filter((s) => state.steps[s.name]).map((s) => s.name).join(', ') || 'nothing'}`);
  return faults.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
