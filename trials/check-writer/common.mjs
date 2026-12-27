/** Shared by the two halves of the trial: what is tried, and the state that travels between the jobs. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseTicket } from '../../dist/src/ticket/format.js';
import { isProof } from '../../dist/src/review/proof.js';

export const PRODUCT = 'https://github.com/zohelo/zohelo-data';
const here = (p) => new URL(p, import.meta.url);
export const cases = JSON.parse(readFileSync(here('cases.json'), 'utf8')).map((c) => {
  const ticket = parseTicket(readFileSync(here(`issues/${c.issue}.md`), 'utf8'));
  return { ...c, ticket, path: [...ticket.create, ...ticket.change].find(isProof) };
});
const STATE = 'result/state.json';
export const load = () => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {});
export const save = (state) => { mkdirSync('result', { recursive: true }); writeFileSync(STATE, JSON.stringify(state, null, 1)); };

/** A copy of the product at the commit of the case. */
export function product(c) {
  if (!existsSync('product.git')) execFileSync('git', ['clone', '-q', '--bare', PRODUCT, 'product.git']);
  const folder = `products/${c.issue}`;
  if (!existsSync(folder)) execFileSync('git', ['-C', 'product.git', 'worktree', 'add', '-q', '--detach', `../${folder}`, c.base]);
  return folder;
}
