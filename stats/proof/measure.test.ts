import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import { beforeAfter, change, comparable, correlation, crossCorrelation, forecast, trend } from "../src/index";
import { tPValue } from "../src/student";

// How often the rules are wrong, and how often they find what is there (npm run proof; not part of npm test).
// Every series is made up, so the right answer is known. Numbers per cell: RUNS series or pairs.
const RUNS = Number(process.env.RUNS ?? 1000);
const PART = process.env.PART ?? "trend";

let state = 20261229 + PART.length * 7919;
const dice = () => (state = (state * 48271) % 2147483647) / 2147483647;
const bell = () => Math.sqrt(-2 * Math.log(dice())) * Math.cos(2 * Math.PI * dice());

/** n values that keep `carry` of the one before (1: a random walk); `noise`: seen with an error of its own. */
function made(n: number, carry: number, noise = 0): number[] {
  let x = carry < 1 ? bell() / Math.sqrt(1 - carry ** 2) : 0;
  return Array.from({ length: n }, () => (x = carry * x + bell())).map((v) => v + noise * bell());
}
/** A walk whose steps keep half of the one before. */
function steady(n: number): number[] {
  let [x, step] = [0, 0];
  return Array.from({ length: n }, () => (x += step = 0.5 * step + bell()));
}

const share = (hit: () => boolean) => {
  let c = 0;
  for (let i = 0; i < RUNS; i++) if (hit()) c++;
  return Number(((100 * c) / RUNS).toFixed(1));
};
const rows: string[] = [];
const say = (...cells: (string | number)[]) => rows.push(`| ${cells.join(" | ")} |`);
const LENGTHS = [
  [12, 36],
  [12, 48],
  [12, 60],
  [12, 120],
  [12, 240],
  [4, 24],
  [4, 48],
  [1, 15],
  [1, 25],
] as const;
const CARRY = [0, 0.5, 0.8, 0.9, 0.95, 1];
const name = (m: number, n: number) => `${n} ${m === 12 ? "months" : m === 4 ? "quarters" : "years"}`;

