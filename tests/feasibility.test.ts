import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewFeasibility } from '../src/review/feasibility.js';
import { readTree } from '../src/review/tree.js';

const TREE = readTree('## Functions\n### Core: access\n#### Feature: sign in\n- AC-1 Asks\n- AC-2 Leaves\n### Module: charts\n#### Feature: pivot\n- CH-1 Turns\n## Others\n- SEC-1 Encrypted\n');
const ALL = ['- access: sign in | take Cloudflare Access | fits | terms of service | free to 50 people | https://example.com', '- charts: pivot | build | no part fits', '- SEC-1 | reuse shop | same host'];
const faults = (...lines: string[]) => reviewFeasibility(lines.join('\n'), TREE).faults;

test('every feature and every requirement on the whole product has a way', () => {
  const s = reviewFeasibility(ALL.join('\n'), TREE);
  assert.deepEqual(s.faults, []);
  assert.deepEqual([s.build.length, s.reuse.length, s.take.length], [1, 1, 1]);
});

test('what lost its line, or has no reason, licence or known way, is refused by name', () => {
  assert.match(faults(ALL[0]!, ALL[1]!).join('\n'), /^B-15 SEC-1 has no way/);
  assert.match(faults(ALL[1]!, ALL[2]!).join('\n'), /AC-1 has no way[\s\S]*AC-2 has no way/);
  assert.match(faults(...ALL, '- charts: map | build | x')[0]!, /neither a feature/);
  assert.match(faults(ALL[0]!, ALL[2]!, '- charts: pivot | leave out | too dear')[0]!, /the way is build, reuse/);
  assert.match(faults(ALL[0]!, ALL[2]!, '- charts: pivot | take Grid | fits')[0]!, /needs the licence/);
  assert.match(faults(ALL[0]!, ALL[2]!, '- charts: pivot | build |')[0]!, /without a reason/);
  assert.match(faults(...ALL, ALL[1]!)[0]!, /two lines/);
});

test('one requirement may go its own way inside a feature', () => {
  assert.deepEqual(faults(...ALL, '- AC-2 | build | our own page'), []);
});
