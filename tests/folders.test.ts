import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { emptyCounters } from '../src/state.js';
import { renderTicket, type Ticket } from '../src/ticket/format.js';
import { config } from './helpers.js';

test('the stations work from the folder GitHub gives them, with the product beside the line', () => {
  const work = mkdtempSync(join(tmpdir(), 'folders-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', join(work, 'product'), '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim();
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(join(work, path), text);
  };
  const design = { modules: [{ name: 'docs', paths: ['docs'], mayImport: [] }], uses: { table: [], tool: [], package: [], key: [], format: [] }, storedData: [], generated: [] };
  put('product/docs/a.md', 'old\n');
  put('product/.assembly/config.json', JSON.stringify(config));
  put('product/.assembly/design.json', JSON.stringify(design));
  put('product/.assembly/proof/docs/a.md.patch', '--- a/docs/a.md\n+++ b/docs/a.md\n@@ -1 +1 @@\n-old\n+new\n');
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'start');
  const ticket: Ticket = {
    goal: 'The page says new.', module: 'docs', feature: 'Page', requirements: ['FR-001'], change: ['docs/a.md'], create: [], startedBy: [], remove: [], divide: [], read: [], uses: [],
    scenarios: [{ id: 'S-1', given: 'the page', when: 'read', then: 'it is new', examples: [{ input: 'page', result: 'new' }] }], severity: 'none', blockedBy: [],
  };
  put('work/start.json', JSON.stringify({ issue: 1, title: 't', body: renderTicket(ticket), base: git('rev-parse', 'HEAD'), counters: emptyCounters(), failures: [], result: 'reviewed', why: [], answer: [] }));
  const { PRODUCT: _, START: __, ...env } = process.env;
  const said = execFileSync('node', [resolve('dist/src/index.js'), 'apply'], { cwd: work, env, encoding: 'utf8' });
  assert.match(said, /ready=true/);
  assert.equal(readFileSync(join(work, 'product/docs/a.md'), 'utf8'), 'new\n');
});
