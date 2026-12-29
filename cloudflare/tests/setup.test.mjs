import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setup } from '../setup.mjs';
import { validate } from '../settings.mjs';
import { ACCOUNT, Cloudflare, TOKEN } from './fake.mjs';

const ENV = {
  CLOUDFLARE_API_TOKEN: TOKEN,
  CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
  SIGN_IN_EMAILS: 'a@example.org, b@example.org',
  STORAGE_KEY: 'key-of-the-storage',
  BUCKET: 'files',
};
const SITE = { pages: { project: 'site', compatibilityDate: '2026-12-01' }, zone: 'example.com', domains: ['example.com', 'www.example.com'] };
const PORTAL = {
  pages: {
    project: 'portal',
    compatibilityDate: '2026-12-01',
    vars: { PREFIX: 'v1', ACCOUNT: { from: 'account' }, TEAM: { from: 'team' }, AUDIENCE: { from: 'audience' } },
    secrets: { STORAGE_KEY: { env: 'STORAGE_KEY' }, SIGNING_KEY: { random: 32 } },
    bindings: { r2_buckets: { FILES: { name: { env: 'BUCKET' } } } },
  },
  zone: 'example.com',
  domains: ['portal.example.com'],
  access: { app: 'portal', people: { rule: 'people', emails: { env: 'SIGN_IN_EMAILS' } }, tokens: { rule: 'keys', clientIds: { env: 'KEY_IDS' } } },
};
const WORKER = { worker: 'my-worker', access: { app: 'my-worker', people: PORTAL.access.people } };

async function run(here, settings, options = {}) {
  const printed = [];
  const { env, ...rest } = options;
  const result = await setup(settings, { env: { ...ENV, ...env }, live: true, fetch: here.fetch, wait: 0, print: (line) => printed.push(line), ...rest }).then(
    (writes) => ({ writes }),
    (error) => ({ error: error.message }),
  );
  here.last = here.writes.splice(0);
  return { ...result, printed: printed.join('\n') };
}
const calls = (here) => here.last.map((w) => `${w.method} ${w.path}`);

test('a public site: project, domains, records, and a second run writes nothing', async () => {
  const here = new Cloudflare();
  assert.equal((await run(here, SITE)).error, undefined);
  assert.deepEqual(calls(here), [
    'POST /pages/projects', 'PATCH /pages/projects/site',
    'POST /pages/projects/site/domains', 'POST /zones/zone-1/dns_records',
    'POST /pages/projects/site/domains', 'POST /zones/zone-1/dns_records',
  ]);
  assert.deepEqual(here.records.map((r) => [r.name, r.type, r.content, r.proxied]), [['example.com', 'CNAME', 'site.pages.dev', true], ['www.example.com', 'CNAME', 'site.pages.dev', true]]);
  const second = await run(here, SITE);
  assert.deepEqual(here.last, []);
  assert.match(second.printed, /everything is as the settings say/);
});

test('a site with sign-in: the sign-in stands before the settings and the domain', async () => {
  const here = new Cloudflare();
  assert.equal((await run(here, PORTAL)).error, undefined);
  const order = calls(here);
  assert.ok(order.indexOf('POST /access/apps') < order.indexOf('PATCH /pages/projects/portal'));
  assert.ok(order.indexOf('POST /access/apps') < order.indexOf('POST /pages/projects/portal/domains'));
  const [app] = here.apps;
  assert.deepEqual(app.destinations.map((d) => d.uri), ['portal.example.com', 'portal.pages.dev', '*.portal.pages.dev']);
  const { production, preview } = here.projects.portal.deployment_configs;
  assert.equal(production.env_vars.AUDIENCE.value, 'number-of-the-app');
  assert.equal(production.env_vars.TEAM.value, 'team.cloudflareaccess.com');
  assert.deepEqual(preview.r2_buckets, { FILES: { name: 'files' } });
});

test('a key made by chance is another one for previews', async () => {
  const here = new Cloudflare();
  await run(here, PORTAL);
  const { production, preview } = here.last.find((w) => w.method === 'PATCH').body.deployment_configs;
  assert.match(production.env_vars.SIGNING_KEY.value, /^[0-9a-f]{64}$/);
  assert.notEqual(production.env_vars.SIGNING_KEY.value, preview.env_vars.SIGNING_KEY.value);
});

