import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { main as reviewBacklog } from '../review/backlog.js';
import { compareElements, loadSets, printComparison } from '../review/elements.js';
import { printStudy, reviewFeasibility } from '../review/feasibility.js';
import { ownerFault } from '../review/research.js';
import { readTree } from '../review/tree.js';
import { checkContent, checkOwner, checkReading, sourceCount, type Facts } from './content.js';
import { checkOrder, generalApproval, seal, STEPS, type State, type StepName } from './steps.js';

const USAGE = `usage: close <step> | open <step> | check   --repo <folder> --change <folder in the repo> --issues <file with open issue numbers> [--finished <file with the ids of merged tickets>] [--answered <file with the ids of written tickets>]
  close: [--words <the owner's words> --link <message> --date <yyyy-mm-dd>], or [--decision <what Claude decided> --why <reason> --link <where it is written down> --date <yyyy-mm-dd>], for design and backlog --link and --date of the report   open: goes back to this step, it and every later one are open
  sources --repo <folder> --change <folder in the repo>: how many requirements have neither the owner's words nor a source from outside; changes nothing
  close, check: [--base <git ref of main>], for close origin/main if not given`;

export function main(args: string[]): number {
  const { values: v, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { repo: { type: 'string', default: '.' }, change: { type: 'string' }, issues: { type: 'string' }, finished: { type: 'string' }, answered: { type: 'string' }, base: { type: 'string' }, words: { type: 'string' }, decision: { type: 'string' }, why: { type: 'string' }, link: { type: 'string' }, date: { type: 'string' } },
  });
  const [command, step] = positionals;
  const change = v.change?.replace(/\/+$/, '');
  if (change && command === 'sources') {
    const read = (f: string) => (existsSync(join(v.repo, change, f)) ? readFileSync(join(v.repo, change, f), 'utf8') : undefined);
    if (!read('01_SRS.md')) {
      console.error(`no specification: ${join(change, '01_SRS.md')}`);
      return 2;
    }
    console.log(sourceCount({ read }).join('\n'));
    const steps = (JSON.parse(read('state.json') ?? '{}') as Partial<State>).steps ?? {};
    for (const [name, s] of Object.entries(steps)) {
      const fault = s?.approval && ownerFault(s.approval.link);
      if (fault) console.log(`approval of ${name}: ${fault}`);
    }
    return 0;
  }
  if (!change || !v.issues || !(command === 'check' || ((command === 'close' || command === 'open') && STEPS.some((s) => s.name === step)))) {
    console.error(USAGE);
    return 2;
  }
  if (v.words && v.decision) {
    console.error('a step is closed by the words of the owner or by a decision of Claude, not by both');
    return 2;
  }
  const folder = join(v.repo, change);
  const read = (f: string) => (existsSync(join(folder, f)) ? readFileSync(join(folder, f), 'utf8') : undefined);
  const git = (...a: string[]) => execFileSync('git', ['-C', v.repo, ...a], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  const onMain = (f: string) => {
    try {
      return git('show', `${v.base ?? 'origin/main'}:${change}/${f}`);
    } catch {
      return undefined;
    }
  };
  const state = JSON.parse(readFileSync(join(folder, 'state.json'), 'utf8')) as State;
  const save = () => writeFileSync(join(folder, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
  if (state.kind !== 'new' && state.kind !== 'existing') throw new Error('state.json: kind is new or existing');
  const facts: Facts = {
    kind: state.kind, read,
    files: git('ls-files').split('\n').filter((f) => f && !f.startsWith(`${change}/`)),
    openIssues: readFileSync(v.issues, 'utf8').split(/\s+/).filter(Boolean).map(Number),
  };
  const content = (name: StepName, isNew: boolean) => {
    const faults = checkContent(name, facts).map((f) => `${name}: ${f}`);
    const approval = command === 'close' ? (v.words ? v.link : undefined) : state.steps[name]?.approval?.link;
    const general = generalApproval(name, command === 'close' ? { ...state.steps, [name]: v.words && v.link ? { seal: '', approval: { words: v.words, link: v.link, date: '' } } : undefined } : state.steps);
    const unowned = [...checkOwner(name, facts), ...checkReading(name, facts), ...(approval ? [ownerFault(approval) ?? []].flat() : []), ...[general ?? []].flat()].map((f) => `${name}: ${f}`);
    if (isNew) faults.push(...unowned);
    else for (const f of unowned) console.log(`note, refused when this step is closed again: ${f}`);
    if (name === 'specification' && isNew) console.log(`For the decision or the summary that closes this step:\n${sourceCount(facts).join('\n')}`);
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

  let faults: string[] = [];
  if (command === 'open') {
    for (const later of STEPS.slice(STEPS.findIndex((s) => s.name === step))) delete state.steps[later.name];
    save();
  } else if (command === 'close') {
    const name = step as StepName;
    const i = STEPS.findIndex((s) => s.name === name);
    // Closing a step again opens every step after it.
    for (const later of STEPS.slice(i)) delete state.steps[later.name];
    const earlier = STEPS.slice(0, i).filter((s) => !state.steps[s.name]).map((s) => `${name} cannot be closed before ${s.name}`);
    faults = earlier.length ? earlier : content(name, true);
    if (!faults.length) {
      state.steps[name] = {
        seal: seal(name, i ? state.steps[STEPS[i - 1]!.name]!.seal : '', read, state.sets),
        ...(v.words && v.link && v.date ? { approval: { words: v.words, link: v.link, date: v.date } } : {}),
        ...(v.decision && v.why && v.link && v.date ? { decision: { what: v.decision, why: v.why, link: v.link, date: v.date } } : {}),
        ...(!v.words && !v.decision && v.link && v.date ? { report: { link: v.link, date: v.date } } : {}),
      };
      faults = checkOrder(state, read, undefined, onMain);
    }
    if (!faults.length) save();
  } else {
    let base: State | undefined;
    if (v.base) {
      const there = onMain('state.json');
      base = there === undefined ? { change_id: state.change_id, kind: state.kind, steps: {} } : (JSON.parse(there) as State);
    }
    // The input is compared with the repository only when it is closed: the product changes afterwards.
    const closed = STEPS.filter((s) => state.steps[s.name] && (s.name !== 'input' || !base?.steps.input));
    faults = [...checkOrder(state, read, base, v.base ? onMain : undefined), ...closed.flatMap((s) => content(s.name, !!base && base.steps[s.name]?.seal !== state.steps[s.name]!.seal))];
  }
  for (const f of faults) console.log(f);
  console.log(faults.length ? `${faults.length} faults` : `closed: ${STEPS.filter((s) => state.steps[s.name]).map((s) => s.name).join(', ') || 'nothing'}`);
  return faults.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
