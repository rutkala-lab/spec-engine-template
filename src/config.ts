export interface DataSettings {
  /** Environment that points the product code at the throwaway test store. Public values, never secrets. */
  storeEnv: Record<string, string>;
  /** Path patterns with `<source>` that tell which source a changed file belongs to. */
  sourcePaths: string[];
  /** Changes here delete or rewrite stored data, so they wait for the owner. */
  deletingPaths: string[];
  /** The only workflows a ticket with no code may start. */
  allowedWorkflows: string[];
}

export interface Config {
  /** Absent means a web app. */
  kind?: 'web' | 'data';
  commands: { test: string; install?: string; preview?: string; e2e?: string; tables?: string; data?: string; typecheck?: string; lint?: string; /** corrects the layout of the files in CHANGED_FILES */ form?: string; build?: string };
  data?: DataSettings;
  dataPaths: string[];
  releaseFiles: string[];
  testPaths: string[];
  lineEnabledAt: string;
  auditedAreas: string[];
  /** the day the undo was tried once on the live product, with the link to the run that shows it */
  undoTried?: { on: string; proof: string };
  /** only `false` is written: nobody has the product yet (src/released.ts). The line goes out at the first release, before it */
  released?: false;
  /** how many issues are in work at the same time; one, when it is not named */
  atOnce?: number;
  /** the whole backlog is built by one run (build.yml), so an issue starts alone only when a person names it */
  /** the paid model that codes instead of the free ones, signed in without a key (src/claude.ts), and the dollars it may use for the whole backlog */
  coder?: { model: string; dollars: number };
  oneRun?: boolean;
  /** issues that make something every test needs, such as the store the tests run in; the plan of the backlog puts them first */
  first?: string[];
  /** how many issues go live with one pull request of the run; 20, when it is not named */
  group?: number;
  /** folder of the approved specification and design, when they do not stand in `.assembly/` */
  spec?: string;
  pullRequest?: {
    /** labels that start the product's own check */
    labels: string[];
    /** names of the checks of the product that must be green before a merge */
    checks: string[];
    /** names of the workflows those checks belong to, and of one that runs by a dependable clock: the line looks again when one of them ends */
    workflows: string[];
  };
  /** how the product marks its stored tables, checks them and brings them back, and how it builds them after a change */
  stored?: {
    /** a workflow of the product that does `<action>` (save, check, restore or end) for the copy `<name>` */
    workflow: string;
    inputs: Record<string, string>;
    build: { workflow: string; inputs: Record<string, string> };
    /**
     * minutes that copy, build and check take together at most. Up to 30 the tables are built for whatever is ready; with
     * more, or without this number, the line saves builds. Only for a build that may run any number of times a day.
     */
    minutes?: number;
  };
  live?: {
    /** a change goes live by a deploy only when it touches these; any other counts from the next normal run */
    paths: string[];
    /** name of the check on the merge commit that says how the deploy ended */
    deploy: string;
    pages: { url: string; text: string }[];
  };
}

export class ConfigError extends Error {}

const COMMANDS = {
  web: { required: ['test', 'preview', 'e2e'], optional: ['install', 'typecheck', 'lint', 'form', 'build'] },
  data: { required: ['test'], optional: ['install', 'data', 'tables', 'typecheck', 'lint', 'form', 'build'] },
};
const DATA_LISTS = ['sourcePaths', 'deletingPaths', 'allowedWorkflows'] as const;
const LISTS = ['dataPaths', 'releaseFiles', 'testPaths', 'auditedAreas'] as const;

function object(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new ConfigError(`${name} must be an object`);
  return value as Record<string, unknown>;
}

function strings(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || !v.trim())) throw new ConfigError(`${name} must be a list of strings`);
  return value as string[];
}

function dataSettings(value: unknown): void {
  const data = object(value, 'data');
  for (const key of Object.keys(data)) {
    if (key !== 'storeEnv' && !(DATA_LISTS as readonly string[]).includes(key)) throw new ConfigError(`unknown field: data.${key}`);
  }
  const env = Object.values(object(data['storeEnv'], 'data.storeEnv'));
  if (!env.length || env.some((v) => typeof v !== 'string' || !v.trim())) throw new ConfigError('data.storeEnv must name the test store in non-empty strings');
  for (const key of DATA_LISTS) strings(data[key], `data.${key}`);
  const sources = data['sourcePaths'] as string[];
  if (!sources.length || sources.some((p) => !p.includes('<source>'))) throw new ConfigError('data.sourcePaths needs at least one pattern, each with <source>');
}

const isCoder = (c: unknown): boolean => {
  const { model, dollars, ...more } = (c ?? {}) as Record<string, unknown>;
  return typeof model === 'string' && !!model.trim() && typeof dollars === 'number' && dollars > 0 && !Object.keys(more).length;
};

