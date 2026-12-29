import type { GitHub, Issue } from '../src/github.js';
import type { Config } from '../src/config.js';
import { HALT, STATES, stateLabel } from '../src/state.js';

export const config: Config = {
  commands: { test: 'npm test', preview: 'npm run preview', e2e: 'npm run e2e' },
  dataPaths: ['src/schema/**'],
  releaseFiles: ['deploy/**'],
  testPaths: ['checks/**'],
  lineEnabledAt: '2027-01-01T00:00:00Z',
  auditedAreas: ['Building'],
};

export const issue = (over: Partial<Issue> = {}): Issue => ({ number: 1, id: 1000 + (over.number ?? 1), title: 't', body: '', author: 'rutkala', labels: [], createdAt: '2027-02-01T00:00:00Z', ...over });

export function fakeGitHub(start: Issue[] = []) {
  const issues = [...start];
  const comments: { id: number; issue: number; author: string; body: string }[] = [];
  const closed: number[] = [];
  /** issue number to the numbers of what blocks it */
  const links = new Map<number, number[]>();
  const gh: GitHub = {
    getIssue: async (n) => issues.find((i) => i.number === n)!,
    listIssues: async () => issues,
    listTickets: async () => issues.filter((i) => i.labels.some((l) => l === HALT || STATES.some((s) => stateLabel(s) === l))), // like GitHub
    createIssue: async (title, body, labels) => {
      const number = issues.length + 1;
      issues.push(issue({ number, title, body, labels, author: 'line[bot]' }));
      return number;
    },
    setLabels: async (n, labels) => void (issues.find((i) => i.number === n)!.labels = labels),
    close: async (n) => { if (!closed.includes(n)) closed.push(n); issues.find((i) => i.number === n)!.closed = true; },
    reopen: async (n) => { if (closed.includes(n)) closed.splice(closed.indexOf(n), 1); issues.find((i) => i.number === n)!.closed = false; },
    setBody: async (n, body, title) => void Object.assign(issues.find((i) => i.number === n)!, { body, ...(title ? { title } : {}) }),
    listComments: async (n) => comments.filter((c) => c.issue === n),
    addComment: async (n, body) => void comments.push({ id: comments.length + 1, issue: n, author: 'line[bot]', body }),
    listBlockers: async (n) => (links.get(n) ?? []).map((b) => issues.find((i) => i.number === b)!),
    addBlocker: async (n, id) => void links.set(n, [...(links.get(n) ?? []), issues.find((i) => i.id === id)!.number]),
    removeBlocker: async (n, id) => void links.set(n, links.get(n)!.filter((b) => issues.find((i) => i.number === b)!.id !== id)),
    updateComment: async (id, body) => void (comments.find((c) => c.id === id)!.body = body),
  };
  return { gh, issues, comments, closed, links };
}
