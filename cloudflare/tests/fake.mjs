// Stands in for Cloudflare: holds an account, answers `fetch`, and notes what was written.
export const TOKEN = 'token-of-the-test';
export const ACCOUNT = 'account-of-the-test';

export class Cloudflare {
  constructor(held = {}) {
    Object.assign(this, { projects: {}, attached: {}, policies: [], apps: [], identity_providers: [], service_tokens: [], records: [], workers: [], builds: {}, deployments: [], writes: [], refuse: null, pageSize: 100, number: 0 }, structuredClone(held));
    this.fetch = this.fetch.bind(this);
  }
  async fetch(url, { method, headers, body }) {
    const answer = (status, result, info) => new Response(JSON.stringify(status < 400 ? { success: true, errors: [], result, result_info: info } : { success: false, errors: [{ code: 1000 + status, message: result }] }), { status });
    if (headers.Authorization !== `Bearer ${TOKEN}`) return answer(403, 'Authentication error');
    const at = new URL(url);
    if (at.pathname.includes('/accounts/') && !at.pathname.includes(`/accounts/${ACCOUNT}/`)) {
      return new Response(JSON.stringify({ success: false, errors: [{ code: 7003, message: 'Could not route to the address, perhaps your object identifier is invalid?' }] }), { status: 404 });
    }
    const path = at.pathname.replace('/client/v4', '').replace(`/accounts/${ACCOUNT}`, '');
    const data = body && JSON.parse(body);
    const refused = this.refuse?.(method, path, data);
    if (refused) return answer(...refused);
    if (method !== 'GET') this.writes.push({ method, path, body: data });
    const page = (all) => {
      const n = Number(at.searchParams.get('page') ?? 1);
      return answer(200, all.slice((n - 1) * this.pageSize, n * this.pageSize), { page: n, total_pages: Math.ceil(all.length / this.pageSize) || 1 });
    };
    const part = path.split('/').slice(1);
    const id = () => `id-${++this.number}`;
    if (part[0] === 'pages') return this.pages(method, part.slice(2), data, answer, page);
    if (part[0] === 'access' && part[1] === 'organizations') return answer(200, { auth_domain: 'team.cloudflareaccess.com' });
    if (part[0] === 'access') {
      const all = this[part[1]];
      if (method === 'GET') return page(all);
      if (method === 'POST' && part.length === 2) return answer(200, all[all.push({ id: id(), ...(part[1] === 'apps' ? { aud: 'number-of-the-app' } : {}), ...data }) - 1]);
      const one = all.find((x) => x.id === part[2]);
      if (!one) return answer(404, 'not found');
      if (part[3] !== 'revoke_tokens') Object.assign(one, data);
      return answer(200, one);
    }
    if (path === '/zones') return page(at.searchParams.get('name') === 'example.com' || at.searchParams.get('name') === 'zohelo.com' ? [{ id: 'zone-1' }] : []);
    if (part[0] === 'zones') {
      if (method === 'GET') return page(this.records.filter((r) => r.name === at.searchParams.get('name')));
      if (method === 'POST') return answer(200, this.records[this.records.push({ id: id(), ...data }) - 1]);
      const one = this.records.find((r) => r.id === part[3]);
      if (method === 'DELETE') this.records.splice(this.records.indexOf(one), 1);
      else Object.assign(one, data);
      return answer(200, one);
    }
    if (path === '/workers/workers') return method === 'GET' ? page(this.workers) : answer(200, this.workers[this.workers.push({ id: id(), deployed_on: null, ...data }) - 1]);
    if (part[0] === 'builds') return this.builds[part[2]] ? answer(200, this.builds[part[2]]) : answer(404, 'Resource not found');
    if (path === '/workers/domains') return page([{ service: 'my-worker', hostname: 'app.example.com' }, { service: 'other', hostname: 'other.example.com' }]);
    if (path === '/workers/subdomain') return answer(200, { subdomain: 'someone' });
    if (part[3] === 'subdomain') return answer(200, { enabled: true });
    return answer(404, `the test knows no ${method} ${path}`);
  }
  pages(method, [name, what], data, answer, page) {
    if (!name) {
      const made = { name: data.name, subdomain: this.projects.taken ? `${data.name}-x7k.pages.dev` : `${data.name}.pages.dev`, deployment_configs: { production: {}, preview: {} } };
      this.projects[data.name] = made;
      return answer(200, made);
    }
    const project = this.projects[name];
    if (!project) return answer(404, 'Project not found');
    const attached = (this.attached[name] ??= []);
    if (what === 'domains') return method === 'GET' ? page(attached) : answer(200, attached[attached.push({ status: 'active', ...data }) - 1]);
    if (what === 'deployments') return page(this.deployments);
    if (method === 'PATCH') {
      for (const [kind, change] of Object.entries(data.deployment_configs)) {
        const config = (project.deployment_configs[kind] ??= {});
        for (const [key, value] of Object.entries(change)) {
          if (value === null || typeof value !== 'object' || Array.isArray(value)) config[key] = value;
          else {
            config[key] ??= {};
            for (const [n, v] of Object.entries(value)) v === null ? delete config[key][n] : (config[key][n] = v.type === 'secret_text' ? { type: v.type, value: '' } : v);
          }
        }
      }
    }
    return answer(200, structuredClone(project));
  }
}