test('a second run sends only the keys again, because their values cannot be read back', async () => {
  const here = new Cloudflare();
  await run(here, PORTAL);
  await run(here, PORTAL);
  assert.deepEqual(calls(here), ['PATCH /pages/projects/portal']);
  assert.deepEqual(Object.keys(here.last[0].body.deployment_configs.production.env_vars), ['STORAGE_KEY', 'SIGNING_KEY']);
});

test('the name is taken in the world: sign-in and records follow the address Cloudflare gave', async () => {
  const here = new Cloudflare({ projects: { taken: {} } });
  await run(here, PORTAL);
  assert.deepEqual(here.apps[0].destinations.map((d) => d.uri).slice(1), ['portal-x7k.pages.dev', '*.portal-x7k.pages.dev']);
  assert.equal(here.records[0].content, 'portal-x7k.pages.dev');
});

test('no secret value and no address of a person is printed, also not in an error', async () => {
  for (const refuse of [null, (m, p, body) => m === 'POST' && p === '/access/apps' && [400, `bad: ${ENV.STORAGE_KEY} a@example.org ${ACCOUNT} ${JSON.stringify(body.policies)}`]]) {
    const here = new Cloudflare();
    here.refuse = refuse;
    const { printed, error = '' } = await run(here, PORTAL);
    if (refuse) assert.match(error, /bad: \*\*\*|bad/);
    for (const secret of [TOKEN, ACCOUNT, 'a@example.org', 'b@example.org']) assert.ok(!(printed + error).includes(secret), secret);
  }
});

test('null deletes a name; a name the settings do not know stays and is reported', async () => {
  const here = new Cloudflare();
  await run(here, PORTAL);
  here.projects.portal.deployment_configs.production.env_vars.BY_HAND = { type: 'plain_text', value: 'x' };
  const { secrets, ...pages } = PORTAL.pages;
  const { printed } = await run(here, { ...PORTAL, pages: { ...pages, secrets: { ...secrets, STORAGE_KEY: null } } });
  const { production } = here.projects.portal.deployment_configs;
  assert.ok(!('STORAGE_KEY' in production.env_vars));
  assert.ok('BY_HAND' in production.env_vars);
  assert.match(printed, /warning: pages project: production also holds BY_HAND/);
  const again = await run(here, { ...PORTAL, pages: { ...pages, secrets: { STORAGE_KEY: null } } });
  assert.deepEqual(again.writes, []);
});

test('Cloudflare holds something else after the change: the setup says so', async () => {
  const here = new Cloudflare();
  await run(here, PORTAL);
  const real = here.pages;
  here.pages = function (method, part, ...rest) {
    if (method === 'PATCH') delete this.projects.portal.deployment_configs.production.r2_buckets;
    return real.call(this, method, part, ...rest);
  };
  assert.match((await run(here, PORTAL)).error, /production: after the change .*FILES/);
});

test('a preview writes only its own settings', async () => {
  const here = new Cloudflare();
  await run(here, PORTAL);
  const production = structuredClone(here.projects.portal.deployment_configs.production);
  const { error } = await run(here, PORTAL, { live: false, env: { SIGN_IN_EMAILS: 'someone@else.org' } });
  assert.equal(error, undefined);
  assert.deepEqual(calls(here), ['PATCH /pages/projects/portal']);
  assert.deepEqual(Object.keys(here.last[0].body.deployment_configs), ['preview']);
  assert.deepEqual(here.projects.portal.deployment_configs.production, production);
});

test('previews can get other values', async () => {
  const here = new Cloudflare();
  await run(here, { ...SITE, pages: { ...SITE.pages, vars: { MODE: 'live' }, preview: { vars: { MODE: 'sample' } } } });
  const { production, preview } = here.projects.site.deployment_configs;
  assert.deepEqual([production.env_vars.MODE.value, preview.env_vars.MODE.value], ['live', 'sample']);
});

test('a preview without a sign-in must not exist', async () => {
  const here = new Cloudflare();
  assert.match((await run(here, PORTAL, { live: false })).error, /put the main branch online first/);
  await run(here, PORTAL);
  here.apps[0].destinations.pop(); // the previews are no longer covered
  assert.match((await run(here, PORTAL, { live: false })).error, /does not cover this site yet/);
  assert.deepEqual(here.last, []);
});

