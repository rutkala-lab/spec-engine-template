import type { Picture, Place, Step } from './data.js';

/**
 * The assembly line as one drawing, made for a phone: 720 units wide, and a phone shows it at about half that, so no text
 * is smaller than 24. It brings its own ground, because GitHub shows it on a light or a dark page.
 */
const W = 720;
const COLOUR = { ground: '#10161d', panel: '#1b2530', belt: '#33414f', roller: '#5b6c7d', ink: '#f3f6f9', soft: '#a9b8c6', wait: '#8193a5', work: '#5cb2ff', again: '#ffb347', pass: '#b8e986', live: '#3fd07f', claude: '#ff7d8a' };
const SIZE = 17;
const STEP = 22;
const PER_ROW = 29;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const text = (x: number, y: number, s: string, size: number, fill: string, more = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${more}>${esc(s)}</text>`;

interface Group { place: Place; words: string; colour: string }
interface Station { name: string; groups: Group[]; moving: boolean }

const crates = (n: number, x: number, bottom: number, colour: string) => Array.from({ length: n }, (_, i) => `<rect x="${x + (i % PER_ROW) * STEP}" y="${bottom - SIZE - Math.floor(i / PER_ROW) * STEP}" width="${SIZE}" height="${SIZE}" rx="3" fill="${colour}"/>`).join('');

/** One belt with its crates standing on it. Returns the drawing and its lower edge. */
function belt(n: number, y: number, colour: string, moving: boolean): [string, number] {
  const rows = Math.max(1, Math.ceil(n / PER_ROW));
  const top = y + rows * STEP;
  const rollers = Array.from({ length: 22 }, (_, i) => `<circle cx="${50 + i * 29.5}" cy="${top + 9}" r="4" fill="${COLOUR.roller}"/>`).join('');
  return [`${crates(n, 40, top - 1, colour)}<rect x="34" y="${top}" width="652" height="18" rx="9" fill="${COLOUR.belt}"/>${rollers}${moving ? `<path class="run" d="M43 ${top + 1}H677" stroke="${colour}" stroke-width="3" stroke-dasharray="14 16"/>` : ''}`, top + 18];
}

function steps(list: Step[], y: number): string {
  const gap = (W - 100) / (list.length - 1);
  const fill = { done: COLOUR.live, now: COLOUR.work, open: COLOUR.belt, failed: COLOUR.claude };
  const x = (i: number) => 50 + i * gap;
  return list.map((s, i) => `${i ? `<path d="M${x(i - 1) + 17} ${y}H${x(i) - 17}" stroke="${s.state === 'open' ? COLOUR.belt : fill.done}" stroke-width="5"/>` : ''}<circle ${s.state === 'now' ? 'class="now" ' : ''}cx="${x(i)}" cy="${y}" r="15" fill="${fill[s.state]}"/>`).join('');
}

const doing = (list: Step[]) => {
  const now = list.find((s) => s.state === 'now') ?? list.find((s) => s.state === 'failed') ?? list.find((s) => s.state === 'open');
  const n = now?.name ?? '';
  const words: Record<string, string> = { Choose: 'choosing the issues', Check: 'checking the issues', 'Test together': 'testing everything together', Save: 'saving what passed', 'Go live': 'bringing it live' };
  return !now ? 'finished' : now.state === 'failed' ? `stopped at "${n}"` : n.startsWith('Try') ? `writing and testing, ${n.toLowerCase()} of 6` : words[n]!;
};

export function draw(p: Picture, when: string): string {
  const count = (g: Pick<Group, 'place'>) => p.places[g.place].length;
  const all = Object.values(p.places).reduce((n, l) => n + l.length, 0);
  const live = p.places.live.length;
  const is = (...names: string[]) => p.round?.steps.some((s) => s.state === 'now' && names.some((n) => s.name.startsWith(n))) ?? false;
  const stations: Station[] = [
    { name: 'Waiting', moving: false, groups: [{ place: 'waits', words: 'for another issue to be finished', colour: COLOUR.wait }, { place: 'later', words: 'for a place in a later round', colour: COLOUR.wait }, { place: 'limit', words: 'for the limit of the coder', colour: COLOUR.wait }] },
    { name: 'Write and test', moving: is('Choose', 'Check', 'Try'), groups: [{ place: 'part', words: 'need another issue of this round first', colour: COLOUR.wait }, { place: 'writing', words: 'being written', colour: COLOUR.work }, { place: 'testing', words: 'written, being tested', colour: COLOUR.work }, { place: 'again', words: 'failed, get another try', colour: COLOUR.again }, { place: 'passed', words: 'passed their own tests', colour: COLOUR.pass }] },
    { name: 'Finished, not live yet', moving: is('Test', 'Save', 'Go'), groups: [{ place: 'written', words: 'written and tested, wait to go live', colour: COLOUR.pass }] },
    { name: 'Live', moving: false, groups: [{ place: 'live', words: 'done and closed', colour: COLOUR.live }] },
    { name: 'Repair desk', moving: false, groups: [{ place: 'claude', words: 'too hard for the line, Claude does them', colour: COLOUR.claude }, { place: 'owner', words: 'wait for the owner', colour: COLOUR.again }] },
  ];
  const out: string[] = [];
  out.push(text(34, 66, `${live} of ${all} issues are live`, 46, COLOUR.ink, 'font-weight="700"'));
  let y = 108;
  if (p.round) {
    out.push(text(34, y, `Round ${p.round.number}: ${doing(p.round.steps)}`, 28, COLOUR.work));
    out.push(steps(p.round.steps, y + 42));
    const gap = (W - 100) / (p.round.steps.length - 1);
    const under = (from: number, to: number, words: string) => text(50 + ((from + to) / 2) * gap, y + 90, words, 24, COLOUR.soft, 'text-anchor="middle"');
    out.push(under(0, 1, 'Prepare'), under(2, 7, 'Up to six tries'), under(8, 10, 'Bring live'));
    y += 122;
  } else {
    out.push(text(34, y, 'No run is going now', 28, COLOUR.soft));
    y += 32;
  }
  const seen = stations.filter((s) => s.name !== 'Repair desk' || s.groups.some(count));
  seen.forEach((s, i) => {
    const groups = s.groups.filter(count);
    const total = groups.reduce((n, g) => n + count(g), 0);
    const top = y;
    let at = top + 56;
    const body: string[] = [];
    for (const g of groups) {
      const [drawing, end] = belt(count(g), at + 36, g.colour, s.moving && ['writing', 'testing', 'again', 'written'].includes(g.place));
      body.push(text(34, at + 24, `${count(g)} ${g.words}`, 26, COLOUR.soft), drawing);
      at = end + 12;
    }
    if (!groups.length) { body.push(text(34, at + 20, 'empty', 26, COLOUR.soft)); at += 34; }
    out.push(`<rect x="14" y="${top}" width="${W - 28}" height="${at - top + 6}" rx="14" fill="${COLOUR.panel}"/>`);
    out.push(`<circle ${s.moving ? 'class="now" ' : ''}cx="46" cy="${top + 35}" r="10" fill="${s.moving ? COLOUR.work : total ? groups.at(-1)!.colour : COLOUR.belt}"/>`);
    out.push(text(68, top + 46, s.name, 34, COLOUR.ink, 'font-weight="700"'), text(W - 34, top + 46, String(total), 38, COLOUR.ink, 'font-weight="700" text-anchor="end"'), ...body);
    y = at + 6;
    const next = seen[i + 1];
    // The repair desk stands beside the line, so no arrow leads from what is live to it.
    if (next && next.name !== 'Repair desk') out.push(`<path d="M${W / 2 - 26} ${y + 7}h52l-26 20z" fill="${COLOUR.roller}"/>`);
    y += 34;
  });
  if (p.holders.length) {
    out.push(text(34, y + 26, 'What holds up most', 30, COLOUR.ink, 'font-weight="700"'));
    y += 42;
    for (const h of p.holders) {
      out.push(text(34, y + 26, `${h.behind} wait for #${h.issue}`, 26, COLOUR.again), text(34, y + 56, cut(h.title, 50), 26, COLOUR.soft));
      y += 72;
    }
  }
  out.push(text(34, y + 24, `One box is one issue. Drawn ${when}.`, 24, COLOUR.soft));
  y += 46;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${y}" width="${W}" height="${y}" role="img" font-family="-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"><title>${live} of ${all} issues are live</title>
<style>@media(prefers-reduced-motion:no-preference){.run{animation:r 1.2s linear infinite}.now{animation:n 1.4s ease-in-out infinite}}@keyframes r{to{stroke-dashoffset:-30}}@keyframes n{50%{opacity:.35}}</style>
<rect width="${W}" height="${y}" rx="18" fill="${COLOUR.ground}"/>
${out.join('\n')}
</svg>
`;
}
