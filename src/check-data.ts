import { spawnSync } from 'node:child_process';
import type { Config } from './config.js';
import { proofEnv } from './review/proof.js';
import { matches, type FileChange } from './merge/classify.js';

/** Does the change touch stored data or what makes it? */
export const touchesData = (changes: (Partial<FileChange> & { path: string })[], config: Config): boolean =>
  config.kind === 'data' && changes.some((c) => [c.path, c.oldPath ?? c.path].some((p) => [...config.dataPaths, ...(config.data?.sourcePaths.map((s) => s.replaceAll('<source>', '*')) ?? [])].some((x) => matches(p, x))));

/** Names of the tests that failed, as dbt prints them; the last lines when it stopped for another reason. */
export function failedDataTests(log: string): string[] {
  const plain = log.replace(/\u001b\[[\d;]*m/g, '');
  const names = [...plain.matchAll(/(?:Failure|Error) in (?:test|unit_test|model|snapshot|seed) (\S+)/g)].map((m) => m[1]!);
  return names.length ? [...new Set(names)] : plain.trim().split('\n').slice(-5);
}

/** The product's data command on its samples, against the throwaway store that `storeEnv` names. No key of the job is passed on. */
export function dataTests(folder: string, config: Config): { ok: boolean; log: string } {
  const done = spawnSync('bash', ['-c', config.commands.data!], { cwd: folder, env: { ...proofEnv(), ...config.data!.storeEnv }, encoding: 'utf8', timeout: 1_500_000, maxBuffer: 1 << 28 });
  const log = `${done.stdout ?? ''}${done.stderr ?? ''}`;
  return done.status === 0 ? { ok: true, log } : { ok: false, log: `data tests that failed:\n${failedDataTests(log).join('\n')}\n\n${log.split('\n').slice(-60).join('\n')}` };
}
