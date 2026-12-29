#!/usr/bin/env node
// Makes the Cloudflare side of a website match the settings of the product. How to use it: cloudflare/README.md.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { ensureAccess, existingAccess } from './access.mjs';
import { answers } from './answers.mjs';
import { connect } from './api.mjs';
import { ensureDomains, ensureProject, ensureRuntime } from './pages.mjs';
import { environment, readAll, validate } from './settings.mjs';

function messages(hide, print, github) {
  const clean = (text) => [...hide].filter(Boolean).sort((x, y) => y.length - x.length).reduce((out, secret) => out.replaceAll(secret, '***'), text);
  const escape = (text) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  const line = (kind) => (title, text) => print(github ? `::${kind} title=${title}::${escape(clean(text))}` : `${kind === 'notice' ? '' : `${kind}: `}${title}: ${clean(text)}`);
  return { clean, say: line('notice'), warn: line('warning'), error: line('error') };
}

/**
 * live: false touches only the settings of previews, and only when production already stands behind its sign-in.
 * check: true writes nothing and says what it would do.
 */
export async function setup(settings, { env: variables = process.env, live = false, check = false, after = false, branch = '', fetch, ask, wait, print = console.log } = {}) {
  const hide = new Set();
  const { clean, say, warn } = messages(hide, print, !!variables.GITHUB_ACTIONS);
  try {
    validate(settings);
    const env = environment(variables, hide);
    const account = env.secret('CLOUDFLARE_ACCOUNT_ID');
    const api = connect({ token: env.secret('CLOUDFLARE_API_TOKEN'), check, fetch, wait });
    const a = `/accounts/${account}`;
    const { pages, worker, zone, domains = [], access } = settings;
    if (after) return await answers({ api, a, settings, live, branch, say, warn, ask, wait });

    readAll(settings, env);
    let project;
    let target;
    if (pages) {
      project = live || !access ? await ensureProject({ api, a, settings: pages, say }) : await api.get(`${a}/pages/projects/${pages.project}`);
      if (!project) throw new Error(`the project ${pages.project} does not exist yet: put the main branch online first`);
      target = { hosts: [...domains, project.subdomain, `*.${project.subdomain}`] };
    } else {
      let thing = (await api.list(`${a}/workers/workers`)).find((w) => w.name === worker);
      if (!thing && !live) throw new Error(`the Worker ${worker} does not exist yet: put the main branch online first`);
      if (!thing) {
        // Without code it answers nothing, so the sign-in stands before the first release.
        thing = { id: '(new)', ...(await api.write('POST', `${a}/workers/workers`, { name: worker })) };
        say('worker', `created ${worker}, still without code`);
      }
      target = { workerId: thing.id };
    }

    const context = { api, a, env, hide, say, warn, live };
    const app = access && (await (live ? ensureAccess : existingAccess)({ ...context, settings: access, target }));
    if (pages) {
      const uses = Object.values({ ...pages.vars, ...pages.preview?.vars }).map((v) => v?.from);
      const facts = {
        account,
        audience: app?.aud,
        team: uses.includes('team') ? (await api.get(`${a}/access/organizations`))?.auth_domain : undefined,
      };
      if (uses.includes('team') && !facts.team) throw new Error('Cloudflare gave no name of the sign-in (auth_domain): is Zero Trust switched on?');
      if (uses.includes('audience') && !facts.audience) throw new Error(`the application "${access.app}" came back without its number (aud)`);
      await ensureRuntime({ ...context, settings: pages, facts }, project);
      if (live && domains.length) await ensureDomains({ ...context, settings: pages, zone, domains }, project.subdomain);
    }
    const count = api.writes.length;
    say('cloudflare', count ? `${count} ${check ? 'change(s) would be made; nothing was written' : 'change(s) made'}` : 'everything is as the settings say');
    return api.writes;
  } catch (error) {
    throw new Error(clean(error.message));
  }
}

async function main() {
  const { values } = parseArgs({
    options: { config: { type: 'string' }, live: { type: 'boolean' }, check: { type: 'boolean' }, after: { type: 'boolean' }, branch: { type: 'string' } },
  });
  if (!values.config) throw new Error('--config names the settings of the product');
  const settings = (await import(pathToFileURL(resolve(values.config)).href)).default;
  await setup(settings, values);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    messages(new Set(), console.error, !!process.env.GITHUB_ACTIONS).error('cloudflare', error.message);
    process.exitCode = 1;
  });
}
