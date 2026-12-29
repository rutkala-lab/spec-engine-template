import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Puts two changes of one text together, as git does. Undefined when both changed the same place in different ways. */
export function merge3(old: string, now: string, wanted: string): string | undefined {
  if (now === old || now === wanted) return wanted;
  if (wanted === old) return now;
  const place = mkdtempSync(join(tmpdir(), 'merge-'));
  try {
    const [a, b, c] = [now, old, wanted].map((text, i) => {
      writeFileSync(join(place, String(i)), text);
      return join(place, String(i));
    }) as [string, string, string];
    const done = spawnSync('git', ['merge-file', '-p', a, b, c], { encoding: 'utf8', maxBuffer: 1 << 26 });
    if (done.error || done.status === null || done.status > 127) throw new Error(`git merge-file failed: ${done.stderr || String(done.error ?? '')}`);
    return done.status ? undefined : done.stdout;
  } finally {
    rmSync(place, { recursive: true, force: true });
  }
}
