import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const cells = (file: string) => readFileSync(file, 'utf8').split('\n').filter((l) => l.startsWith('| ')).slice(2).map((l) => l.slice(1, l.lastIndexOf('|')).split('|').map((c) => c.trim()));

test('every part of the catalog has a state and a source, and what is in the lab is there', () => {
  const rows = cells('CATALOG.md');
  assert.ok(rows.length > 10);
  assert.equal(new Set(rows.map(([part]) => part)).size, rows.length, 'a part stands there once');
  for (const [part, state, source = '', , note, ...more] of rows) {
    assert.ok(['in the lab', 'moving', 'waits', 'stays'].includes(state!), `${part}: ${state}`);
    assert.equal(more.length, 0, part);
    if (state === 'in the lab') assert.ok(existsSync(source.replaceAll('`', '')), `${part}: ${source}`);
    else assert.match(source, /^\[[^\]]+\]\(https:\/\/github\.com\/[^)]+\)$/, part);
    if (state === 'waits' || state === 'stays') assert.ok(note, `${part} says why`);
  }
});

test('one version is recommended, and it is a full commit of the table', () => {
  const recommended = [...readFileSync('VERSIONS.md', 'utf8').matchAll(/^\*\*Recommended for the assembly line: `([0-9a-f]{40})`\*\*/gm)].map((m) => m[1]);
  assert.equal(recommended.length, 1);
  const marked = cells('VERSIONS.md').filter(([, state]) => state?.startsWith('**Recommended.**')).map(([commit]) => commit);
  assert.deepEqual(marked, [`\`${recommended[0]}\``]);
});