test('check writes nothing and names every change', async () => {
  const here = new Cloudflare();
  const { writes, printed } = await run(here, PORTAL, { check: true });
  assert.deepEqual(here.last, []);
  assert.equal(writes.length, 7);
  assert.match(printed, /7 change\(s\) would be made; nothing was written/);
});

test('DNS: another site is moved with its old value printed; other records are not touched', async () => {
  const cname = { id: 'r1', name: 'www.example.com', type: 'CNAME', content: 'old.example.net', proxied: false };
  const mail = { id: 'r2', name: 'example.com', type: 'MX', content: 'mail.example.net' };
  const here = new Cloudflare({ records: [cname, mail] });
  const { printed } = await run(here, SITE);
  assert.match(printed, /www\.example\.com was CNAME old\.example\.net \(proxied: false\)/);
  assert.deepEqual(here.records.find((r) => r.id === 'r2'), mail);
  assert.equal(here.records.find((r) => r.id === 'r1').content, 'site.pages.dev');

  const server = new Cloudflare({ records: [cname, { id: 'r3', name: 'example.com', type: 'A', content: '192.0.2.1' }] });
  const { error } = await run(server, SITE);
  assert.match(error, /example\.com has other DNS records \(A 192\.0\.2\.1\)/);
  assert.deepEqual(calls(server), ['POST /pages/projects', 'PATCH /pages/projects/site']);
});

test('keys of programs get a rule of their own; without a value there is none', async () => {
  const here = new Cloudflare({ service_tokens: [{ id: 'token-1', client_id: 'abc.access' }] });
  const { printed } = await run(here, PORTAL);
  assert.match(printed, /KEY_IDS is empty: no rule for keys/);
  assert.equal(here.apps[0].policies.length, 1);
  for (let i = 0; i < 2; i++) await run(here, PORTAL, { env: { KEY_IDS: 'abc.access' } });
  assert.deepEqual(here.policies.map((p) => [p.name, p.decision, p.include]).at(-1), ['keys', 'non_identity', [{ service_token: { token_id: 'token-1' } }]]);
  assert.equal(here.policies.length, 2);
  assert.equal(here.apps[0].policies.length, 2);
  const unknown = await run(here, PORTAL, { env: { KEY_IDS: 'nobody.access' } });
  assert.match(unknown.error, /knows no service token for number 1/);
  assert.deepEqual(here.last, []);
});

const shared = () => ({
  apps: [
    { id: 'other', name: 'other portal', policies: [{ id: 'rule' }], destinations: [] },
    { id: 'foreign', name: 'foreign', policies: [{ id: 'something' }], destinations: [] },
  ],
  policies: [{ id: 'rule', name: 'people', decision: 'allow', session_duration: '24h', include: [{ email: { email: 'a@example.org' } }, { email: { email: 'gone@example.org' } }] }],
});
test('a removed account is signed out of every application with the rule', async () => {
  const here = new Cloudflare(shared());
  const { printed } = await run(here, PORTAL, { env: { SIGN_IN_EMAILS: 'a@example.org' } });
  assert.equal(calls(here).filter((c) => c.endsWith('/revoke_tokens')).length, 2);
  assert.match(printed, /1 account\(s\) removed, sessions of 2 application\(s\) ended/);
  assert.ok(!printed.includes('gone@'));
});
test('another order, capital letters or one more account sign nobody out', async () => {
  const here = new Cloudflare(shared());
  await run(here, PORTAL, { env: { SIGN_IN_EMAILS: 'GONE@example.org,new@example.org , a@example.org' } });
  assert.equal(calls(here).filter((c) => c.endsWith('/revoke_tokens')).length, 0);
});
test('sessions could not be ended: the accounts of before are back, so the next run tries again', async () => {
  const here = new Cloudflare(shared());
  const env = { SIGN_IN_EMAILS: 'a@example.org' };
  here.refuse = (method, path) => path.endsWith('/revoke_tokens') && [403, 'forbidden'];
  const { error } = await run(here, PORTAL, { env });
  assert.match(error, /accounts of before are back.*403.*forbidden/);
  assert.equal(here.policies[0].include.length, 2);
  here.refuse = null;
  await run(here, PORTAL, { env });
  assert.equal(here.policies[0].include.length, 1);
  assert.equal(calls(here).filter((c) => c.endsWith('/revoke_tokens')).length, 2);
});
test('endSessions: false leaves open sessions and says how long they last', async () => {
  const here = new Cloudflare(shared());
  const { printed } = await run(here, { ...PORTAL, access: { ...PORTAL.access, endSessions: false } }, { env: { SIGN_IN_EMAILS: 'a@example.org' } });
  assert.equal(calls(here).filter((c) => c.endsWith('/revoke_tokens')).length, 0);
  assert.match(printed, /an open session lasts up to 24h/);
});

