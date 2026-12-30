import { createHash } from 'node:crypto';
import { reviewLookCheck, reviewOwnerCheck } from '../review/owner-check.js';

/** Step 2 of LIFECYCLE.md in order. A step can be closed only when every step before it is closed. */
export const STEPS = [
  { name: 'input', files: ['input.md'], approval: 'new' },
  { name: 'initial', files: ['initial-spec.md'], approval: 'never' },
  { name: 'research', files: ['research.md'], approval: 'never' },
  { name: 'questions', files: ['questions.md'], approval: 'never' },
  { name: 'specification', files: ['01_SRS.md'], approval: 'always' },
  { name: 'design', files: ['02_ARCH.md', 'design.json'], approval: 'never', report: true },
  { name: 'backlog', files: ['03_BACKLOG.json', 'backlog-notes.md'], approval: 'never', report: true },
] as const;
export type StepName = (typeof STEPS)[number]['name'];

/** The owner's own words, with the link to the message. */
export interface Approval { words: string; link: string; date: string }
/** What Claude decided in the place of the owner, and why. It never says that the owner read or approved anything. */
export interface Decision { what: string; why: string; link: string; date: string }
/** The message that told the owner about a step that needs no approval. */
export interface Report { link: string; date: string }
export interface Closed { seal: string; approval?: Approval; decision?: Decision; report?: Report }
/** `state.json` of a product's change folder. */
export interface State {
  change_id: string;
  kind: 'new' | 'existing';
  /** standard elements the product is compared with, by the name of the set in `elements/`; the core set comes by itself */
  sets?: string[];
  steps: Partial<Record<StepName, Closed>>;
}

type Read = (file: string) => string | undefined;

/**
 * The seal of a step covers its files and the seal before it, so a change to an earlier step opens every later one.
 * For a product with standard elements the specification also covers the names of the sets and `elements.md`,
 * and the design covers `feasibility.md`. The backlog covers `releases.json`, and the
 * specification `owner-check.md`, where a product has one; the design `risk-trial.md` and that of a website `look-check.md`, and the research `research-check.md` and `quotes.md`.
 */
export function seal(step: StepName, before: string, read: Read, sets?: string[]): string {
  const hash = createHash('sha256').update(before);
  for (const f of STEPS.find((s) => s.name === step)!.files) hash.update(`\0${f}\0`).update(read(f) ?? '');
  if (sets && step === 'specification') hash.update(`\0sets\0${JSON.stringify(sets)}\0elements.md\0`).update(read('elements.md') ?? '');
  if (sets && step === 'design') hash.update('\0feasibility.md\0').update(read('feasibility.md') ?? '');
  const compared = step === 'specification' ? read('owner-check.md') : undefined;
  if (compared !== undefined) hash.update('\0owner-check.md\0').update(compared);
  const look = step === 'design' && sets?.includes('website') ? read('look-check.md') : undefined;
  if (look !== undefined) hash.update('\0look-check.md\0').update(look);
  for (const f of step === 'research' ? ['research-check.md', 'quotes.md'] : step === 'design' ? ['risk-trial.md'] : []) {
    const text = read(f);
    if (text !== undefined) hash.update(`\0${f}\0`).update(text);
  }
  const releases = step === 'backlog' ? read('releases.json') : undefined;
  if (releases !== undefined) hash.update('\0releases.json\0').update(releases);
  return hash.digest('hex');
}

const LINK = /^https?:\/\/\S+$/;
/** The look of a website is decided too, so its design needs a yes or a decision. */
const approvalNeeded = (step: (typeof STEPS)[number], state: Pick<State, 'kind' | 'sets'>) =>
  step.approval === 'always' || (step.approval === 'new' && state.kind === 'new') || (step.name === 'design' && !!state.sets?.includes('website'));

/**
 * `base` is the state on the main branch: one pull request may close one step. `onMain` reads a file as it is there:
 * a product that goes back to an earlier step keeps its later files as they are on main until their step comes again.
 */