/** Parses .assembly/config.json. Fails closed: anything unexpected refuses the repo. */
export function loadConfig(json: string): Config {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    throw new ConfigError(`config is not valid JSON: ${(e as Error).message}`);
  }
  const root = object(parsed, 'config');
  const kind = 'kind' in root ? root['kind'] : 'web';
  if (kind !== 'web' && kind !== 'data') throw new ConfigError('kind must be "web" or "data"');
  for (const key of Object.keys(root)) {
    if (key === 'data' && kind === 'data') continue;
    if (!['undoTried', 'released', 'atOnce', 'first', 'group', 'spec', 'pullRequest', 'live', 'stored', 'oneRun', 'coder'].includes(key) && key !== 'kind' && key !== 'commands' && key !== 'lineEnabledAt' && !(LISTS as readonly string[]).includes(key)) throw new ConfigError(`unknown field: ${key}`);
  }
  const commands = object(root['commands'], 'commands');
  for (const [key, value] of Object.entries(commands)) {
    if (!COMMANDS[kind].required.includes(key) && !COMMANDS[kind].optional.includes(key)) throw new ConfigError(`unknown field: commands.${key}`);
    if (typeof value !== 'string' || !value.trim()) throw new ConfigError(`commands.${key} must be a non-empty string`);
  }
  for (const key of COMMANDS[kind].required) {
    if (!(key in commands)) throw new ConfigError(`the line does not run without commands.${key}`);
  }
  for (const key of LISTS) strings(root[key], key);
  if (kind === 'data') dataSettings(root['data']);
  const known = (name: string, value: Record<string, unknown>, keys: string[]) => {
    for (const key of Object.keys(value)) if (!keys.includes(key)) throw new ConfigError(`unknown field: ${name}.${key}`);
  };
  if ('spec' in root && (typeof root['spec'] !== 'string' || !root['spec'].trim())) throw new ConfigError('spec must name a folder');
  if ('pullRequest' in root) {
    const p = object(root['pullRequest'], 'pullRequest');
    known('pullRequest', p, ['labels', 'checks', 'workflows']);
    strings(p['workflows'], 'pullRequest.workflows');
    strings(p['labels'], 'pullRequest.labels');
    strings(p['checks'], 'pullRequest.checks');
  }
  if ('live' in root) {
    const l = object(root['live'], 'live');
    known('live', l, ['paths', 'deploy', 'pages']);
    strings(l['paths'], 'live.paths');
    if (typeof l['deploy'] !== 'string' || !l['deploy'].trim()) throw new ConfigError('live.deploy must name a check');
    if (!Array.isArray(l['pages']) || !l['pages'].length) throw new ConfigError('live.pages must name the main pages');
    for (const page of l['pages']) {
      const { url, text } = object(page, 'live.pages');
      if (!/^https:\/\/\S+$/.test(String(url)) || typeof text !== 'string' || !text.trim()) throw new ConfigError('live.pages: every page needs an https address and a text it shows');
    }
  }
  if ('coder' in root && !isCoder(root['coder'])) throw new ConfigError('coder must name a model and its limit in dollars');
  if ('oneRun' in root && typeof root['oneRun'] !== 'boolean') throw new ConfigError('oneRun must be true or false');
  if ('stored' in root) {
    const s = object(root['stored'], 'stored');
    known('stored', s, ['workflow', 'inputs', 'build', 'minutes']);
    if ('minutes' in s && !(Number.isInteger(s['minutes']) && Number(s['minutes']) >= 1 && Number(s['minutes']) <= 240)) throw new ConfigError('stored.minutes must be a whole number from 1 to 240');
    const b = object(s['build'], 'stored.build');
    known('stored.build', b, ['workflow', 'inputs']);
    for (const [name, x] of [['stored', s], ['stored.build', b]] as const) {
      if (!/^[\w-]+\.ya?ml$/.test(String(x['workflow']))) throw new ConfigError(`${name}.workflow must name a workflow file`);
      if (Object.values(object(x['inputs'], `${name}.inputs`)).some((v) => typeof v !== 'string')) throw new ConfigError(`${name}.inputs must hold texts`);
    }
    const said = Object.values(s['inputs'] as Record<string, string>).join(' ');
    if (!said.includes('<action>') || !said.includes('<name>')) throw new ConfigError('stored.inputs must hold <action> and <name>');
  }
  if ('first' in root) strings(root['first'], 'first');
  if ('group' in root && !(Number.isInteger(root['group']) && Number(root['group']) >= 1 && Number(root['group']) <= 100)) throw new ConfigError('group must be a whole number from 1 to 100');
  if ('atOnce' in root && !(Number.isInteger(root['atOnce']) && Number(root['atOnce']) >= 1 && Number(root['atOnce']) <= 20)) throw new ConfigError('atOnce must be a whole number from 1 to 20');
  if ('released' in root) {
    if (root['released'] !== false) throw new ConfigError('released can only be false; after the first release the line is taken out');
    if (kind === 'data') throw new ConfigError('released: a product of the type data keeps its data on a server, so it cannot say that nothing can be lost');
    const other = ['live', 'stored'].find((k) => k in root);
    if (other) throw new ConfigError(`released is false, and "${other}" says that the product is live`);
  }
  if ('undoTried' in root) {
    const undo = object(root['undoTried'], 'undoTried');
    if (Object.keys(undo).some((k) => k !== 'on' && k !== 'proof') || typeof undo['on'] !== 'string' || Number.isNaN(Date.parse(undo['on'])) || !/^https:\/\/\S+$/.test(String(undo['proof']))) throw new ConfigError('undoTried needs a date in "on" and a link in "proof"');
  }
  if (typeof root['lineEnabledAt'] !== 'string' || Number.isNaN(Date.parse(root['lineEnabledAt']))) throw new ConfigError('lineEnabledAt must be a date');
  return root as unknown as Config;
}
