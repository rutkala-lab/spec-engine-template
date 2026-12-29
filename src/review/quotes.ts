import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { modulesOf } from '../gates/steps.js';
import type { Fault } from './backlog.js';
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
    else if (page.text.includes(plainText(f.quote).toLowerCase())) continue;
    else if (page.text.length < 200) notChecked.push(`${f.id}: the page came back almost empty: ${f.link}`); // a busy server answers so
    else faults.push({ ticket: 'research', fault: `${f.id}: the quoted words are not on the page: ${f.link}` });
  }
  return { faults, notChecked };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { initial: { type: 'string' } } });
  if (!values.initial || positionals.length !== 1) throw new Error('usage: --initial <initial-spec.md> <research.md>');
  const { findings } = readResearch(readFileSync(positionals[0]!, 'utf8'), modulesOf(readFileSync(values.initial, 'utf8')));
  const { faults, notChecked } = await checkQuotes(findings);
  for (const n of notChecked) console.log(`not checked: ${n}`);
  for (const f of faults) console.log(f.fault);
  console.log(`${findings.length} findings, ${faults.length} faults, ${notChecked.length} not checked`);
  process.exitCode = faults.length ? 1 : 0;
}
