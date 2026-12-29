import { looseFunctions, reviewSections } from './sections.js';
import { allModules, modulesOf, type State, type StepName } from './steps.js';
import { DesignError, loadDesign } from '../design.js';
import { readResearch, reviewSources } from '../review/research.js';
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
        faults.push(`module ${name}: ${s} is not from the input`);
      }
    }
  }
  return faults;
}

function research(f: Facts): string[] {
  return readResearch(f.read('research.md') ?? '', modulesOf(f.read('initial-spec.md') ?? '')).faults.map((x) => x.fault);
}

/** `- Q-1 | module | question | not in: input, research`, then `  Answer: words | link`. Or `- none`. */
function questions(f: Facts): string[] {
  const lines = (f.read('questions.md') ?? '').replace(/<!--[\s\S]*?-->/g, '').split('\n').filter((l) => l.trim());
  const asked = lines.flatMap((l, i) => (l.startsWith('- ') ? [i] : []));
  if (!asked.length) return ['questions.md is empty; it says "- none" when nothing is open'];
  const modules = allModules(f.read('initial-spec.md') ?? '', f.read('research.md') ?? '');
  return asked.flatMap((i) => {
    const line = lines[i]!;
    if (line.trim() === '- none') return [];
    const m = /^- (Q-\d+) \| ([^|]+) \| [^|]+ \| not in: input, research\s*$/.exec(line);
    if (!m) return [`bad question (it says that input and research do not answer it): ${line}`];
    const faults = modules.includes(m[2]!) ? [] : [`${m[1]}: module is not in the initial specification or the research: ${m[2]}`];
    if (!/^\s+Answer: .+ \| https?:\/\/\S+\s*$/.test(lines[i + 1] ?? '')) faults.push(`${m[1]} has no answer of the owner with its link`);
    return faults;
  });
}

function specification(f: Facts): string[] {
  const text = f.read('01_SRS.md') ?? '';
  const faults = requirementIds(text).length ? [] : ['the specification has no requirement'];
  if (text.replace(/<!--[\s\S]*?-->/g, '').includes('[UNRESOLVED')) faults.push('the specification still holds [UNRESOLVED]');
  const [initial, research] = [f.read('initial-spec.md') ?? '', f.read('research.md') ?? ''];
  const { findings } = readResearch(research, modulesOf(initial));
  return [...faults, ...reviewSections(text, allModules(initial, research), f.kind), ...looseFunctions(text), ...reviewSources(text, findings).faults.map((x) => `${x.ticket}: ${x.fault}`)];
}

function design(f: Facts): string[] {
  try {
    return compareDesign(readTree(f.read('01_SRS.md') ?? ''), loadDesign(f.read('design.json') ?? ''));
  } catch (e) {
    if (e instanceof DesignError) return [e.message];
    throw e;
  }
}

/** The backlog is compared with specification and design by `src/review/backlog.ts`. */
export function checkContent(step: StepName, f: Facts): string[] {
  const checks: Partial<Record<StepName, (f: Facts) => string[]>> = { input, initial, research, questions, specification, design };
  return checks[step]?.(f) ?? [];
}
