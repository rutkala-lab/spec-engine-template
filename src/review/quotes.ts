import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { modulesOf } from '../gates/steps.js';
import type { Fault } from './backlog.js';
import type { ElementSet } from './elements.js';
import { readResearch, type Finding } from './research.js';

const LATIN = 'iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml';
const SIGNS = 'OElig:Œ oelig:œ Scaron:Š scaron:š Yuml:Ÿ fnof:ƒ circ:ˆ tilde:˜ Alpha:Α Beta:Β Gamma:Γ Delta:Δ Epsilon:Ε Zeta:Ζ Eta:Η Theta:Θ Iota:Ι Kappa:Κ Lambda:Λ Mu:Μ Nu:Ν Xi:Ξ Omicron:Ο Pi:Π Rho:Ρ Sigma:Σ Tau:Τ Upsilon:Υ Phi:Φ Chi:Χ Psi:Ψ Omega:Ω alpha:α beta:β gamma:γ delta:δ epsilon:ε zeta:ζ eta:η theta:θ iota:ι kappa:κ lambda:λ mu:μ nu:ν xi:ξ omicron:ο pi:π rho:ρ sigmaf:ς sigma:σ tau:τ upsilon:υ phi:φ chi:χ psi:ψ omega:ω thetasym:ϑ upsih:ϒ piv:ϖ sbquo:‚ bdquo:„ dagger:† Dagger:‡ bull:• hellip:… permil:‰ prime:′ Prime:″ lsaquo:‹ rsaquo:› oline:‾ frasl:⁄ euro:€ image:ℑ weierp:℘ real:ℜ trade:™ alefsym:ℵ larr:← uarr:↑ rarr:→ darr:↓ harr:↔ crarr:↵ lArr:⇐ uArr:⇑ rArr:⇒ dArr:⇓ hArr:⇔ forall:∀ part:∂ exist:∃ empty:∅ nabla:∇ isin:∈ notin:∉ ni:∋ prod:∏ sum:∑ minus:− lowast:∗ radic:√ prop:∝ infin:∞ ang:∠ and:∧ or:∨ cap:∩ cup:∪ int:∫ there4:∴ sim:∼ cong:≅ asymp:≈ ne:≠ equiv:≡ le:≤ ge:≥ sub:⊂ sup:⊃ nsub:⊄ sube:⊆ supe:⊇ oplus:⊕ otimes:⊗ perp:⊥ sdot:⋅ lceil:⌈ rceil:⌉ lfloor:⌊ rfloor:⌋ lang:〈 rang:〉 loz:◊ spades:♠ clubs:♣ hearts:♥ diams:♦';
/** The named signs of HTML 4. The names in LATIN stand for the characters from 161 on, without a gap. */
const ENTITIES: Record<string, string> = {
  ...Object.fromEntries(LATIN.split(' ').map((name, i) => [name, String.fromCharCode(161 + i)])),
  ...Object.fromEntries(SIGNS.split(' ').map((x) => x.split(':') as [string, string])),
  ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: '', lrm: '', rlm: '', shy: '',
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"',
};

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

/** The text of a page in the encoding it has: its first bytes tell, then the server, then the page itself. */
export function decode(bytes: Uint8Array, type = ''): string {
  const start = Buffer.from(bytes.subarray(0, 2048)).toString('latin1');
  const zeros = (from: number) => [...bytes.subarray(0, 200)].filter((b, i) => i % 2 === from && b === 0).length;
  const name = start.startsWith('\xff\xfe') ? 'utf-16le'
    : start.startsWith('\xfe\xff') ? 'utf-16be'
      // Two bytes for a letter, and nothing that says so: every second byte of plain letters is zero.
      : zeros(1) > 40 ? 'utf-16le' : zeros(0) > 40 ? 'utf-16be'
        : /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(start)?.[1] ?? 'utf-8';
  // A page whose letters can be read one by one is not in two bytes, whatever it says.
  const real = /^utf-?16/i.test(name) && !zeros(0) && !zeros(1) && !/^(\xff\xfe|\xfe\xff)/.test(start) ? 'utf-8' : name;
  try {
    return new TextDecoder(real).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes); // a name nobody knows
  }
}

