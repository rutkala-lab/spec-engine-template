// Tests the 80% range of the forecast, and beforeAfter, on real series. Prints shares and counts only: no names, no
// values, and nothing for a group of fewer than 10 series.
//
//   bun stats/proof/real.ts series.json
//
// series.json: [{ "group": "...", "m": 12, "end": "2025-11", "y": [1.2, null, ...], "min": 0, "max": 100 }, ...]
//   group  what the figure is, the same for all its regions; a whole group goes into one half (never printed)
//   m      12, 4 or 1 periods in a year;  end: the period of the last value, beginning with its year
//   y      oldest first, null for a period without a value;  min, max: what the values can't pass (may be left out)
//
// Every series is cut at up to 8 ends, a year apart. The forecast sees only what is before the cut and is compared with
// the year after it (yearly: 3 years). Widths are chosen on one half of the groups and proven on the other.
import { readFileSync } from "node:fs";
import { beforeAfter, direction, forecast } from "../src/index";

type Series = { group: string; m: number; end: string; y: (number | null)[]; min?: number; max?: number };
/** One value of one test forecast: how far it lay off, by the plain width, and what the width may depend on. */
type Miss = { series: number; half: 0 | 1; m: number; n: number; year: number; k: number; off: number; carry: number; keep: number; now: number; naive: boolean }; // prettier-ignore

const FEW = 10;
const Z = 1.2816;
const file = process.argv[2];
if (!file) throw new Error("Name the file with the series: bun stats/proof/real.ts series.json");
const all = JSON.parse(readFileSync(file, "utf8")) as Series[];

const half = (group: string): 0 | 1 => {
  let h = 2166136261;
  for (const c of group) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (((h >>> 0) ^ (h >>> 13)) & 1) as 0 | 1;
};
/** How much a step keeps of the step before it, corrected for its bias in a short series; 0 to 1. */
function keep(y: number[]): number {
  const steps = y.slice(1).map((v, i) => v - y[i]!);
  const middle = steps.reduce((a, b) => a + b, 0) / steps.length;
  const u = steps.map((v) => v - middle);
  const whole = u.reduce((s, v) => s + v * v, 0);
  if (whole === 0) return 0;
  return Math.max(0, Math.min(1, u.slice(1).reduce((s, v, i) => s + v * u[i]!, 0) / whole + 1 / y.length));
}
const percent = (part: number, of: number) => (of ? ((100 * part) / of).toFixed(1) : "-");
const row = (...cells: (string | number)[]) => console.log(`| ${cells.join(" | ")} |`);
const table = (title: string, ...cells: string[]) => {
  console.log(`\n${title}\n`);
  row(...cells);
  row(...cells.map((_, i) => (i ? "---:" : ":---")));
};
const name = (m: number) => (m === 12 ? "monthly" : m === 4 ? "quarterly" : "yearly");

const misses: Miss[] = [];
const dates: { series: number; m: number; n: number; after: number; most: boolean; every: boolean }[] = [];
all.forEach((s, series) => {
  // Only what follows the last gap: the forecast takes no empty periods.
  const y = s.y.slice(s.y.lastIndexOf(null) + 1) as number[];
  const { m } = s;
  const h = m === 1 ? 3 : m;
  const limits = { min: s.min, max: s.max };
  const last = Number(s.end.slice(0, 4));
  for (let cut = 0; cut < 8; cut++) {
    const n = y.length - h - cut * m;
    const past = y.slice(0, Math.max(0, n));
    if (n < (m === 1 ? 8 : 2 * m)) break;
    const got = forecast(past, m, h, limits);
    if (!got) break;
    const { mean, sd, method } = got.forecast;
    const carry = Math.max(0, direction(past, m).carryOver);
    const now = 1 + ((0.7 * m + 2) / n) * carry ** 2;
    const kept = keep(past);
    mean.forEach((v, i) => {
      const plain = (Z * sd[i]!) / now;
      const off = Math.abs(y[n + i]! - v);
      const still = off <= 1e-9 * Math.max(...past.map(Math.abs));
      misses.push({ series, half: half(s.group), m, n, year: last - (h / m) - cut, k: i + 1, off: still ? 0 : plain === 0 ? Infinity : off / plain, carry, keep: kept, now, naive: method === "naive" }); // prettier-ignore
    });
    for (const after of m === 12 ? [3, 6, 12] : m === 4 ? [3, 4, 8] : [3, 5]) {
      const b = n + after <= y.length ? beforeAfter(y.slice(0, n + after), m, n, limits) : null;
      if (b) dates.push({ series, m, n, after, most: Math.max(b.above, b.below) > after / 2, every: Math.max(b.above, b.below) === after }); // prettier-ignore
    }
  }
  if (series % 100 === 99) console.error(`${series + 1} of ${all.length} series`);
});

