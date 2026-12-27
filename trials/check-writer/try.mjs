/** Runs every new test on the product as it was before the coding and judges it by the rules C-01 to C-03. Holds no key. */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { runProof } from '../../dist/src/review/proof.js';
import { checkReview } from '../../dist/src/review/technical.js';
import { cases, load, product, save } from './common.mjs';

const state = load();
const rows = [];
for (const c of cases) {
  const s = state[c.issue];
  if (s?.check && !s.good && !s.error) {
    const folder = product(c);
    mkdirSync(dirname(join(folder, c.path)), { recursive: true });
    writeFileSync(join(folder, c.path), s.check);
    const run = runProof(folder, c.path, { PYTHONPATH: resolve(folder) }, 60);
    s.faults = checkReview({ ...c.ticket, create: [c.path], change: [] }, () => ({ text: s.check, run }));
    s.log = run.log;
    s.good = !s.faults.length;
  }
  if (s) {
    writeFileSync(`result/${c.issue}-${c.path.split('/').at(-1)}`, s.check ?? '');
    rows.push(`| ${s.id ?? c.issue} | ${s.good ? 'good' : s.cannotTest ? `cannot test: ${s.cannotTest}` : s.error ?? `refused: ${s.faults.length} faults`} | ${s.rounds} | ${s.tokens} |`);
  }
}
save(state);
const table = `| Issue | Result | Rounds | Tokens |\n| --- | --- | --- | --- |\n${rows.join('\n')}\n`;
console.log(table);
for (const s of Object.values(state)) if (s.faults?.length) console.log(s.id, s.faults.join('\n  '));
if (process.env['GITHUB_STEP_SUMMARY']) appendFileSync(process.env['GITHUB_STEP_SUMMARY'], table);