export function checkOrder(state: State, read: Read, base?: State, onMain: Read = () => undefined): string[] {
  const faults: string[] = [];
  let before = '';
  let open: StepName | undefined;
  for (const step of STEPS) {
    const closed = state.steps[step.name];
    if (open) {
      if (closed) faults.push(`${step.name} is closed before ${open}`);
      for (const f of step.files) {
        const [now, main] = [read(f), onMain(f)];
        if (now === undefined || now === main) continue;
        faults.push(main === undefined ? `${f} exists before the step ${open} is closed` : `${f} is not as it is on main, and the step ${open} is still open`);
      }
      continue;
    }
    if (!closed) {
      open = step.name;
      continue;
    }
    for (const f of step.files) if (!read(f)?.trim()) faults.push(`${step.name} is closed without ${f}`);
    const now = seal(step.name, before, read, state.sets);
    if (closed.seal !== now) {
      faults.push(`${step.name} was changed after it was closed, or a step before it was: close it again`);
      open = step.name;
      continue;
    }
    const { approval: yes, decision: own } = closed;
    if (approvalNeeded(step, state) && !(yes?.words && LINK.test(yes.link) && yes.date) && !(own?.what && own.why && LINK.test(own.link) && own.date)) {
      faults.push(`${step.name} is closed without the owner's words and their link, and without Claude's decision with its reason and link`);
    }
    if (own && step.name === 'specification') faults.push(...reviewOwnerCheck(read('owner-check.md'), read('01_SRS.md') ?? '', own.link));
    if (own && step.name === 'design' && state.sets?.includes('website')) faults.push(...reviewLookCheck(read, own.link));
    if (own && yes) faults.push(`${step.name} is closed by words of the owner and by a decision of Claude: it is one of them`);
    // An approval from the time before 29 December 2026, when both steps needed one, counts as the report.
    const told = closed.report ?? closed.approval ?? closed.decision;
    if ('report' in step && !(told && LINK.test(told.link) && told.date)) faults.push(`${step.name} is closed without the link to the report for the owner`);
    before = now;
  }
  const moved = STEPS.filter((s) => state.steps[s.name] && state.steps[s.name]?.seal !== base?.steps[s.name]?.seal).map((s) => s.name);
  if (base && moved.length > 1) faults.push(`one pull request closes one step, this one closes ${moved.join(', ')}`);
  return faults;
}

/**
 * Words of the owner that cover many decisions are no yes to one of them. The step is closed with a decision of Claude then.
 * Asked for a new approval only: those on main were given before this was asked.
 */
export function generalApproval(step: StepName, steps: State['steps']): string | undefined {
  const mine = steps[step]?.approval;
  if (!mine) return undefined;
  const same = STEPS.find((s) => s.name !== step && steps[s.name]?.approval?.link === mine.link && steps[s.name]?.approval?.words === mine.words);
  if (!same && !/\b(all|every|any)\b.{0,20}\b(recommended|decisions?)\b/i.test(mine.words)) return undefined;
  return `these words of the owner are no yes to this step${same ? `, they stand at ${same.name} too` : ', they cover decisions in general'}: close it with --decision and --why`;
}

/** Why nothing may be made from a backlog: its step is open. A folder without `state.json` has no steps. */
export function openBacklog(read: Read): string | undefined {
  const text = read('state.json');
  if (text === undefined) return undefined;
  const state = JSON.parse(text) as State;
  const faults = checkOrder(state, read);
  if (state.steps.backlog && !faults.length) return undefined;
  return `the step backlog is not closed, so nothing is made from it${faults.length ? `:\n${faults.join('\n')}` : ''}`;
}

/** Modules of the initial specification, and those the research added. */
export const allModules = (initial: string, research: string) => [...new Set([...modulesOf(initial), ...modulesOf(research)])];

export function modulesOf(initialSpec: string): string[] {
  return [...initialSpec.matchAll(/^## Module: (.+?)\s*$/gm)].map((m) => m[1]!);
}