const many = (xs: { series: number }[]) => new Set(xs.map((x) => x.series)).size;
type Width = (x: Miss) => number;
const held = (xs: Miss[], width: Width) => percent(xs.filter((x) => x.off <= width(x)).length, xs.length);
/** Every end year counts the same, so that one year with many series, or one shock, does not decide. */
const heldByYear = (xs: Miss[], width: Width) => {
  const years = [...new Set(xs.map((x) => x.year))].map((year) => xs.filter((x) => x.year === year)).filter((g) => many(g) >= FEW);
  return years.length ? (years.reduce((s, g) => s + Number(held(g, width)), 0) / years.length).toFixed(1) : "-";
};
/** Width plus the fine for values outside (Winkler): the lower the better. Extreme misses count as 20 widths. */
const score = (xs: Miss[], width: Width) =>
  xs.reduce((s, x) => s + 2 * width(x) + (Math.min(x.off, 20) > width(x) ? 10 * (Math.min(x.off, 20) - width(x)) : 0), 0) / xs.length;
const present: Width = (x) => x.now;

console.log(`${all.length} series, ${many(misses)} long enough for a test.`);
for (const m of [12, 4, 1]) {
  const xs = misses.filter((x) => x.m === m);
  if (many(xs) < FEW) continue;
  const cells = (title: string, groups: [string, Miss[]][]) => {
    table(`${name(m)}: held by the 80% range of today, by ${title}`, title, "series", "values", "held %");
    for (const [t, g] of groups) if (many(g) >= FEW) row(t, many(g), g.length, held(g, present));
  };
  const by = (of: (x: Miss) => string): [string, Miss[]][] =>
    [...new Set(xs.map(of))].sort((a, b) => a.localeCompare(b, "en", { numeric: true })).map((t) => [t, xs.filter((x) => of(x) === t)]);
  cells("last year the forecast knew", by((x) => String(Math.floor(x.year)))); // prettier-ignore
  cells("step ahead", by((x) => String(x.k))); // prettier-ignore
  cells("years of past", by((x) => { const a = x.n / m; return a < 5 ? "0 to 4" : a < 10 ? "5 to 9" : a < 15 ? "10 to 14" : a < 25 ? "15 to 24" : "25 and more"; })); // prettier-ignore
  cells("method", by((x) => (x.naive ? "same as a year ago" : "smoothing"))); // prettier-ignore
  cells("what a step keeps of the step before", by((x) => (x.keep === 0 ? "nothing" : x.keep < 0.25 ? "under a quarter" : x.keep < 0.5 ? "a quarter to a half" : "a half and more"))); // prettier-ignore

  const widths: { a: number; b: number; c: number; width: Width }[] = [];
  for (const a of [0, 0.25, 0.5, 0.75, 1, 1.5])
    for (const b of [0, 0.2, 0.4, 0.6])
      for (const c of [0.85, 1, 1.15, 1.3])
        widths.push({ a, b, c, width: (x) => c * (1 + a * (x.now - 1)) * (1 + (b * (x.k - 1) * m ** -0.5 * x.keep) * x.carry ** 2) }); // prettier-ignore
  const [one, two] = [xs.filter((x) => x.half === 0), xs.filter((x) => x.half === 1)];
  if (many(one) < FEW || many(two) < FEW) continue;
  const [oneNow, twoNow] = [score(one, present), score(two, present)];
  const ranked = widths
    .map((w) => ({ ...w, held: Number(heldByYear(one, w.width)), score: score(one, w.width) / oneNow }))
    .filter((w) => w.held >= 79 && w.held <= 83)
    .sort((p, q) => p.score - q.score);
  table(
    `${name(m)}: widths c × (1 + a × today's addition) × (1 + b × (step − 1) / √m × kept × carry-over²), the ten best of ${ranked.length} that hold 79 to 83% on the first half. Score: against today, lower is better`,
    "width",
    "first half: held %",
    "every year the same: held %",
    "score",
    "second half: held %",
    "every year the same: held %",
    "score",
  );
  const show = (t: string, w: Width) =>
    row(t, held(one, w), heldByYear(one, w), (score(one, w) / oneNow).toFixed(3), held(two, w), heldByYear(two, w), (score(two, w) / twoNow).toFixed(3)); // prettier-ignore
  show("today", present);
  for (const w of ranked.slice(0, 10)) show(`a ${w.a}, b ${w.b}, c ${w.c}`, w.width);
}

table("beforeAfter at dates where nothing is known to have happened: said to lie outside", "series", "values after the date", "dates", "more than half on one side %", "all on one side %"); // prettier-ignore
for (const m of [12, 4, 1])
  for (const after of [...new Set(dates.filter((d) => d.m === m).map((d) => d.after))].sort((a, b) => a - b)) {
    const g = dates.filter((d) => d.m === m && d.after === after);
    if (many(g) >= FEW)
      row(name(m), after, g.length, percent(g.filter((d) => d.most).length, g.length), percent(g.filter((d) => d.every).length, g.length));
  }
