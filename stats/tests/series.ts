// Made-up series for the tests: the same numbers in every run and on every machine, three decimals.

/** Numbers from 0 to 1 by a fixed rule (Park and Miller), so that JavaScript and Python could make the same ones. */
function dice(seed: number) {
  let s = seed;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

function make(seed: number, n: number, f: (i: number, noise: number) => number): number[] {
  const next = dice(seed);
  return Array.from({ length: n }, (_, i) => round(f(i, next() + next() + next() - 1.5)));
}

const YEAR = [12, -9, 3, 1, 5, 9, 21, 24, -2, -14, -22, -28];
const QUARTERS = [8, -3, -6, 1];

function walk(seed: number, n: number, step: number): number[] {
  let level = 200;
  return make(seed, n, (_, e) => (level += step + 4 * e));
}

/** name: values and the number of periods in a year. */
export const SERIES: Record<string, { y: number[]; m: number }> = {
  "monthly, trend and season": { y: make(11, 96, (i, e) => 300 + 0.8 * i + YEAR[i % 12]! + 6 * e), m: 12 },
  "monthly, a wage": { y: make(12, 120, (i, e) => 5000 * 1.005 ** i + 60 * e), m: 12 },
  "monthly, season only": { y: make(13, 60, (i, e) => 100 + YEAR[i % 12]! + 2 * e), m: 12 },
  "monthly, a walk": { y: walk(14, 84, 0.3), m: 12 },
  "monthly, two years": { y: make(15, 24, (i, e) => 50 + YEAR[i % 12]! / 4 + e), m: 12 },
  "monthly, one odd value": { y: make(16, 96, (i, e) => (i === 40 ? 1200 : 100 + 0.5 * i + YEAR[i % 12]! + e)), m: 12 },
  "quarterly, trend and season": { y: make(21, 40, (i, e) => 200 + 1.5 * i + QUARTERS[i % 4]! + 2 * e), m: 4 },
  "quarterly, a falling rate": { y: make(22, 48, (i, e) => 12 - 0.15 * i + QUARTERS[i % 4]! / 20 + 0.3 * e), m: 4 },
  "quarterly, a balance around zero": { y: make(23, 36, (i, e) => QUARTERS[i % 4]! / 2 + 5 * e), m: 4 },
  "yearly, growth": { y: make(31, 25, (i, e) => 40 * 1.04 ** i + 2 * e), m: 1 },
  "yearly, a walk": { y: walk(32, 30, 0), m: 1 },
  "yearly, eight values": { y: make(33, 8, (i, e) => 10 + i + e), m: 1 },
  "too short": { y: [1, 2, 3], m: 1 },
  flat: { y: Array.from({ length: 24 }, () => 5.75), m: 12 },
};

/** Six regions over eleven years; the poorer ones grow faster. */
export const PANEL: number[][] = [40, 55, 70, 90, 120, 160].map((start, r) =>
  make(41 + r, 11, (i, e) => start * (1.07 - 0.008 * r) ** i + 0.8 * e),
);
