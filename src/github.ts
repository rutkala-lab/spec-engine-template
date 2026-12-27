import { HALT, stateLabel, STATES } from './state.js';

export interface Issue {
  number: number;
  title: string;
  body: string;
  author: string;
  labels: string[];
  createdAt: string;
  updatedAt?: string;
  closed?: boolean;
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
  setBody(number: number, body: string): Promise<void>;
  listComments(number: number): Promise<{ id: number; author: string; body: string }[]>;
  addComment(number: number, body: string): Promise<void>;
  updateComment(id: number, body: string): Promise<void>;
}

export class RateLimited extends Error {
  constructor(public retryAfterSeconds: number) {
    super(`rate limited, retry after ${retryAfterSeconds}s`);
  }
}

interface RawIssue { number: number; title: string; body: string | null; user: { login: string }; labels: { name: string }[]; created_at: string; updated_at: string; state?: string; pull_request?: unknown }

const toIssue = (r: RawIssue): Issue => ({ number: r.number, title: r.title, body: r.body ?? '', author: r.user.login, labels: r.labels.map((l) => l.name), createdAt: r.created_at, updatedAt: r.updated_at, closed: r.state === 'closed' });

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

export function restCall(repo: string, token: string, fetchFn: typeof fetch = fetch): Call {
  return async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const res = await fetchFn(`https://api.github.com/repos/${repo}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'assembly-line' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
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
    setBody: async (n, body) => void (await call('PATCH', `/issues/${n}`, { body })),
    listComments: async (n) => (await pages<{ id: number; body: string; user: { login: string } }>(`/issues/${n}/comments`)).map((c) => ({ id: c.id, author: c.user.login, body: c.body })),
    addComment: async (n, body) => void (await call('POST', `/issues/${n}/comments`, { body })),
    updateComment: async (id, body) => void (await call('PATCH', `/issues/comments/${id}`, { body })),
  };
}
