import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkQuotes, decode, isBrowserCheck, plainText } from '../src/review/quotes.js';
import { readResearch, reviewSources } from '../src/review/research.js';

const line = (id: string, topic: string) => `- ${id} | home | ${topic} | "words" | https://example.com/a | 2026-12-26`;
const full = [line('R-1', 'product'), line('R-2', 'practice'), line('R-3', 'standard'), '- none | home | layout | it has no screen'].join('\n');
const said = (list: { fault: string }[]) => list.map((f) => f.fault).join('\n');

test('research with every topic, or a reason, passes', () => {
  const r = readResearch(full, ['home']);
  assert.deepEqual(r.faults, []);
  assert.deepEqual(r.findings.map((f) => f.id), ['R-1', 'R-2', 'R-3']);
});

test('a missing topic, a finding without a link or a quote, an unknown module and a double id are named', () => {
  assert.match(said(readResearch(line('R-1', 'product'), ['home']).faults), /home has no layout research/);
  assert.match(said(readResearch('- R-1 | home | layout | "words" | no link | 2026-12-26', ['home']).faults), /bad finding/);
  assert.match(said(readResearch('- R-1 | home | layout | words | https://example.com | 2026-12-26', ['home']).faults), /bad finding/);
  assert.match(said(readResearch(line('R-1', 'product'), ['shop']).faults), /module is not in the initial specification/);
  assert.match(said(readResearch(`${full}\n${line('R-1', 'layout')}`, ['home']).faults), /used twice: R-1/);
});

test('the empty template is refused for every module', () => {
  assert.equal(readResearch(readFileSync('templates/research.md', 'utf8'), ['home']).faults.length, 4);
});

test('a requirement without a source, or with one nobody can follow, is refused', () => {
  const { findings } = readResearch(full, ['home']);
  const spec = '## WS-1 A\ntext\nSource: R-1, issue #12\n## WS-2 B\ntext\n## WS-3 C\n- **Source:** R-9\n## WS-4 D\nSource: common sense\n## WS-5 E\nSource: proposal\n';
  const r = reviewSources(spec, findings);
  assert.deepEqual(r.faults, [
    { ticket: 'WS-2', fault: 'names no source' },
    { ticket: 'WS-3', fault: 'source is not in the research: R-9' },
    { ticket: 'WS-4', fault: 'unknown source: common sense' },
  ]);
  assert.deepEqual(r.proposals, ['WS-5']);
});

test('a requirement in a table row is checked like any other', () => {
  const { findings } = readResearch(full, ['home']);
  const r = reviewSources('| WS-1 | text | Source: R-1 |\n| WS-2 | text |\n', findings);
  assert.deepEqual(r.faults, [{ ticket: 'WS-2', fault: 'names no source' }]);
});

test('a quote that is not on its page is a fault; a page that does not open is not checked', async () => {
  const { findings } = readResearch([
    '- R-1 | home | product | "Sort & filter by  area" | https://a.example/ | 2026-12-26',
    '- R-2 | home | practice | "never said" | https://a.example/ | 2026-12-26',
    '- R-3 | home | standard | "words" | https://closed.example/ | 2026-12-26',
    '- R-4 | home | layout | "words" | https://empty.example/ | 2026-12-26',
  ].join('\n'), ['home']);
  let opened = 0;
  const open = async (url: string) => {
    opened++;
    if (url.includes('closed')) throw new Error('403');
    return '<style>x</style><p>Sort &amp; <b>filter</b>\n by area</p>' + (url.includes('empty') ? '' : '<p>more words</p>'.repeat(30));
  };
  const r = await checkQuotes(findings, open, 0);
  assert.deepEqual(r.faults.map((f) => f.fault.split('\n')[0]), ['R-2: the quoted words are not on the page: https://a.example/']);
  assert.deepEqual(r.notChecked, ['R-3: 403: https://closed.example/', 'R-4: the page came back almost empty: https://empty.example/']);
  assert.equal(opened, 6, 'each of the three pages twice');
  assert.equal(plainText('5 &le; 6 &times; 7&deg;, caf&eacute; &euro;3 &yuml; &unknown;'), '5 \u2264 6 \u00d7 7\u00b0, caf\u00e9 \u20ac3 \u00ff &unknown;');
  assert.equal(plainText('a\u00a0\u201cb\u201d &#39;c&#39;'), 'a "b" \'c\'');
});

test('a page that refuses once, and words that stand only in a script, are no wrong quote', async () => {
  const found = (id: string, quote: string, link: string) => ({ id, module: 'm', topic: 'standard' as const, quote, link });
  const answers: Record<string, string[]> = { 'https://busy/': ['<p>please wait</p>', '<p>the words</p>'], 'https://script/': [`<p>${'x '.repeat(200)}</p><script>{"t":"It\\u0027s \\"here\\""}</script>`], 'https://later/': ['', '<p>late</p>'] };
  const open = async (url: string) => {
    const now = answers[url]!.length > 1 ? answers[url]!.shift()! : answers[url]![0]!;
    if (!now) throw new Error('503');
    return now;
  };
  const r = await checkQuotes([found('R-1', 'the words', 'https://busy/'), found('R-2', 'It\'s "here"', 'https://script/'), found('R-3', 'late', 'https://later/')], open, 0);
  assert.deepEqual(r, { faults: [], notChecked: [] });
  const wrong = await checkQuotes([found('R-4', 'all the words are here today', 'https://near/')], async () => `<p>${'x '.repeat(200)} all the words are gone</p>`, 0);
  assert.match(wrong.faults[0]!.fault, /the page says: .*all the words are gone/);
});

test('a page in two bytes a letter, or in an older encoding, is read as it was written', () => {
  const page = '<html><head><meta charset="utf-16"></head><body>Musculus biceps brachii, żebro</body></html>';
  const little = Buffer.from(page, 'utf16le');
  const big = Buffer.from(little).swap16();
  assert.equal(decode(Buffer.concat([Buffer.from([0xff, 0xfe]), little])), page);
  assert.equal(decode(Buffer.concat([Buffer.from([0xfe, 0xff]), big])), page);
  assert.equal(decode(little), page, 'nothing says which encoding it is');
  assert.equal(decode(big, 'text/html; charset=utf-16be'), page);
  assert.equal(decode(Buffer.from(page), 'text/html'), page, 'it says two bytes, and has one');
  assert.equal(decode(Buffer.from('<p>caf\u00e9</p>', 'latin1'), 'text/html; charset=iso-8859-1'), '<p>caf\u00e9</p>');
  assert.equal(decode(Buffer.from('<p>\u017c</p>'), 'text/html; charset=nobody-knows'), '<p>\u017c</p>');
});

test('a page that asks whether a person is reading is not checked, and an article about such pages is', async () => {
  const asks = '<html><head><title>Checking your browser - reCAPTCHA</title></head><body>' + 'Please wait. '.repeat(30) + '</body></html>';
  const article = `<title>Bots</title><p>Sites say "Just a moment" to a bot. ${'More about it. '.repeat(200)}</p>`;
  assert.equal(isBrowserCheck(asks), true);
  assert.equal(isBrowserCheck('<title>Client Challenge</title><p>JavaScript is disabled in your browser.</p>'), true);
  assert.equal(isBrowserCheck(article), false);
  const [, , , f] = readResearch(full, ['home']).findings.concat(readResearch(full, ['home']).findings);
  const r = await checkQuotes([f!], async () => asks, 0);
  assert.deepEqual([r.faults.length, r.notChecked.length], [0, 1]);
});
