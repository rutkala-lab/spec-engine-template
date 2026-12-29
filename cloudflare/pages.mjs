// The Pages project: variables, keys and bindings for production and previews; its domains and their DNS records.
import { BINDINGS } from './settings.mjs';

const merge = (base = {}, more = {}) => ({ ...base, ...more });

export async function ensureProject({ api, a, settings, say }) {
  const path = `${a}/pages/projects/${settings.project}`;
  const project = await api.get(path);
  if (project) return project;
  const made = await api.write('POST', `${a}/pages/projects`, { name: settings.project, production_branch: settings.branch ?? 'main' });
  const whole = { subdomain: `${settings.project}.pages.dev`, ...made };
  say('pages project', `created ${settings.project} (${whole.subdomain})`);
  return whole;
}

/** What one environment should hold. A key made by chance is another one in each environment. */
function wanted(settings, kind, { env, facts }) {
  const own = kind === 'preview' ? settings.preview : undefined;
  const env_vars = {};
  for (const [name, value] of Object.entries(merge(settings.vars, own?.vars))) {
    if (value === null) env_vars[name] = null;
    else env_vars[name] = { type: 'plain_text', value: typeof value === 'string' ? value : value.env ? env.read(value.env) : facts[value.from] };
  }
  for (const [name, value] of Object.entries(merge(settings.secrets, own?.secrets))) {
    if (value === null) env_vars[name] = null;
    else env_vars[name] = { type: 'secret_text', value: value.env ? env.secret(value.env) : env.random(value.random) };
  }
  const config = { compatibility_date: settings.compatibilityDate, env_vars };
  if (settings.compatibilityFlags) config.compatibility_flags = settings.compatibilityFlags;
  for (const group of new Set([...Object.keys(settings.bindings ?? {}), ...Object.keys(own?.bindings ?? {})])) {
    config[group] = Object.fromEntries(
      Object.entries(merge(settings.bindings?.[group], own?.bindings?.[group])).map(([name, value]) => [name, fill(value, env)]),
    );
  }
  return config;
}
/** `{ env: "NAME" }` anywhere in a binding is replaced with the value of the variable. */
function fill(value, env) {
  if (value === null || typeof value !== 'object') return value;
  if (Object.keys(value).length === 1 && typeof value.env === 'string') return env.read(value.env);
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, fill(inner, env)]));
}

/** Only what differs. The value of a key can't be read back, so every key is sent again. */
function difference(now = {}, want) {
  const change = {};
  if (String(now.compatibility_date ?? '').slice(0, 10) !== want.compatibility_date) change.compatibility_date = want.compatibility_date;
  if (want.compatibility_flags && JSON.stringify(now.compatibility_flags ?? []) !== JSON.stringify(want.compatibility_flags)) {
    change.compatibility_flags = want.compatibility_flags;
  }
  for (const group of ['env_vars', ...BINDINGS]) {
    for (const [name, value] of Object.entries(want[group] ?? {})) {
      const has = now[group]?.[name];
      const equal = value === null ? !has : has && value.type !== 'secret_text' && Object.keys(value).every((k) => JSON.stringify(has[k]) === JSON.stringify(value[k]));
      if (!equal) (change[group] ??= {})[name] = value;
    }
  }
  return change;
}
const names = (config = {}) => ['env_vars', ...BINDINGS].flatMap((group) => Object.keys(config[group] ?? {})).sort();

export async function ensureRuntime({ api, a, settings, env, facts, live, say, warn }, project) {
  const kinds = live ? ['production', 'preview'] : ['preview'];
  const deployment_configs = {};
  const wants = {};
  for (const kind of kinds) {
    const now = project.deployment_configs?.[kind];
    wants[kind] = wanted(settings, kind, { env, facts });
    const change = difference(now, wants[kind]);
    if (Object.keys(change).length) deployment_configs[kind] = change;
    const extra = names(now).filter((name) => !['env_vars', ...BINDINGS].some((group) => name in (wants[kind][group] ?? {})));
    if (extra.length) warn('pages project', `${kind} also holds ${extra.join(', ')}, which the settings do not name; null deletes a name`);
  }
  if (!Object.keys(deployment_configs).length) return;
  const after = await api.write('PATCH', `${a}/pages/projects/${settings.project}`, { deployment_configs });
  for (const [kind, change] of Object.entries(deployment_configs)) {
    const parts = Object.entries(change).flatMap(([key, value]) =>
      key === 'env_vars' || BINDINGS.includes(key) ? Object.entries(value).map(([name, v]) => (v === null ? `${name} deleted` : name)) : [key]);
    say('pages project', `${settings.project}, ${kind}: set ${parts.join(', ')}`);
  }
  if (api.check) return;
  // The answer holds the project as it is now: look whether Cloudflare did what was asked, and nothing else.
  for (const kind of ['production', 'preview']) {
    const has = names(after.deployment_configs?.[kind]);
    const expected = new Set(names(project.deployment_configs?.[kind]));
    for (const group of ['env_vars', ...BINDINGS]) {
      for (const [name, value] of Object.entries(wants[kind]?.[group] ?? {})) value === null ? expected.delete(name) : expected.add(name);
    }
    const odd = [...expected].filter((name) => !has.includes(name)).concat(has.filter((name) => !expected.has(name)));
    if (odd.length) throw new Error(`${settings.project}, ${kind}: after the change Cloudflare holds something else than expected: ${odd.join(', ')}`);
  }
}

/** First the domain, then the record: a record without the domain answers with error 522. No record is ever deleted. */
export async function ensureDomains({ api, a, settings, zone, domains, say, warn }, target) {
  const path = `${a}/pages/projects/${settings.project}/domains`;
  const zoneId = (await api.list(`/zones?name=${zone}`))[0]?.id;
  if (!zoneId) throw new Error(`the key does not see the zone ${zone}`);
  const plans = [];
  for (const host of domains) {
    const records = (await api.list(`/zones/${zoneId}/dns_records?name=${host}`)).filter((r) => ['A', 'AAAA', 'CNAME'].includes(r.type));
    if (records.length > 1 || (records[0] && records[0].type !== 'CNAME')) {
      throw new Error(`${host} has other DNS records (${records.map((r) => `${r.type} ${r.content}`).join(', ')}). Something else may answer there: delete them by hand first`);
    }
    plans.push([host, records[0]]);
  }
  const attached = await api.list(path);
  for (const [host, record] of plans) {
    if (!attached.some((d) => d.name === host)) {
      await api.write('POST', path, { name: host });
      say('domain', `${host} attached to ${settings.project}`);
    }
    if (record?.content === target && record.proxied) continue;
    if (record) {
      say('dns, value before', `${host} was CNAME ${record.content} (proxied: ${record.proxied})`);
      await api.write('PATCH', `/zones/${zoneId}/dns_records/${record.id}`, { content: target, proxied: true });
    } else {
      await api.write('POST', `/zones/${zoneId}/dns_records`, { type: 'CNAME', name: host, content: target, proxied: true, comment: `${settings.project} (Pages)` });
    }
    say('dns', `${host} is now CNAME ${target}`);
  }
  if (api.check) return;
  for (const domain of await api.list(path)) {
    if (!domains.includes(domain.name)) warn('domain', `${domain.name} is attached too, but the settings do not name it`);
    else if (domain.status !== 'active') warn('domain', `${domain.name}: ${domain.status}. A new domain needs some minutes for its certificate`);
  }
}
