import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import { change, correlation, crossCorrelation, trend } from "../src/index";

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
