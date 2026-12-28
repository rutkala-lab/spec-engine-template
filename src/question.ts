/**
 * What the coder will read, for the one who prepares an issue: `node dist/src/question.js <product> <ISSUE-ID>` prints the
 * question from the product's backlog, `node dist/src/question.js <product> --sizes [<ISSUE-ID> …]` lists how large the
 * questions are. No model is asked and nothing is written.
 *
 * The check is what counts: in the first two runs with a paid coder (28 Dec 2026, 65 issues) 27 of 31 issues with a check
 * under 7,000 characters passed within three answers, 9 of 20 below 10,000, and 2 of 14 from there on.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { coderFiles } from './coder.js';
import { toBody, type BacklogTicket } from './import.js';
import { openProduct } from './product.js';
import { sizeOf, type Size } from './round/score.js';
import { checkLength, firstQuestion } from './stations.js';

export interface Row { id: string; all: number; check: number; size: Size; largest: string[] }

export function rowOf(folder: string, t: BacklogTicket): Row & { text: string } {
  const { text, work } = firstQuestion(folder, toBody(t, []));
  const mine = coderFiles(work.ticket, work.given);
  const parts: [string, number][] = [
    ...[...work.files].map(([f, all]): [string, number] => [`${f}${mine.includes(f) ? ' (to write)' : ''}`, all.length]),
    ['around', (work.around ?? []).join('\n').length], ['helpers of the check', (work.helpers ?? []).join('\n').length], ['lists', (work.lists ?? []).join('\n').length],
  ];
  const check = checkLength(work);
  return { id: t.ticket_id, all: text.length, check, size: sizeOf(check), largest: parts.sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name, n]) => `${name} ${n}`), text };
}

function main(folder: string, args: string[]): void {
  const { tickets } = JSON.parse(readFileSync(join(folder, openProduct(folder).config.spec ?? '.spec-engine', '03_BACKLOG.json'), 'utf8')) as { tickets: BacklogTicket[] };
  const ids = args.filter((a) => a !== '--sizes');
  const missing = ids.filter((id) => !tickets.some((t) => t.ticket_id === id));
  if (missing.length || !args.length) throw new Error(missing.length ? `not in the backlog: ${missing.join(', ')}` : 'name an issue, or --sizes');
  for (const t of tickets.filter((x) => !ids.length || ids.includes(x.ticket_id))) {
    const row = rowOf(folder, t);
    if (args.includes('--sizes')) console.log(`${row.id}\t${row.size}\tcheck ${row.check}\tquestion ${row.all}\t${row.largest.join(', ')}`);
    else console.log(row.text);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(resolve(process.argv[2] ?? '.'), process.argv.slice(3));
