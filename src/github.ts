import { HALT, stateLabel, STATES } from './state.js';

export interface Issue {
  number: number;
  /** GitHub's lasting id; a link to an issue is made with it, not with the number */
  id: number;
  title: string;
  body: string;
  author: string;
  labels: string[];
  createdAt: string;
  updatedAt?: string;
  closed?: boolean;
  /** how many issues GitHub shows as blocking it, finished ones too */
  blockers?: number;
}

/** The only GitHub calls the line needs so far. */
export interface GitHub {
  getIssue(number: number): Promise<Issue>;
  listIssues(): Promise<Issue[]>;
  /** Only the issues of the line: those with the label of a state, or with the one that stops it. */
  listTickets(): Promise<Issue[]>;
  /** `type` is a type of the organisation, for example Task; a repository of a person has none. */
  createIssue(title: string, body: string, labels: string[], type?: string): Promise<number>;
  setLabels(number: number, labels: string[]): Promise<void>;
  close(number: number): Promise<void>;
  reopen(number: number): Promise<void>;
  setBody(number: number, body: string, title?: string): Promise<void>;
  /** GitHub's own link "blocked by", which its pages show and search. */
  listBlockers(number: number): Promise<Issue[]>;
  addBlocker(number: number, blockerId: number): Promise<void>;
  removeBlocker(number: number, blockerId: number): Promise<void>;
  listComments(number: number): Promise<{ id: number; author: string; body: string }[]>;
  addComment(number: number, body: string): Promise<void>;
  updateComment(id: number, body: string): Promise<void>;
}

export class RateLimited extends Error {
  constructor(public retryAfterSeconds: number) {
    super(`rate limited, retry after ${retryAfterSeconds}s`);
  }
}

interface RawIssue { number: number; id: number; title: string; body: string | null; user: { login: string }; labels: { name: string }[]; created_at: string; updated_at: string; state?: string; pull_request?: unknown; issue_dependencies_summary?: { total_blocked_by: number } }

const toIssue = (r: RawIssue): Issue => ({ number: r.number, id: r.id, title: r.title, body: r.body ?? '', author: r.user.login, labels: r.labels.map((l) => l.name), createdAt: r.created_at, updatedAt: r.updated_at, closed: r.state === 'closed', blockers: r.issue_dependencies_summary?.total_blocked_by });

/** Tries again after the time GitHub asks for, at most twice. */
export async function patiently<T>(work: () => Promise<T>, wait: (seconds: number) => Promise<void>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (e) {
      if (!(e instanceof RateLimited) || attempt === 3) throw e;
      await wait(e.retryAfterSeconds);
    }
  }
}

/** Any call to the repository; `path` starts after `/repos/<owner>/<name>`. */
export type Call = <T>(method: string, path: string, body?: unknown) => Promise<T>;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** A round writes many labels and comments, and GitHub allows only so many an hour. This one waits instead of breaking. */
export const patientFetch = (fetchFn: typeof fetch = fetch, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): typeof fetch => async (url, init) => {
  for (let tries = 0; ; tries++) {
    const res = await fetchFn(url, init);
    const after = Number(res.headers.get('retry-after') ?? 0);
    const reset = res.headers.get('x-ratelimit-remaining') === '0' ? Number(res.headers.get('x-ratelimit-reset') ?? 0) - Date.now() / 1000 : 0;
    if (tries === 20 || !(res.status === 429 || (res.status === 403 && (after || reset > 0)))) return res;
    await wait(Math.min(3600, Math.max(after, reset, 30)) * 1000);
  }
};

/** Seconds before each further try after a passing fault of GitHub (issue 233). */
const PASSING = [2, 10, 30, 90];
/** Twice does the same as once. Any other call may have worked although its answer got lost. */
const repeatable = (method: string, path: string) => method === 'GET' || method === 'PATCH' || (/^(PUT|POST)$/.test(method) && /^\/issues\/\d+\/labels$/.test(path));