/** A page that asks whether a person is reading. Only a short page or its title counts, because an article may say the same words. */
export function isBrowserCheck(html: string): boolean {
  const asks = /checking your browser|client challenge|just a moment|verify(ing)? (that )?you are (a )?human|are you a robot|not a robot|enable javascript and cookies/i;
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '';
  const text = plainText(html);
  return /^\s*(checking your browser|client challenge|just a moment)/i.test(title) || (text.length < 1500 && asks.test(text));
}

export async function openPage(url: string): Promise<string> {
  const answer = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; quote-check)', 'accept-language': 'en, *;q=0.5' } });
  if (!answer.ok) throw new Error(String(answer.status));
  const type = answer.headers.get('content-type') ?? '';
  if (!/text|html|json|xml/.test(type)) throw new Error(`cannot read ${type || 'an unknown type'}`);
  return decode(new Uint8Array(await answer.arrayBuffer()), type);
}

/** The visible words, and then what the page keeps in its scripts: many pages show their text from there. */
function wordsOf(html: string): string {
  const scripts = html.replace(/<\/?script\b[^>]*>/gi, ' ')
    .replace(/\\u([\da-f]{4})/gi, (_, n: string) => String.fromCharCode(parseInt(n, 16))).replace(/\\n/g, ' ').replace(/\\(["'/])/g, '$1');
  return `${plainText(html)}\n${plainText(scripts)}`.toLowerCase();
}

/** What the page says from the point where it says something else than the quote: at least three words are the same before it. */
function nearest(quote: string, page: string): string {
  const words = plainText(quote).toLowerCase().split(' ');
  for (let n = words.length - 1; n >= 3; n--) {
    for (let from = 0; from + n <= words.length; from++) {
      const same = words.slice(from, from + n).join(' ');
      const at = page.indexOf(same);
      if (at >= 0) return `\n  the page says: ${page.slice(Math.max(0, at - 60), at + same.length + 60).replaceAll('\n', ' ')}`;
    }
  }
  return `\n  the page begins: ${page.slice(0, 120).replaceAll('\n', ' ')}`;
}

/**
 * Every link is opened once, and once more when it does not open or a quote is missing: servers refuse now and then.
 * A page that does not open proves nothing, so it is listed and is no fault.
 */
export async function checkQuotes(findings: Finding[], open: (url: string) => Promise<string> = openPage, wait = 3000): Promise<{ faults: Fault[]; notChecked: string[] }> {
  const faults: Fault[] = [];
  const notChecked: string[] = [];
  const pages = new Map<string, { visible?: number; text?: string; error?: string }>();
  const load = (url: string) => open(url).then((html) => (isBrowserCheck(html) ? { error: 'the page asks whether a person is reading' } : { visible: plainText(html).length, text: wordsOf(html) }), (e: Error) => ({ error: e.message }));
  const holds = (f: Finding) => pages.get(f.link)!.text?.includes(plainText(f.quote).toLowerCase());
  const links = new Set(findings.map((f) => f.link));
  for (const link of links) pages.set(link, await load(link));
  const again = [...links].filter((link) => findings.some((f) => f.link === link && !holds(f)));
  if (again.length) await new Promise((done) => setTimeout(done, wait));
  for (const link of again) {
    const page = await load(link);
    if ('text' in page) pages.set(link, page);
  }
  for (const f of findings) {
    const page = pages.get(f.link)!;
    if (holds(f)) continue;
    if (page.text === undefined) notChecked.push(`${f.id}: ${page.error}: ${f.link}`);
    else if (page.visible! < 200) notChecked.push(`${f.id}: the page came back almost empty: ${f.link}`); // a busy server answers so
    else faults.push({ ticket: 'research', fault: `${f.id}: the quoted words are not on the page: ${f.link}${nearest(f.quote, page.text)}` });
  }
  return { faults, notChecked };
}

/** The evidence of a set in `elements/` is checked like findings of research. */
export const quotesOfSet = (json: string): Finding[] => (JSON.parse(json) as ElementSet).elements.flatMap((e) => e.evidence.map((x) => ({ id: e.id, module: e.group, topic: 'standard' as const, quote: x.quote, link: x.link })));

/** The findings a report is about. Other words in the file may change without opening every page again. */
const stamp = (findings: Finding[]) => createHash('sha256').update(JSON.stringify(findings.map((f) => [f.id, f.quote, f.link]))).digest('hex');

/** `quotes.md`, kept beside the research: what happened when a script opened every link. */
export function quotesReport(findings: Finding[], r: { faults: Fault[]; notChecked: string[] }, run: string): string {
  const of = (list: string[], id: string) => list.find((x) => x.startsWith(`${id}: `))?.slice(id.length + 2);
  const wrong = r.faults.map((x) => x.fault);
  const rows = findings.map(({ id }) => {
    if (of(wrong, id)) return `- ${id} | not on the page`;
    const why = of(r.notChecked, id);
    return why ? `- ${id} | not checked | ${why.replace(/\s+/g, ' ')}` : `- ${id} | on the page`;
  });
  return `<!-- Written by the workflow "research links", not by hand. A new or changed finding needs a new run. -->\nRun: ${run}\nFindings: ${stamp(findings)}\n\n${rows.join('\n')}\n`;
}

/** Asked when the step `research` is closed: the report is of these findings, came from GitHub, and no quote is missing on its page. */
export function reviewQuotesReport(text: string | undefined, findings: Finding[]): { faults: string[]; notChecked: string[] } {
  if (!findings.length) return { faults: [], notChecked: [] };
  if (!text?.trim()) return { faults: ['quotes.md is missing: the workflow "research links" opens every link of the research on GitHub and writes it (templates/research-links.yml)'], notChecked: [] };
  const faults = /^Run: https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/actions\/runs\/\d+\s*$/m.test(text) ? [] : ['quotes.md names no run on GitHub (Run: <link>)'];
  if (/^Findings: (\w+)\s*$/m.exec(text)?.[1] !== stamp(findings)) return { faults: [...faults, 'quotes.md is about other findings than research.md has now: run the workflow "research links" again'], notChecked: [] };
  const rows = new Map([...text.matchAll(/^- (R-\d+) \| (on the page|not on the page|not checked)\b/gm)].map((m) => [m[1]!, m[2]!]));
  const ids = (what: string | undefined) => findings.map((f) => f.id).filter((id) => rows.get(id) === what);
  if (ids(undefined).length) faults.push(`findings without a line in quotes.md: ${ids(undefined).join(', ')}`);
  if (ids('not on the page').length) faults.push(`the quoted words are not on the page: ${ids('not on the page').join(', ')}. The log of the run shows what the page says; correct the quote or the link`);
  return { faults, notChecked: ids('not checked') };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { initial: { type: 'string' }, elements: { type: 'boolean' }, report: { type: 'string' }, run: { type: 'string', default: 'by hand' } } });
  if (!positionals.length || (!values.elements && (!values.initial || positionals.length !== 1))) throw new Error('usage: --initial <initial-spec.md> <research.md> [--report <quotes.md> --run <link to the run>] | --elements <set.json>...');
  const texts = positionals.map((p) => readFileSync(p, 'utf8'));
  const findings = values.elements ? texts.flatMap(quotesOfSet) : readResearch(texts[0]!, modulesOf(readFileSync(values.initial!, 'utf8'))).findings;
  const { faults, notChecked } = await checkQuotes(findings);
  if (values.report) writeFileSync(values.report, quotesReport(findings, { faults, notChecked }, values.run));
  for (const n of notChecked) console.log(`not checked: ${n}`);
  for (const f of faults) console.log(f.fault);
  console.log(`${findings.length} findings, ${faults.length} faults, ${notChecked.length} not checked`);
  process.exitCode = faults.length ? 1 : 0;
}
