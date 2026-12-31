import { reviewQuotesReport } from '../review/quotes.js';
import { reviewResearchCheck } from '../review/research-check.js';
import { reviewRiskTrial } from '../review/risk-trial.js';
import { looseFunctions, reviewSections } from './sections.js';
import { allModules, modulesOf, type State, type StepName } from './steps.js';
import { DesignError, loadDesign } from '../design.js';
import { countSources, NOT_PROVEN, ownerFault, readResearch, reviewSources } from '../review/research.js';
import { compareDesign, readTree, requirementIds } from '../review/tree.js';

export interface Facts {
  kind: State['kind'];
  /** every tracked file of the repository, without the change folder itself */
  files: string[];
  /** numbers of all open issues, read from GitHub by script */
  openIssues: number[];
  read(file: string): string | undefined;
}

const some = (list: (string | number)[], n = 5) => `${list.slice(0, n).join(', ')}${list.length > n ? ` and ${list.length - n} more` : ''}`;

/** The review of an existing product names every file, by its path or folder, and every open issue. */
function input(f: Facts): string[] {
  const text = f.read('input.md') ?? '';
  if (f.kind === 'new') return text.trim() ? [] : ['the brief is empty'];
  const faults: string[] = [];
  const paths = [...text.matchAll(/^- ([^#\s|][^|\n]*?)\/? \| \S/gm)].map((m) => m[1]!.trim());
  const issues = new Set([...text.matchAll(/^- #(\d+) \| \S/gm)].map((m) => Number(m[1])));
  if (paths.some((p) => p === '' || p === '.')) faults.push('a line of the review covers the whole repository');
  const missed = f.files.filter((file) => !paths.some((p) => p !== '' && p !== '.' && (file === p || file.startsWith(`${p}/`))));
  if (missed.length) faults.push(`${missed.length} files are not in the review: ${some(missed)}`);
  const left = f.openIssues.filter((n) => !issues.has(n));
  if (left.length) faults.push(`${left.length} open issues are not in the review: ${some(left.map((n) => `#${n}`))}`);
  return faults;
}

/** From the input alone: every module names what in the input it comes from. */
function initial(f: Facts): string[] {
  const text = f.read('initial-spec.md') ?? '';
  const modules = modulesOf(text);
  const faults = modules.length ? [] : ['the initial specification defines no module (## Module: name)'];
  for (const name of new Set(modules.filter((m, i) => modules.indexOf(m) !== i))) faults.push(`module is defined twice: ${name}`);
  for (const part of text.split(/^(?=## )/m).filter((p) => p.startsWith('## Module: '))) {
    const name = modulesOf(part)[0]!;
    const sources = /^Source: (.+)$/m.exec(part)?.[1]!.split(',').map((s) => s.trim()) ?? [];
    if (!sources.length) faults.push(`module ${name} names no source in the input`);
    for (const s of sources) {
      const path = /^existing (\S+?)\/?$/.exec(s)?.[1];
      if (path) {
        if (!f.files.some((x) => x === path || x.startsWith(`${path}/`))) faults.push(`module ${name}: no such file in this repository: ${path}`);
      } else if (!/^(issue #\d+|owner https?:\/\/\S+)$/.test(s) && !(f.kind === 'new' && s === 'brief')) {
        faults.push(`module ${name}: ${s} is not from the input. A source is "existing <path>", "issue #12"${f.kind === 'new' ? ', "brief"' : ''} or "owner <link>", with the bare link to the owner's message${f.kind === 'existing' && s === 'brief' ? ': an existing product has no brief, also not when it began with a message of the owner' : ''}`);
      }
    }
  }
  return faults;
}

function research(f: Facts): string[] {
  return readResearch(f.read('research.md') ?? '', modulesOf(f.read('initial-spec.md') ?? '')).faults.map((x) => x.fault);
}

/**
 * `- Q-1 | module | question | not in: input, research`, then one of: `  Answer: words | link` of the owner,
 * `  Decided: what | reason` by Claude, or `  Unknown: what stays out` for a fact that only the owner knows. Or `- none`.
 * Below an answer or a decision, `  Dropped: module` takes a module out of the specification.
 */
function questions(f: Facts): string[] {
  const lines = questionLines(f);
  const asked = lines.flatMap((l, i) => (l.startsWith('- ') ? [i] : []));
  if (!asked.length) return ['questions.md is empty; it says "- none" when nothing is open'];
  const modules = allModules(f.read('initial-spec.md') ?? '', f.read('research.md') ?? '');
  return asked.flatMap((i) => {
    const line = lines[i]!;
    if (line.trim() === '- none') return [];
    const m = /^- (Q-\d+) \| ([^|]+) \| [^|]+ \| not in: input, research\s*$/.exec(line);
    if (!m) return [`bad question (it says that input and research do not answer it): ${line}`];
    const faults = modules.includes(m[2]!) ? [] : [`${m[1]}: module is not in the initial specification or the research: ${m[2]}`];
    if (!/^\s+(Answer: .+ \| https?:\/\/\S+|Decided: [^|]*\S[^|]* \| \S.*|Unknown: \S.*)\s*$/.test(lines[i + 1] ?? '')) faults.push(`${m[1]} has no answer of the owner with its link, no decision with its reason, and is not marked unknown`);
    return faults;
  }).concat(droppedModules(lines).flatMap((d) => {
    if (!d.under) return [`a line "Dropped:" stands below no decision or answer: ${d.name}`];
    return modules.includes(d.name) ? [] : [`${d.under}: the dropped module is not in the initial specification or the research: ${d.name}`];
  }));
}

const DECIDED = /^\s+(Answer: .+ \| https?:\/\/\S+|Decided: [^|]*\S[^|]* \| \S.*)\s*$/;

const questionLines = (f: Facts) => (f.read('questions.md') ?? '').replace(/<!--[\s\S]*?-->/g, '').split('\n').filter((l) => l.trim());

/** Every `Dropped:` line, with the number of the question whose decision or answer it stands below, if it does. */
function droppedModules(lines: string[]): { name: string; under: string | undefined }[] {
  let under: string | undefined;
  return lines.flatMap((line, i) => {
    const name = /^\s*Dropped:\s*(.*?)\s*$/.exec(line)?.[1];
    if (name === undefined) {
      under = DECIDED.test(line) ? /^- (Q-\d+) \|/.exec(lines[i - 1] ?? '')?.[1] : undefined;
      return [];
    }
    return [{ name, under }];
  });
}

function specification(f: Facts): string[] {
  const text = f.read('01_SRS.md') ?? '';
  const faults = requirementIds(text).length ? [] : ['the specification has no requirement'];
  if (text.replace(/<!--[\s\S]*?-->/g, '').includes('[UNRESOLVED')) faults.push('the specification still holds [UNRESOLVED]');
  const [initial, research] = [f.read('initial-spec.md') ?? '', f.read('research.md') ?? ''];
  const { findings } = readResearch(research, modulesOf(initial));
  const dropped = droppedModules(questionLines(f)).flatMap((d) => (d.under ? [d.name] : []));
  return [...faults, ...reviewSections(text, allModules(initial, research), f.kind, dropped), ...looseFunctions(text), ...reviewSources(text, findings).faults.map((x) => `${x.ticket}: ${x.fault}`)];
}

function design(f: Facts): string[] {
  try {
    return compareDesign(readTree(f.read('01_SRS.md') ?? ''), loadDesign(f.read('design.json') ?? ''));
  } catch (e) {
    if (e instanceof DesignError) return [e.message];
    throw e;
  }
}

/** What was not asked when older steps were closed: the second reading of the research, its links opened by script, and the trial of the riskiest part. They bind when the step is closed again. */
export function checkReading(step: StepName, f: Facts): string[] {
  if (step === 'design') return reviewRiskTrial(f.read);
  if (step !== 'research') return [];
  const { findings } = sourcesOf(f);
  const { faults, notChecked } = reviewResearchCheck(f.read('research-check.md'), findings);
  const links = reviewQuotesReport(f.read('quotes.md'), findings);
  if (links.notChecked.length) console.log(`the script could not open ${links.notChecked.length} findings: ${some(links.notChecked)}`);
  if (notChecked.length) console.log(`the second session could not check ${notChecked.length} findings: ${some(notChecked)}`);
  return [...links.faults, ...faults];
}

/** Words of the owner that no message or card shows. Kept apart, because a step that is closed on main was closed before this was asked. */
export function checkOwner(step: StepName, f: Facts): string[] {
  if (step === 'initial') {
    return [...(f.read('initial-spec.md') ?? '').matchAll(/^Source: (.+)$/gm)].flatMap((m) => m[1]!.split(',').map((s) => s.trim()))
      .flatMap((s) => (s.startsWith('owner ') ? ownerFault(s.slice(6)) ?? [] : []));
  }
  if (step === 'questions') return [...(f.read('questions.md') ?? '').matchAll(/^\s+Answer: .+ \| (https?:\/\/\S+)\s*$/gm)].flatMap((m) => ownerFault(m[1]!) ?? []);
  return step === 'specification' ? sourcesOf(f).unowned.map((x) => `${x.ticket}: ${x.fault}`) : [];
}

const sourcesOf = (f: Pick<Facts, 'read'>) => {
  const { findings } = readResearch(f.read('research.md') ?? '', modulesOf(f.read('initial-spec.md') ?? ''));
  return { findings, ...reviewSources(f.read('01_SRS.md') ?? '', findings) };
};

/** How many requirements neither the owner nor a source from outside asked for. The summary the owner approves carries these lines. */
export function sourceCount(f: Pick<Facts, 'read'>): string[] {
  const { findings, sources, unowned } = sourcesOf(f);
  const by = countSources(sources, findings);
  const left = [...by.issue, ...by.existing, ...by.proposal, ...by.nothing];
  const line = (n: string[], what: string) => (n.length ? [`  ${n.length} ${what}: ${n.join(', ')}`] : []);
  return [
    `${left.length} of ${sources.size} requirements have neither the owner's words nor a source from outside`,
    ...line(by.issue, 'only an issue (who wrote it is not checked)'),
    ...line(by.existing, 'only what the product has already'),
    ...line(by.proposal, "only the architect's proposal"),
    ...line(by.nothing, 'nothing that counts'),
    `The others: ${by.owner.length} with the owner's words, ${by.outside.length} with a finding of the research`,
    ...(unowned.length ? [`${unowned.length} sources are marked "owner" and link to no message or answered card:`, ...unowned.map((x) => `  ${x.ticket}: ${x.fault}`)] : []),
    NOT_PROVEN,
  ];
}

/** The backlog is compared with specification and design by `src/review/backlog.ts`. */
export function checkContent(step: StepName, f: Facts): string[] {
  const checks: Partial<Record<StepName, (f: Facts) => string[]>> = { input, initial, research, questions, specification, design };
  return checks[step]?.(f) ?? [];
}