test('what was changed by hand in the sign-in comes back', async () => {
  const here = new Cloudflare();
  await run(here, PORTAL);
  here.policies[0].include.push({ everyone: {} });
  here.apps[0].destinations.shift();
  await run(here, PORTAL);
  assert.equal(here.policies[0].include.length, 2);
  assert.equal(here.apps[0].destinations.length, 3);
});

test('open paths are open, all others stay closed', async () => {
  const here = new Cloudflare();
  await run(here, { ...PORTAL, access: { ...PORTAL.access, open: ['/embed', '/embed/*'] } });
  for (const place of here.apps[0].destinations) assert.deepEqual(place.overrides.map((o) => o.path_pattern), ['/embed', '/embed/*']);
  await run(here, PORTAL);
  assert.ok(here.apps[0].destinations.every((place) => !place.overrides));
});

test('two things of one name: nothing is written', async () => {
  const here = new Cloudflare();
  await run(here, PORTAL);
  here.apps.push({ ...here.apps[0], id: 'twin' });
  assert.match((await run(here, PORTAL)).error, /2 applications named "portal"/);
  assert.ok(!calls(here).some((c) => c.includes('/access/')));
});

test('long lists are read to the end', async () => {
  const here = new Cloudflare();
  await run(here, PORTAL);
  here.pageSize = 1;
  here.apps.unshift({ id: 'first', name: 'first', policies: [], destinations: [] });
  here.policies.unshift({ id: 'first-rule', name: 'first' });
  await run(here, PORTAL);
  assert.equal(here.apps.length, 2);
  assert.equal(here.policies.length, 2);
});

test('a Worker: it is made without code, then the sign-in covers all its addresses', async () => {
  const here = new Cloudflare();
  assert.equal((await run(here, WORKER)).error, undefined);
  assert.equal(calls(here)[0], 'POST /workers/workers');
  assert.deepEqual(here.apps[0].destinations, [{ type: 'worker', worker_id: here.workers[0].id }]);
  await run(here, WORKER);
  assert.deepEqual(here.last, []);
  assert.equal((await run(here, WORKER, { live: false })).error, undefined);
  assert.match((await run(new Cloudflare(), WORKER, { live: false })).error, /does not exist yet/);
});

const page = (status, location) => async () => new Response(null, { status, headers: location ? { location } : {} });
const SIGN_IN = 'https://team.cloudflareaccess.com/cdn-cgi/access/login/x';
test('after the deploy: every address asks for the sign-in, or the step fails', async () => {
  const here = new Cloudflare();
  await run(here, PORTAL);
  assert.deepEqual((await run(here, PORTAL, { after: true, ask: page(302, SIGN_IN) })).writes, ['portal.example.com', 'portal.pages.dev']);
  assert.match((await run(here, PORTAL, { after: true, ask: page(200) })).error, /not behind the sign-in: portal\.example\.com: 200/);
  assert.match((await run(here, PORTAL, { after: true, ask: page(302, 'https://cloudflareaccess.com.evil.example/') })).error, /not behind/);
  here.deployments = [{ url: 'https://ab12.portal.pages.dev', aliases: ['https://my-branch.portal.pages.dev'], deployment_trigger: { metadata: { branch: 'my/branch' } } }];
  assert.deepEqual((await run(here, PORTAL, { after: true, live: false, branch: 'my/branch', ask: page(302, SIGN_IN) })).writes, ['ab12.portal.pages.dev', 'my-branch.portal.pages.dev']);
  assert.match((await run(here, PORTAL, { after: true, live: false, branch: 'none', ask: page(302, SIGN_IN) })).error, /no preview of the branch none/);
});
test('after the deploy: a public site answers, a Worker is asked at all its addresses', async () => {
  const here = new Cloudflare();
  await run(here, SITE);
  let asked = 0;
  const slow = async () => (++asked < 4 ? Promise.reject(new Error('no certificate yet')) : new Response('hello'));
  assert.equal((await run(here, SITE, { after: true, ask: slow })).writes.length, 3);
  assert.deepEqual((await run(here, WORKER, { after: true, ask: page(302, SIGN_IN) })).writes, ['app.example.com', 'my-worker.someone.workers.dev']);
});