describe("proof", () => {
  it(
    PART,
    () => {
      const head = (first: string, cells: string[]) => {
        say(first, ...cells);
        say(":---", ...cells.map(() => "---:"));
      };
      if (PART === "trend") {
        head(
          "No trend there, but p < 0.05 (%)",
          CARRY.map((c) => `carry-over ${c}`),
        );
        for (const [m, n] of LENGTHS) say(name(m, n), ...CARRY.map((c) => share(() => trend(made(n, c), m, false)!.p < 0.05)));
      } else if (PART === "found") {
        const real: [string, (n: number) => number[]][] = [
          ["line of 2 spreads, carry-over 0", (n) => made(n, 0).map((v, i) => v + (2 * i) / n)],
          ["6 spreads, 0", (n) => made(n, 0).map((v, i) => v + (6 * i) / n)],
          ["4 spreads, 0.5", (n) => made(n, 0.5).map((v, i) => v + (4 * i) / n / Math.sqrt(0.75))],
          ["4 spreads, 0.8", (n) => made(n, 0.8).map((v, i) => v + (4 * i) / n / 0.6)],
          ["walk, drift 0.4 of a step", (n) => made(n, 1).map((v, i) => v + 0.4 * i)],
          ["walk, drift 1 step", (n) => made(n, 1).map((v, i) => v + i)],
        ];
        head(
          "A real trend is found (%)",
          real.map(([t]) => t),
        );
        for (const [m, n] of LENGTHS) say(name(m, n), ...real.map(([, f]) => share(() => trend(f(n), m, false)!.p < 0.05)));
      } else if (PART === "harder") {
        const odd: [string, (n: number) => number[]][] = [
          ["walk whose steps carry over by half", steady],
          ["walk seen with noise of half a step", (n) => made(n, 1, 0.5)],
          ["walk seen with noise of two steps", (n) => made(n, 1, 2)],
        ];
        head(
          "No trend there, but p < 0.05 (%)",
          odd.map(([t]) => t),
        );
        for (const [m, n] of LENGTHS) say(name(m, n), ...odd.map(([, f]) => share(() => trend(f(n), m, false)!.p < 0.05)));
      } else if (PART === "links") {
        head(
          "No link there, but p < 0.05 (%), change against a year ago",
          CARRY.map((c) => `carry-over ${c}`),
        );
        for (const [m, n] of LENGTHS)
          say(
            name(m, n),
            ...CARRY.map((c) => share(() => correlation(change(made(n, c), m, false), change(made(n, c), m, false))!.p < 0.05)),
          );
      } else if (PART === "growing" || PART === "growing-linked") {
        // Amounts and rates that go somewhere. In brackets: rules 3.1.0, which asked for the first of the two links only.
        const sizes = LENGTHS.filter(([, n]) => ![48, 24].includes(n) || PART === "growing");
        type Course = (t: number, rise: number, own: number) => number; // t from 0 to 1, own: drawn for each series
        const line: Course = (t, rise) => 1 + rise * t;
        const percent: Course = (t, rise) => (1 + rise) ** t;
        const slower: Course = (t, rise, own) => 1 + (rise * (1 - Math.exp(-(1 + 2 * own) * t))) / (1 - Math.exp(-1 - 2 * own));
        const faster: Course = (t, rise, own) => 1 + rise * t ** (1.5 + own);
        const bend: Course = (t, rise, own) => 1 + rise * (0.3 * t + 1.2 * Math.max(0, t - 0.25 - 0.5 * own));
        const sameBend: Course = (t, rise) => 1 + rise * (0.3 * t + 1.4 * Math.max(0, t - 0.5));
        const step: Course = (t, rise, own) => 1 + rise / (1 + Math.exp(-10 * (t - 0.25 - 0.5 * own)));
        const jump: Course = (t, rise) => 1 + rise * t + (t > 0.5 ? 0.1 : 0);
        const amount = (n: number, m: number, f: Course, rise: number, noise: number[], season = 0) => {
          const own = dice();
          return Array.from({ length: n }, (_, i) => {
            const swing = 1 + season * Math.sin((2 * Math.PI * i) / m);
            return 100 * f(i / (n - 1), rise, own) * swing * Math.exp(noise[i]!);
          });
        };
        const small = (n: number, size: number, walk = false) => made(n, walk ? 1 : 0).map((v) => v * size);
        type Pair = (n: number, m: number) => [(number | null)[], (number | null)[]];
        const two =
          (f: Course, rises: [number, number], size: number, walk = false, season = 0): Pair =>
          (n, m) => {
            const [a, b] = rises.map((r) => comparable(amount(n, m, f, r, small(n, size, walk), season), m, "level"));
            return [a!, b!];
          };
        const withRate =
          (f: Course, walk: boolean): Pair =>
          (n, m) => {
            const own = 1 + 2 * dice();
            const wobble = small(n, 0.05, walk);
            const rate = wobble.map((v, i) => 4 + 8 * Math.exp((-own * i) / (n - 1)) + v);
            return [comparable(amount(n, m, f, 1, small(n, 0.005, walk)), m, "level"), comparable(rate, m, "rate")];
          };
        const real =
          (r: number, f: Course, rises: [number, number], rate = false): Pair =>
          (n, m) => {
            const x = small(n, 0.01, true);
            const y = small(n, 0.01, true).map((v, i) => r * x[i]! + Math.sqrt(1 - r * r) * v);
            const b = rate ? y.map((v) => 50 - 20 * v) : amount(n, m, f, rises[1], y);
            return [comparable(amount(n, m, f, rises[0], x), m, "level"), comparable(b, m, rate ? "rate" : "level")];
          };
        const kinds: [string, Pair][] =
          PART === "growing"
            ? [
                ["lines, +20% and +26%, noise 0.5%", two(line, [0.2, 0.26], 0.005)],
                ["lines, +100% and +130%, noise 0.1%", two(line, [1, 1.3], 0.001)],
                ["lines, +100% and +130%, noise 0.5%", two(line, [1, 1.3], 0.005)],
                ["lines, +100% and +130%, noise 2%", two(line, [1, 1.3], 0.02)],
                ["lines, +100% and +130%, walk with steps of 0.1%", two(line, [1, 1.3], 0.001, true)],
                ["lines, +100% and +130%, walk with steps of 0.5%", two(line, [1, 1.3], 0.005, true)],
                ["lines, +200% and +260%, noise 0.5%", two(line, [2, 2.6], 0.005)],
                ["lines, +100% and −40%, noise 0.5%", two(line, [1, -0.4], 0.005)],
                ["lines, −40% and −60%, noise 0.5%", two(line, [-0.4, -0.6], 0.005)],
                ["lines with a season of 10%, noise 0.5%", two(line, [1, 1.3], 0.005, false, 0.1)],
                ["steady per cent, +100% and +130%, noise 0.5%", two(percent, [1, 1.3], 0.005)],
                ["both slow down, noise 0.5%", two(slower, [1, 1.3], 0.005)],
                ["both slow down, walk 0.5%", two(slower, [1, 1.3], 0.005, true)],
                ["both fall ever slower, noise 0.5%", two(slower, [-0.4, -0.6], 0.005)],
                ["both speed up, noise 0.5%", two(faster, [1, 1.3], 0.005)],
                ["both speed up, walk 0.5%", two(faster, [1, 1.3], 0.005, true)],
                ["each bends at a time of its own, noise 0.5%", two(bend, [1, 1.3], 0.005)],
                ["each bends at a time of its own, walk 0.5%", two(bend, [1, 1.3], 0.005, true)],
                ["each moves to a new level at a time of its own, noise 0.5%", two(step, [1, 1.3], 0.005)],
                ["each moves to a new level at a time of its own, walk 0.5%", two(step, [1, 1.3], 0.005, true)],
                ["an amount on a line, a rate that falls ever slower, noise", withRate(line, false)],
                ["an amount on a line, a rate that falls ever slower, walks", withRate(line, true)],
                ["both bend at the same time, noise 0.5%", two(sameBend, [1, 1.3], 0.005)],
                ["both jump by 10 points in the same period, noise 0.5%", two(jump, [1, 1.3], 0.005)],
              ]
            : [
                ...[0.5, 0.7, 0.9].flatMap((r): [string, Pair][] => [
                  [`r ${r}, lines, +100% and +150%`, real(r, line, [1, 1.5])],
                  [`r ${r}, steady per cent, +100% and +150%`, real(r, percent, [1, 1.5])],
                  [`r ${r}, an amount on a line and a rate`, real(r, line, [1, 0], true)],
                ]),
                ["r 0.9, steady per cent, +400% and no growth", real(0.9, percent, [4, 0])],
              ];
        head(
          PART === "growing"
            ? "No link there, but p < 0.05 (%); in brackets rules 3.1.0"
            : "A real link is found (%); in brackets rules 3.1.0",
          sizes.map(([m, n]) => name(m, n)),
        );
        for (const [title, f] of kinds)
          say(
            title,
            ...sizes.map(([m, n]) => {
              let [now, before] = [0, 0];
              for (let i = 0; i < RUNS; i++) {
                const c = correlation(...f(n, m))!;
                if (c.p < 0.05) now++;
                const free = c.independent - 2;
                if (free > 0 && tPValue(c.r * Math.sqrt(free / (1 - c.r ** 2)), free) < 0.05) before++;
              }
              return `${((100 * now) / RUNS).toFixed(1)} (${((100 * before) / RUNS).toFixed(0)})`;
            }),
          );
      } else if (PART === "linked") {
        const strengths = [0.5, 0.7, 0.9];
        const cells = [0, 0.9, 1].flatMap((c) => strengths.map((s) => [c, s] as const));
        head(
          "A real link is found (%)",
          cells.map(([c, s]) => `r ${s}, carry-over ${c}`),
        );
        for (const [m, n] of LENGTHS)
          say(
            name(m, n),
            ...cells.map(([c, s]) =>
              share(() => {
                const a = made(n, c);
                const b = made(n, c).map((v, i) => s * a[i]! + Math.sqrt(1 - s * s) * v);
                return correlation(change(a, m, false), change(b, m, false))!.p < 0.05;
              }),
            ),
          );
      } else if (PART === "range" || PART === "later") {
        // The whole way: what comes after the last value is made with the series, then hidden from the forecast.
        const swing = (m: number) => (i: number) => 3 * Math.sin((2 * Math.PI * i) / m);
        const kinds: [string, (n: number, m: number) => number[]][] = [
          ...CARRY.filter((c) => c !== 0.95).map((c): [string, (n: number) => number[]] => [`carry-over ${c}`, (n) => made(n, c)]),
          ["walk and season", (n, m) => made(n, 1).map((v, i) => v + swing(m)(i))],
          ["line and season", (n, m) => made(n, 0).map((v, i) => v + 0.2 * i + swing(m)(i))],
          ["walk, drift 0.4 of a step", (n) => made(n, 1).map((v, i) => v + 0.4 * i)],
          ["walk whose steps carry over by half", steady],
        ];
        const later = PART === "later";
        head(
          later ? "Nothing happened, but more than half lie outside on one side (%)" : "Later values inside the 80% range (%)",
          kinds.map(([t]) => t),
        );
        const cases = later
          ? ([[12, 36, 3], [12, 60, 12], [12, 120, 12], [12, 60, 36], [4, 24, 4], [4, 48, 4], [1, 15, 3], [1, 25, 5]] as const) // prettier-ignore
          : ([[12, 24, 12], [12, 36, 12], [12, 48, 12], [12, 60, 12], [12, 120, 12], [12, 60, 36], [4, 24, 4], [4, 48, 4], [1, 10, 3], [1, 15, 3], [1, 25, 3]] as const); // prettier-ignore
        for (const [m, n, h] of cases)
          say(
            `${name(m, n)}, ${h} ahead`,
            ...kinds.map(([, f]) => {
              let hit = 0;
              for (let i = 0; i < RUNS / 4; i++) {
                const y = f(n + h, m);
                if (later) {
                  const b = beforeAfter(y, m, n);
                  if (b && Math.max(b.above, b.below) > h / 2) hit++;
                } else {
                  const { mean, sd } = forecast(y.slice(0, n), m, h)!.forecast;
                  hit += mean.filter((v, k) => Math.abs(y[n + k]! - v) <= 1.2816 * sd[k]!).length / h;
                }
              }
              return Number(((400 * hit) / RUNS).toFixed(1));
            }),
          );
      } else if (PART === "few") {
        const carry = [0, 0.5, 0.9, 1];
        head(
          "Leads from few pairs, yearly, 2 years each way",
          ["false lead (%)", "real lead of 1 year, r 0.9, found (%)"].flatMap((t) => carry.map((c) => `${t}, carry-over ${c}`)),
        );
        for (const pairs of [6, 8, 10, 12, 15, 20, 30]) {
          const leads = (a: number[], b: number[]) => {
            const all = crossCorrelation(change(a, 1, false), change(b, 1, false), 2);
            const best = all.reduce((x, y) => (Math.abs(y.r) > Math.abs(x.r) ? y : x));
            return best.lag !== 0 && best.p * all.length < 0.05 ? best.lag : 0;
          };
          say(
            `${pairs} pairs`,
            ...carry.map((c) => share(() => leads(made(pairs + 1, c), made(pairs + 1, c)) !== 0)),
            ...carry.map((c) =>
              share(() => {
                const a = made(pairs + 2, c);
                const b = made(pairs + 1, c).map((v, i) => 0.9 * a[i]! + Math.sqrt(0.19) * v);
                return leads(a.slice(1), b) === 1;
              }),
            ),
          );
        }
      } else {
        const carry = [0, 0.9, 1];
        head(
          "Which one leads",
          ["false lead (%)", "real lead of 2 periods found (%)"].flatMap((t) => carry.map((c) => `${t}, carry-over ${c}`)),
        );
        for (const [m, n, most] of [
          [12, 60, 12],
          [12, 120, 12],
          [4, 48, 4],
          [1, 25, 2],
        ] as const) {
          const leads = (a: number[], b: number[]) => {
            const all = crossCorrelation(change(a, m, false), change(b, m, false), most);
            const best = all.reduce((x, y) => (Math.abs(y.r) > Math.abs(x.r) ? y : x));
            return best.lag !== 0 && best.p * all.length < 0.05 ? best.lag : 0;
          };
          say(
            name(m, n),
            ...carry.map((c) => share(() => leads(made(n, c), made(n, c)) !== 0)),
            ...carry.map((c) =>
              share(() => {
                const a = made(n + 2, c);
                const b = made(n, c).map((v, i) => 0.9 * a[i]! + Math.sqrt(0.19) * v);
                return leads(a.slice(2), b) === 2;
              }),
            ),
          );
        }
      }
      writeFileSync(join(import.meta.dirname, `${PART}.md`), rows.join("\n") + "\n");
    },
    3600000,
  );
});
