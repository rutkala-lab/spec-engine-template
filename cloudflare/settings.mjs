// Reads the settings of a product, refuses what it does not know, and fills in the values from the environment.
import { randomBytes } from 'node:crypto';

export const BINDINGS = [
  'ai_bindings', 'analytics_engine_datasets', 'browsers', 'd1_databases', 'durable_object_namespaces',
  'hyperdrive_bindings', 'kv_namespaces', 'mtls_certificates', 'queue_producers', 'r2_buckets', 'services',
  'vectorize_bindings',
];
const SHAPE = {
  '': ['pages', 'worker', 'zone', 'domains', 'access'],
  pages: ['project', 'branch', 'compatibilityDate', 'compatibilityFlags', 'vars', 'secrets', 'bindings', 'preview'],
  'pages.preview': ['vars', 'secrets', 'bindings'],
  access: ['app', 'session', 'people', 'tokens', 'open', 'endSessions'],
  'access.people': ['rule', 'emails'],
  'access.tokens': ['rule', 'clientIds'],
};
const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

function refuse(why) {
  throw new Error(`settings: ${why}`);
}
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

function known(at, value) {
  if (value === undefined) return;
  if (!isObject(value)) refuse(`${at || 'the default export'} has to be an object`);
  for (const name of Object.keys(value)) {
    if (!SHAPE[at].includes(name)) refuse(`unknown name ${at ? `${at}.` : ''}${name}`);
  }
}
function text(at, value) {
  if (typeof value !== 'string' || !value.trim()) refuse(`${at} is missing`);
}

function variables(at, given, secret) {
  if (given === undefined) return;
  if (!isObject(given)) refuse(`${at} has to be an object`);
  for (const [name, value] of Object.entries(given)) {
    if (value === null) continue;
    if (typeof value === 'string') {
      if (secret) refuse(`${at}.${name} is written into the file; name the environment variable: { env: "NAME" }`);
      continue;
    }
    const kinds = isObject(value) ? Object.keys(value) : [];
    const good = secret
      ? (kinds.length === 1 && ((kinds[0] === 'env' && value.env) || (kinds[0] === 'random' && value.random >= 16)))
      : (kinds.length === 1 && ((kinds[0] === 'env' && value.env) || (kinds[0] === 'from' && ['account', 'team', 'audience'].includes(value.from))));
    if (!good) refuse(`${at}.${name}: ${secret ? '{ env: "NAME" }, { random: 32 } or null' : 'a text, { env: "NAME" }, { from: "account" | "team" | "audience" } or null'}`);
  }
}
function bindings(at, given) {
  if (given === undefined) return;
  if (!isObject(given)) refuse(`${at} has to be an object`);
  for (const [kind, names] of Object.entries(given)) {
    if (!BINDINGS.includes(kind)) refuse(`unknown kind of binding ${at}.${kind}`);
    if (!isObject(names)) refuse(`${at}.${kind} has to be an object`);
  }
}

export function validate(settings) {
  known('', settings);
  const { pages, worker, zone, domains = [], access } = settings;
  if (!!pages === !!worker) refuse('name either pages or worker');
  if (pages) {
    known('pages', pages);
    known('pages.preview', pages.preview);
    text('pages.project', pages.project);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(pages.compatibilityDate ?? '')) refuse('pages.compatibilityDate has to be a day, such as "2026-10-01"');
    for (const [at, part] of [['pages', pages], ['pages.preview', pages.preview ?? {}]]) {
      variables(`${at}.vars`, part.vars, false);
      variables(`${at}.secrets`, part.secrets, true);
      bindings(`${at}.bindings`, part.bindings);
      const both = Object.keys(part.vars ?? {}).find((name) => name in (part.secrets ?? {}));
      if (both) refuse(`${both} is in ${at}.vars and in ${at}.secrets`);
    }
  } else {
    text('worker', worker);
    if (!access) refuse('a worker without access has nothing to set up here: wrangler does the rest');
    if (domains.length || zone) refuse('the domains of a worker stand in its wrangler file (routes with custom_domain)');
  }
  if (!Array.isArray(domains)) refuse('domains has to be a list');
  if (domains.length) text('zone', zone);
  for (const domain of domains) {
    if (!HOST.test(domain)) refuse(`${domain} is no domain in small letters`);
    if (domain !== zone && !domain.endsWith(`.${zone}`)) refuse(`${domain} does not belong to the zone ${zone}`);
  }
  if (new Set(domains).size !== domains.length) refuse('a domain is named twice');
  if (access) {
    known('access', access);
    text('access.app', access.app);
    if (!access.people) refuse('access.people is missing: without a rule nobody gets in');
    known('access.people', access.people);
    text('access.people.rule', access.people.rule);
    text('access.people.emails.env', access.people.emails?.env);
    if (access.tokens) {
      known('access.tokens', access.tokens);
      text('access.tokens.rule', access.tokens.rule);
      text('access.tokens.clientIds.env', access.tokens.clientIds?.env);
      if (access.tokens.rule === access.people.rule) refuse('the rule for tokens needs a name of its own');
    }
    if (access.session !== undefined && !/^\d+(m|h)$/.test(access.session)) refuse('access.session: such as "24h"');
    if (access.endSessions !== undefined && typeof access.endSessions !== 'boolean') refuse('access.endSessions is true or false');
    for (const path of access.open ?? []) {
      if (typeof path !== 'string' || !path.startsWith('/')) refuse('access.open holds paths that start with /');
      if (/^\/\**$/.test(path)) refuse(`access.open: ${path} would open everything`);
    }
  }
  const usesAccess = [pages?.vars, pages?.preview?.vars].some((vars) =>
    Object.values(vars ?? {}).some((v) => ['team', 'audience'].includes(v?.from)));
  if (usesAccess && !access) refuse('{ from: "team" } and { from: "audience" } need access');
  return settings;
}

/** Values from the environment. Everything secret goes on the list `hide`, so that no message can show it. */
export function environment(env, hide) {
  const read = (name) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`missing environment variable ${name}`);
    return value;
  };
  const items = (name) => (env[name] ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  return {
    read,
    secret(name) {
      const value = read(name);
      hide.add(value);
      return value;
    },
    emails(name) {
      const all = items(name);
      all.forEach((email) => hide.add(email));
      if (!all.length) throw new Error(`missing environment variable ${name}`);
      const wrong = all.findIndex((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
      if (wrong >= 0) throw new Error(`${name}: number ${wrong + 1} of ${all.length} is no e-mail address`);
      return all;
    },
    ids(name) {
      const all = items(name);
      all.forEach((id) => hide.add(id));
      return all;
    },
    random(bytes) {
      const value = randomBytes(bytes).toString('hex');
      hide.add(value);
      return value;
    },
  };
}

/** Reads every value the settings name, so that a missing one stops the run before the first write. */
export function readAll(settings, env) {
  const look = (value) => {
    if (value === null || typeof value !== 'object') return;
    const keys = Object.keys(value);
    if (keys.length === 1 && typeof value.env === 'string') env.read(value.env);
    else for (const key of keys) look(value[key]);
  };
  if (settings.pages) for (const part of [settings.pages, settings.pages.preview ?? {}]) [part.vars, part.secrets, part.bindings].forEach((x) => look(x ?? null));
  if (settings.access) env.emails(settings.access.people.emails.env);
}
