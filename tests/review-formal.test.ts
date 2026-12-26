import assert from 'node:assert/strict';
import test from 'node:test';
import { formalReview, type RepoFacts } from '../src/review/formal.js';
import { renderTicket, type Ticket } from '../src/ticket/format.js';

const facts: RepoFacts = { fileExists: (p) => p === 'src/a.ts', specIds: new Set(['FR-001']), isMerged: (n) => n !== 9 };
const body = (over: Partial<Ticket>) => renderTicket({
  goal: 'g', module: 'm', feature: 'f', uses: [], read: [], requirements: ['FR-001'], change: ['src/a.ts'], create: [], startedBy: [], remove: [], divide: [], scenarios: [{ id: 'S', given: 'g', when: 'w', then: 't', examples: [{ input: 'i', result: 'r' }] }], severity: 'none', blockedBy: [], ...over,
});

test('S-RDY-001-1 a missing file to change fails and is named', () => {
  assert.deepEqual(formalReview(body({ change: ['src/gone.ts'] }), facts).failures, ['F-05 file to change does not exist: src/gone.ts']);
});

test('S-RDY-001-2 a declared new file passes', () => {
  assert.equal(formalReview(body({ create: ['src/new.ts'], startedBy: ['src/a.ts'] }), facts).ready, true);
});

test('S-RDY-001-3 an open blocker means not ready and nothing to repair', () => {
  const r = formalReview(body({ blockedBy: [9] }), facts);
  assert.equal(r.ready, false);
  assert.deepEqual(r.failures, []);
  assert.deepEqual(r.blockedBy, [9]);
});

test('paths outside the repo are refused', () => {
  assert.equal(formalReview(body({ create: ['../x'] }), facts).ready, false);
});

const sourcePaths = ['src/sources/<source>.yaml', 'src/load/<source>/**'];
const sampled: RepoFacts = { ...facts, fileExists: () => false, hasSample: (s) => s === 'has_one' };
const check = (create: string[]) => formalReview(body({ change: [], create, startedBy: create.some((f) => f.endsWith('.py')) ? ['by hand: x'] : [] }), sampled, sourcePaths);

test('S-DPL-003-1 a ticket for a source with no sample is ready and marked for the owner to merge', () => {
  const r = check(['src/sources/no_sample.yaml', 'src/load/no_sample/load.py']);
  assert.equal(r.ready, true);
  assert.deepEqual(r.noSample, ['no_sample']);
});

test('every touched source needs its own sample', () => {
  assert.deepEqual(check(['src/load/has_one/a.py']).noSample, []);
  assert.deepEqual(check(['src/load/has_one/a.py', 'src/load/b/a.py', 'src/sources/a.yaml']).noSample, ['a', 'b']);
});

test('a file outside every source path names no source', () => {
  assert.deepEqual(check(['src/common/x.py']).noSample, []);
});

test('S-REV-101-1 a complete ticket passes', () => {
  assert.deepEqual(formalReview(body({}), facts).failures, []);
  assert.equal(formalReview(body({}), facts).ready, true);
});

test('S-REV-101-2 every fault is listed, in the text and against the repository', () => {
  const text = body({}).replace(/## Module\n.*\n/, '').replace('## Severity\nnone', '## Severity\nhuge').replace(' | Example i => r', '');
  const faults = formalReview(text, facts).failures.join('\n');
  for (const f of ['missing section: Module', 'unknown severity: huge', 'S has no example']) assert.match(faults, new RegExp(f));
  assert.equal(formalReview(body({ change: ['src/gone.ts'], read: ['src/lost.ts'], requirements: ['FR-9'] }), facts).failures.length, 3);
});

test('S-REV-101-4 a scenario without when is named', () => {
  assert.match(formalReview(body({}).replace(' | When w', ''), facts).failures.join(), /bad scenario: S \|/);
});

test('a file or a scenario id named twice fails', () => {
  assert.match(formalReview(body({ read: ['src/a.ts'] }), facts).failures.join(), /named twice: src\/a.ts/);
  const s = { id: 'S', given: 'g', when: 'w', then: 't', examples: [{ input: 'i', result: 'r' }] };
  assert.match(formalReview(body({ scenarios: [s, s] }), facts).failures.join(), /used twice: S/);
});
