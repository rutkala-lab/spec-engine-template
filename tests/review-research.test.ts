import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readResearch, reviewSources } from '../src/review/research.js';

const line = (id: string, topic: string) => `- ${id} | home | ${topic} | "words" | https://example.com/a | 2026-12-26`;
const full = [line('R-1', 'product'), line('R-2', 'practice'), line('R-3', 'standard'), '- none | home | layout | it has no screen'].join('\n');
const said = (list: { fault: string }[]) => list.map((f) => f.fault).join('\n');

test('research with every topic, or a reason, passes', () => {
  const r = readResearch(full, ['home']);
  assert.deepEqual(r.faults, []);
  assert.deepEqual(r.findings.map((f) => f.id), ['R-1', 'R-2', 'R-3']);
});

test('a missing topic, a finding without a link or a quote, an unknown module and a double id are named', () => {
  assert.match(said(readResearch(line('R-1', 'product'), ['home']).faults), /home has no layout research/);
  assert.match(said(readResearch('- R-1 | home | layout | "words" | no link | 2026-12-26', ['home']).faults), /bad finding/);
  assert.match(said(readResearch('- R-1 | home | layout | words | https://example.com | 2026-12-26', ['home']).faults), /bad finding/);
  assert.match(said(readResearch(line('R-1', 'product'), ['shop']).faults), /module is not in the design/);
  assert.match(said(readResearch(`${full}\n${line('R-1', 'layout')}`, ['home']).faults), /used twice: R-1/);
});

test('the empty template is refused for every module', () => {
  assert.equal(readResearch(readFileSync('templates/research.md', 'utf8'), ['home']).faults.length, 4);
});

test('a requirement without a source, or with one nobody can follow, is refused', () => {
  const { findings } = readResearch(full, ['home']);
  const spec = '## WS-1 A\ntext\nSource: R-1, issue #12\n## WS-2 B\ntext\n## WS-3 C\n- **Source:** R-9\n## WS-4 D\nSource: common sense\n## WS-5 E\nSource: proposal\n';
  const r = reviewSources(spec, findings);
  assert.deepEqual(r.faults, [
    { ticket: 'WS-2', fault: 'names no source' },
    { ticket: 'WS-3', fault: 'source is not in the research: R-9' },
    { ticket: 'WS-4', fault: 'unknown source: common sense' },
  ]);
  assert.deepEqual(r.proposals, ['WS-5']);
});
