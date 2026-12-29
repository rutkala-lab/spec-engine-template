// After the deploy: does every address ask for the sign-in, or, on a public site, answer? And does nothing else deploy?
import { otherWays } from './ways.mjs';

const TRIES = 24;

async function addresses({ api, a, settings, live, branch }) {
  const { pages, worker, domains = [] } = settings;
  if (pages) {
    const project = await api.get(`${a}/pages/projects/${pages.project}`);
    if (!project) throw new Error(`the project ${pages.project} does not exist`);
    if (!live && !branch) throw new Error('--branch names the branch of the preview');
    if (live) return [...domains, project.subdomain];
    // Cloudflare shortens the name of a branch by rules of its own, so the address comes from the newest deploy of it.
    const deploys = await api.get(`${a}/pages/projects/${pages.project}/deployments?env=preview`);
    const mine = deploys?.find((d) => d.deployment_trigger?.metadata?.branch === branch);
    if (!mine) throw new Error(`no preview of the branch ${branch} is online`);
    return [...new Set([mine.url, ...(mine.aliases ?? [])])].map((url) => new URL(url).hostname);
  }
  const own = (await api.list(`${a}/workers/domains`)).filter((d) => d.service === worker).map((d) => d.hostname);
  const shared = await api.get(`${a}/workers/scripts/${worker}/subdomain`);
  const name = shared?.enabled ? (await api.get(`${a}/workers/subdomain`))?.subdomain : undefined;
  return [...own, ...(name ? [`${worker}.${name}.workers.dev`] : [])];
}

export async function answers({ api, a, settings, live, branch, say, name, ask = globalThis.fetch, wait = 10_000 }) {
  const hosts = await addresses({ api, a, settings, live, branch });
  if (!hosts.length) throw new Error('there is no address to ask');
  const bad = [];
  for (const host of hosts) {
    let got = '';
    let good = false;
    for (let attempt = 1; attempt <= TRIES && !good; attempt++) {
      if (attempt > 1) await new Promise((done) => setTimeout(done, wait));
      try {
        const response = await ask(`https://${host}/`, { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
        await response.body?.cancel();
        const to = response.headers.get('location');
        const towards = response.status >= 300 && response.status < 400 && to ? new URL(to, `https://${host}`).hostname : '';
        const signIn = towards.endsWith('.cloudflareaccess.com');
        // A public site may send www to the address without it; that one is asked too.
        good = settings.access ? signIn : response.status === 200 || (towards !== host && hosts.includes(towards));
        got = `${response.status}${signIn ? ', the sign-in' : ''}`;
      } catch (error) {
        got = `no answer (${error.cause?.code ?? error.name})`;
      }
    }
    if (good) say('address', settings.access ? `${host} asks for the sign-in` : `${host} answers`);
    else bad.push(`${host}: ${got}`);
  }
  const { pages, worker } = settings;
  const ways = await otherWays({
    api, a,
    project: pages && (await api.get(`${a}/pages/projects/${pages.project}`)),
    worker: worker && (await api.list(`${a}/workers/workers`)).find((w) => w.name === worker),
  });
  // The deploy is done, so stopping here leaves the right site online and makes the run red until somebody acts.
  const now = ways.filter((way) => way.kind === (live ? 'production' : 'preview'));
  name(ways.filter((way) => !now.includes(way)));
  const wrong = now.map((way) => way.text);
  if (bad.length) wrong.unshift(`${settings.access ? 'not behind the sign-in' : 'the site does not answer'}: ${bad.join('; ')}`);
  if (wrong.length) throw new Error(wrong.join('. '));
  return hosts;
}