const GIT = { type: 'github', config: { owner: 'someone', repo_name: 'site', production_branch: 'main', deployments_enabled: true, production_deployments_enabled: true, preview_deployment_setting: 'all' } };
const connected = async (config = {}) => {
  const here = new Cloudflare();
  await run(here, SITE);
  here.projects.site.source = { ...GIT, config: { ...GIT.config, ...config } };
  return here;
};
const online = { ask: async () => new Response('hello') };
test('a Pages project that Cloudflare publishes from Git too: named, not stopped, and with the place to switch it off', async () => {
  for (const check of [true, false]) {
    const { error, printed } = await run(await connected(), SITE, { check });
    assert.equal(error, undefined);
    assert.match(printed, /second way to go live: .*every push to main of the github repository someone\/site as the live site.*Branch control: turn off/);
    assert.match(printed, /as previews.*Preview branch" to None/);
  }
});
test('after the deploy the second way makes the run red, for a preview only the one of previews', async () => {
  const here = await connected({ preview_deployment_setting: 'none' });
  assert.match((await run(here, SITE, { ...online, after: true })).error, /^Cloudflare also publishes every push to main/);
  here.deployments = [{ url: 'https://ab12.site.pages.dev', deployment_trigger: { metadata: { branch: 'b' } } }];
  const preview = await run(here, SITE, { ...online, after: true, live: false, branch: 'b' });
  assert.equal(preview.error, undefined);
  assert.match(preview.printed, /second way to go live/);
  const both = await run(here, SITE, { after: true, ask: async () => new Response('', { status: 500 }) });
  assert.match(both.error, /does not answer: .*Cloudflare also publishes/);
});
test('a connection that publishes nothing is no second way', async () => {
  for (const config of [{ deployments_enabled: false }, { production_deployments_enabled: false, preview_deployment_setting: 'none' }]) {
    const here = await connected(config);
    assert.doesNotMatch((await run(here, SITE)).printed, /second way/);
    assert.equal((await run(here, SITE, { ...online, after: true })).error, undefined);
  }
});
test('a Worker that Cloudflare builds from Git too', async () => {
  const here = new Cloudflare();
  assert.doesNotMatch((await run(here, WORKER)).printed, /second way/);
  assert.doesNotMatch((await run(here, WORKER)).printed, /second way/);
  const { id } = here.workers[0];
  const build = { git_repository: { provider_type: 'github', provider_account_name: 'someone', repo_name: 'app', branch: 'main' }, production_settings: { deploy_command: 'npx wrangler deploy' }, previews_enabled: false };
  here.builds[id] = build;
  const { error, printed } = await run(here, WORKER);
  assert.equal(error, undefined);
  assert.match(printed, /deploys every push to main of the github repository someone\/app\. .*my-worker, Settings, Builds, Disconnect/);
  const after = { after: true, ask: page(302, SIGN_IN) };
  assert.match((await run(here, WORKER, after)).error, /^Cloudflare also builds and deploys/);
  here.builds[id] = { ...build, production_settings: { deploy_command: 'npx wrangler versions upload' } };
  assert.equal((await run(here, WORKER, after)).error, undefined);
  here.refuse = (method, path) => path.startsWith('/builds/') && [403, 'Invalid token'];
  const blind = await run(here, WORKER, after);
  assert.equal(blind.error, undefined);
  assert.match(blind.printed, /could not look whether a Git connection deploys my-worker too .*Invalid token/);
});

test('a public address may lead to another address of the site, and nowhere else', async () => {
  const here = new Cloudflare();
  await run(here, SITE);
  const www = (to) => async (url) => (url.includes('www.') ? new Response(null, { status: 301, headers: { location: to } }) : new Response('hello'));
  assert.equal((await run(here, SITE, { after: true, ask: www('https://example.com/') })).error, undefined);
  for (const to of ['https://elsewhere.example/', 'https://www.example.com/', '/again']) assert.match((await run(here, SITE, { after: true, ask: www(to) })).error, /www\.example\.com: 301/);
});

test('a question is asked again when Cloudflare is busy, a write is not', async () => {
  const here = new Cloudflare();
  let busy = 2;
  here.refuse = (method) => method === 'GET' && busy-- > 0 && [503, 'busy'];
  assert.equal((await run(here, SITE)).error, undefined);
  let tries = 0;
  const other = new Cloudflare();
  other.refuse = (method) => method === 'POST' && ++tries && [503, 'busy'];
  assert.match((await run(other, SITE)).error, /POST .*\/pages\/projects: 503 1503 busy/);
  assert.equal(tries, 1);
});

test('a wrong number of the account is an error, not an empty account', async () => {
  const env = { CLOUDFLARE_ACCOUNT_ID: 'typing-mistake' };
  assert.match((await run(new Cloudflare(), SITE, { env, check: true })).error, /7003 Could not route/);
  assert.match((await run(new Cloudflare(), PORTAL, { env, live: false })).error, /7003 Could not route/);
});

test('missing or wrong values from the environment stop before anything is written', async () => {
  for (const [env, why] of [
    [{ CLOUDFLARE_API_TOKEN: '' }, /missing environment variable CLOUDFLARE_API_TOKEN/],
    [{ SIGN_IN_EMAILS: ' , ' }, /missing environment variable SIGN_IN_EMAILS/],
    [{ STORAGE_KEY: '' }, /missing environment variable STORAGE_KEY/],
    [{ BUCKET: '' }, /missing environment variable BUCKET/],
    [{ SIGN_IN_EMAILS: 'a@example.org, nobody' }, /number 2 of 2 is no e-mail address/],
  ]) {
    const here = new Cloudflare();
    assert.match((await run(here, PORTAL, { env })).error, why);
    assert.deepEqual(here.last, []);
  }
});

test('settings that are not understood are refused', () => {
  const pages = SITE.pages;
  for (const [settings, why] of [
    [{}, /either pages or worker/],
    [{ pages, worker: 'x' }, /either pages or worker/],
    [{ pages, domain: 'x' }, /unknown name domain/],
    [{ pages: { ...pages, secret: {} } }, /unknown name pages\.secret/],
    [{ pages: { ...pages, compatibilityDate: undefined } }, /has to be a day/],
    [{ pages: { ...pages, secrets: { KEY: 'abc' } } }, /KEY is written into the file/],
    [{ pages: { ...pages, vars: { KEY: { random: 32 } } } }, /pages\.vars\.KEY/],
    [{ pages: { ...pages, vars: { A: 'x' }, secrets: { A: null } } }, /A is in/],
    [{ pages: { ...pages, bindings: { r2: {} } } }, /unknown kind of binding/],
    [{ pages: { ...pages, vars: { T: { from: 'team' } } } }, /need access/],
    [{ pages, domains: ['example.com'] }, /zone is missing/],
    [{ pages, zone: 'example.com', domains: ['badexample.com'] }, /does not belong/],
    [{ pages, zone: 'example.com', domains: ['example.com', 'example.com'] }, /named twice/],
    [{ pages, access: { app: 'x' } }, /nobody gets in/],
    [{ pages, access: { ...PORTAL.access, open: ['/*'] } }, /would open everything/],
    [{ pages, access: { ...PORTAL.access, tokens: { rule: 'people', clientIds: { env: 'X' } } } }, /name of its own/],
    [{ worker: 'x' }, /wrangler does the rest/],
    [{ ...WORKER, zone: 'example.com', domains: ['example.com'] }, /wrangler file/],
  ]) assert.throws(() => validate(settings), why);
});

test('the command: says what is missing and ends with 1; reads settings written in TypeScript', () => {
  const at = (path) => fileURLToPath(new URL(path, import.meta.url));
  const start = (...args) => spawnSync(process.execPath, [at('../run.mjs'), ...args], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  const link = join(mkdtempSync(join(tmpdir(), 'link-')), 'cloudflare');
  symlinkSync(at('..'), link);
  const linked = spawnSync(process.execPath, [join(link, 'run.mjs')], { encoding: 'utf8' });
  assert.equal(linked.status, 1, 'started through a link it must not pass in silence');
  const none = start();
  assert.equal(none.status, 1);
  assert.match(none.stdout, /--config names the settings/);
  const typed = start('--config', at('site.ts'));
  assert.equal(typed.status, 1);
  assert.match(typed.stdout, /missing environment variable CLOUDFLARE_ACCOUNT_ID/);
});
