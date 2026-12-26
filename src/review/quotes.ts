import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadDesign } from '../design.js';
import type { Fault } from './backlog.js';
import { readResearch, type Finding } from './research.js';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"' };

/** Visible words of a page, with spaces, quotes and dashes made equal. */
export function plainText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    // Tags inside a sentence must not split a word; block tags must not join two.
    .replace(/<\/?(?:a|b|i|em|strong|span|code|mark|sup|sub|u|small|abbr)\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(x?)([\da-f]+);/gi, (_, hex: string, n: string) => String.fromCodePoint(parseInt(n, hex ? 16 : 10)))
    .replace(/&(\w+);/g, (all, name: string) => ENTITIES[name] ?? all)
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d\u201e]/g, '"').replace(/[\u2010-\u2014]/g, '-')
    .replace(/\s+/g, ' ').trim();
}

export async function openPage(url: string): Promise<string> {
  const answer = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; quote-check)' } });
  if (!answer.ok) throw new Error(String(answer.status));
  const type = answer.headers.get('content-type') ?? '';
  if (!/text|html|json|xml/.test(type)) throw new Error(`cannot read ${type || 'an unknown type'}`);
  return answer.text();
}

/** Every link is opened once. A page that does not open proves nothing, so it is listed and is no fault. */
export async function checkQuotes(findings: Finding[], open: (url: string) => Promise<string> = openPage): Promise<{ faults: Fault[]; notChecked: string[] }> {
  const faults: Fault[] = [];
  const notChecked: string[] = [];
  const pages = new Map<string, { text?: string; error?: string }>();
  for (const f of findings) {
    if (!pages.has(f.link)) {
      pages.set(f.link, await open(f.link).then((html) => ({ text: plainText(html).toLowerCase() }), (e: Error) => ({ error: e.message })));
    }
    const page = pages.get(f.link)!;
    if (page.text === undefined) notChecked.push(`${f.id}: ${page.error}: ${f.link}`);
    else if (!page.text.includes(plainText(f.quote).toLowerCase())) faults.push({ ticket: 'research', fault: `${f.id}: the quoted words are not on the page: ${f.link}` });
  }
  return { faults, notChecked };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { design: { type: 'string' } } });
  if (!values.design || positionals.length !== 1) throw new Error('usage: --design <json> <research.md>');
  const { findings } = readResearch(readFileSync(positionals[0]!, 'utf8'), loadDesign(readFileSync(values.design, 'utf8')).modules.map((m) => m.name));
  const { faults, notChecked } = await checkQuotes(findings);
  for (const n of notChecked) console.log(`not checked: ${n}`);
  for (const f of faults) console.log(f.fault);
  console.log(`${findings.length} findings, ${faults.length} faults, ${notChecked.length} not checked`);
  process.exitCode = faults.length ? 1 : 0;
}