export function restCall(repo: string, token: string, fetchFn: typeof fetch = fetch, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Call {
  const once = (method: string, path: string, body?: unknown) => fetchFn(`https://api.github.com/repos/${repo}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'assembly-line' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const asked = async (method: string, path: string, body?: unknown): Promise<Response> => {
    for (const seconds of repeatable(method, path) ? PASSING : []) {
      try {
        const res = await once(method, path, body);
        if (![500, 502, 503, 504].includes(res.status)) return res;
        console.log(`GitHub answered ${res.status} to ${method} ${path}, it is asked again`);
      } catch (e) {
        if (!(e instanceof TypeError)) throw e; // this is how fetch says that the line broke
        console.log(`GitHub did not answer ${method} ${path}, it is asked again`);
      }
      await wait(seconds * 1000);
    }
    return once(method, path, body);
  };
  return async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const res = await asked(method, path, body);
    const retry = Number(res.headers.get('retry-after') ?? 0);
    if (res.status === 429 || (res.status === 403 && (retry || res.headers.get('x-ratelimit-remaining') === '0'))) throw new RateLimited(retry || 60);
    if (!res.ok) throw new HttpError(res.status, `GitHub ${method} ${path}: ${res.status} ${await res.text()}`);
    const text = await res.text();
    if (!text) return undefined as T;
    return ((res.headers.get('content-type') ?? '').includes('json') ? JSON.parse(text) : text) as T; // a job's log is text
  };
}

export function restGitHub(repo: string, token: string, fetchFn: typeof fetch = fetch): GitHub {
  const call = restCall(repo, token, fetchFn);
  async function pages<T>(path: string): Promise<T[]> {
    const all: T[] = [];
    for (let page = 1; ; page++) {
      const batch = await call<T[]>('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
      all.push(...batch);
      if (batch.length < 100) return all;
    }
  }
  return {
    getIssue: async (n) => toIssue(await call<RawIssue>('GET', `/issues/${n}`)),
    listIssues: async () => (await pages<RawIssue>('/issues?state=all')).filter((r) => !r.pull_request).map(toIssue),
    listTickets: async () => {
      const labels = [...STATES.map(stateLabel), HALT];
      const found = (await Promise.all(labels.map((l) => pages<RawIssue>(`/issues?state=all&labels=${encodeURIComponent(l)}`)))).flat();
      return [...new Map(found.filter((r) => !r.pull_request).map((r) => [r.number, toIssue(r)])).values()];
    },
    createIssue: async (title, body, labels, type) => (await call<{ number: number }>('POST', '/issues', { title, body, labels, ...(type ? { type } : {}) })).number,
    setLabels: async (n, labels) => void (await call('PUT', `/issues/${n}/labels`, { labels })),
    close: async (n) => void (await call('PATCH', `/issues/${n}`, { state: 'closed', state_reason: 'completed' })),
    reopen: async (n) => void (await call('PATCH', `/issues/${n}`, { state: 'open' })),
    setBody: async (n, body, title) => void (await call('PATCH', `/issues/${n}`, { body, ...(title ? { title } : {}) })),
    listBlockers: async (n) => (await pages<RawIssue>(`/issues/${n}/dependencies/blocked_by`)).map(toIssue),
    addBlocker: async (n, id) => void (await call('POST', `/issues/${n}/dependencies/blocked_by`, { issue_id: id })),
    removeBlocker: async (n, id) => void (await call('DELETE', `/issues/${n}/dependencies/blocked_by/${id}`)),
    listComments: async (n) => (await pages<{ id: number; body: string; user: { login: string } }>(`/issues/${n}/comments`)).map((c) => ({ id: c.id, author: c.user.login, body: c.body })),
    addComment: async (n, body) => void (await call('POST', `/issues/${n}/comments`, { body })),
    updateComment: async (id, body) => void (await call('PATCH', `/issues/comments/${id}`, { body })),
  };
}
