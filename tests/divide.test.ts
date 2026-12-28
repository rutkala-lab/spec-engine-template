import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { divideByScript } from '../src/stations.js';
import type { Ticket } from '../src/ticket/format.js';

const old = `"""Reads and counts."""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LIMIT = 3

# The kinds we know.
KINDS = {"a": 1}
KINDS["b"] = 2


def kind(name: str) -> int:
    return KINDS[name]


def read(text: str) -> list[int]:
    import re

    return [kind(n) for n in json.loads(text)][:LIMIT] + re.findall("x", text)


def main() -> int:
    print(read("[]"), ROOT)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
`;

function product(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), 'divide-'));
  for (const [path, text] of Object.entries({ 'app/old.py': old, ...files })) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}
const plan = (names: string, own = '') => `"""Reading.\n\nHolds, unchanged: ${names}.\n"""\n${own}`;
const ticket = { change: ['app/old.py'], create: ['app/reading.py', 'ops/proof/app/divided.py'], divide: ['app/old.py'] } as unknown as Ticket;
const said = (folder: string) => {
  const lines: string[] = [];
  const log = console.log;
  console.log = (line: string) => void lines.push(line);
  try {
    return { parts: divideByScript(folder, ticket), log: lines.join('\n') };
  } finally {
    console.log = log;
  }
};

test('a Python file is divided as agreed, and other programs find the names at the same place', () => {
  const folder = product({
    '.assembly/agreed/app/reading.py': plan('LIMIT, KINDS, kind, read'),
    'app/other.py': 'from app import old as o\n\nprint(o.kind("a"))\n', 'app/found.py': 'import sys\n\nold = sys.modules.get("app.old")\nprint(old.LIMIT)\n',
    // A check that still waits for its issue asks for ROOT, which stays, and for KINDS, which moves.
    '.assembly/proof/ops/proof/app/later.py.N-007': 'from app.old import KINDS, ROOT\n',
  });
  const { parts } = said(folder);
  assert.deepEqual([...parts!.keys()].sort(), ['app/old.py', 'app/reading.py']);
  const reading = parts!.get('app/reading.py')!;
  assert.match(reading, /# The kinds we know\.\nKINDS = \{"a": 1\}\n\nKINDS\["b"\] = 2/); // a line that fills a variable goes with it
  assert.match(reading, /^import json$/m);
  assert.doesNotMatch(reading, /pathlib/);
  const rest = parts!.get('app/old.py')!;
  assert.match(rest, /^from app\.reading import read$/m);
  assert.match(rest, /^from app\.reading import KINDS as KINDS, LIMIT as LIMIT, kind as kind$/m);
  for (const [path, text] of parts!) writeFileSync(join(folder, path), text);
  const run = spawnSync('python3', ['-c', 'import app.old, app.other, app.found; app.old.main()'], { cwd: folder, encoding: 'utf8' });
  assert.equal(run.stderr, '');
  assert.match(run.stdout, /^1\n3\n\[\]/);
});

test('a division that would change what the program does is refused with the reason', () => {
  const refused = (files: Record<string, string>) => {
    const { parts, log } = said(product(files));
    assert.equal(parts, undefined);
    return log;
  };
  assert.match(refused({ '.assembly/agreed/app/reading.py': plan('read, KINDS') }), /read needs LIMIT, which stays in app\/old\.py/);
  assert.match(refused({ '.assembly/agreed/app/reading.py': plan('ROOT') }), /ROOT uses __file__, which depends on the place/);
  assert.match(refused({ '.assembly/agreed/app/reading.py': plan('gone') }), /has no gone/);
  assert.match(refused({ '.assembly/agreed/app/reading.py': plan('LIMIT'), 'app/other.py': 'from app import old\n\nold.LIMIT = 5\n' }), /another program gives LIMIT a new value/);
  assert.doesNotMatch(refused({ '.assembly/agreed/app/reading.py': plan('LIMIT, ROOT'), 'ops/proof/app/other.py': 'from app import old\n\nold.LIMIT = 5\n' }), /another program/, 'a check may put a stand-in there');
  const patched = 'from unittest import mock\nfrom app import old\n\nmock.patch.object(old, "LIMIT", 5)\n';
  assert.match(refused({ '.assembly/agreed/app/reading.py': plan('LIMIT, ROOT'), 'app/other.py': patched }), /another program gives LIMIT/);
  assert.doesNotMatch(refused({ '.assembly/agreed/app/reading.py': plan('LIMIT, ROOT'), 'ops/proof/app/other.py': patched }), /another program/, 'written with mock.patch it is the same');
});

test('a path that a new file states for itself is not moved, and without agreed names no script divides', () => {
  const folder = product({ '.assembly/agreed/app/reading.py': plan('main', 'from pathlib import Path\n\nROOT = Path(__file__).resolve().parent\n') });
  assert.match(said(folder).log, /main needs read/);
  const right = product({ '.assembly/agreed/app/reading.py': plan('main, read, kind, KINDS, LIMIT', 'from pathlib import Path\n\nROOT = Path(__file__).resolve().parents[0]\n') });
  const { parts } = said(right);
  assert.match(parts!.get('app/reading.py')!, /parents\[0\]/);
  assert.doesNotMatch(parts!.get('app/old.py')!, /ROOT/);
  assert.deepEqual(said(product({})), { parts: undefined, log: '' });
});
