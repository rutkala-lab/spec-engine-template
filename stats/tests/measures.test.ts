import { describe, expect, it } from "vitest";
import { beforeAfter, changeParts, constantPrices, decompose, gini, scenario, similar, stl, yearlyRate } from "../src/index";

const near = (v: number, digits = 9) => expect.closeTo(v, digits) as number;

describe("a season that one odd value does not upset", () => {
  const season = [3, 5, -2, -4, 1, 0, 6, -7, 2, -3, -5, 4];
  const made = (n: number) => Array.from({ length: n }, (_, i) => 100 + 0.5 * i + season[i % 12]!);
  const worst = (got: number[]) => Math.max(...got.map((v, i) => Math.abs(v - season[i % 12]!)));
  it("finds a known season, also with one value ten times too high at any place", () => {
    expect(worst(stl(made(96), 12)!.seasonal)).toBeLessThan(0.1);
    for (const n of [36, 48, 96])
      for (let at = 0; at < n; at += 5) {
        const y = made(n);
        y[at]! *= 10;
        const s = stl(y, 12)!;
        expect(worst(s.seasonal), `${n} months, month ${at}`).toBeLessThan(0.5);
        expect(s.weights[at]).toBe(0);
        expect(s.strength).toBeGreaterThan(0.99);
      }
    const y = made(96);
    y[40]! *= 10;
    expect(worst(decompose(y, 12)!.seasonal)).toBeGreaterThan(5);
  });
  it("adds up, and has no season where there is none", () => {
    const y = made(40);
    const s = stl(y, 12)!;
    y.forEach((v, i) => expect(s.trend[i]! + s.seasonal[i]! + s.residual[i]!).toBeCloseTo(v, 9));
    y.forEach((v, i) => expect(s.adjusted[i]).toBeCloseTo(v - s.seasonal[i]!, 9));
    const flat = stl(new Array<number>(36).fill(5.75), 12)!;
    expect([flat.strength, ...new Set(flat.weights)]).toEqual([0, 1]);
    expect(stl(made(35), 12)).toBeNull();
    expect(stl(made(30), 1)).toBeNull();
  });
});

describe("before and after a date", () => {
  const line = (step: number) => Array.from({ length: 60 }, (_, i) => 100 + i + (i >= 48 ? step : 0));
  it("finds a step, and only when there is one", () => {
    expect(beforeAfter(line(5), 12, 48)).toMatchObject({ difference: near(5), above: 12, below: 0 });
    expect(beforeAfter(line(-5), 12, 48)).toMatchObject({ difference: near(-5), above: 0, below: 12 });
    const none = beforeAfter(line(0), 12, 48)!;
    expect(none).toMatchObject({ difference: near(0), above: 0, below: 0 });
    expect(none.expected).toHaveLength(12);
  });
  it("keeps to the limits that the caller sets", () => {
    const poverty = [6.1, 5.2, 4.6, 3.9, 3.1, 2.6, 1.9, 1.4, 0.8, 0.5, 0.3, 0.6];
    expect(Math.min(...beforeAfter(poverty, 1, 9)!.low)).toBeLessThan(0);
    const got = beforeAfter(poverty, 1, 9, { min: 0 })!;
    expect(Math.min(...got.low, ...got.expected)).toBe(0);
  });
  it("needs three whole years before (yearly: 8 values) and three values after", () => {
    expect(beforeAfter(line(5), 12, 35)).toBeNull();
    expect(beforeAfter(line(5), 12, 58)).toBeNull();
    expect(beforeAfter(line(5), 12, 57)).not.toBeNull();
    expect(beforeAfter(line(5), 1, 7)).toBeNull();
    expect(beforeAfter(line(5), 1, 8)).not.toBeNull();
  });
});

describe("prices, parts, regions, rates", () => {
  it("puts values at the prices of one period", () => {
    expect(constantPrices([5000, 8000], [100, 145], 1)).toEqual([near(7250), 8000]);
    expect(constantPrices([5000, null, 7000, 8000], [100, 120, null, 160], 3)).toEqual([near(8000), null, null, 8000]);
    expect(constantPrices([5000, 8000], [100, null], 1)).toEqual([null, null]);
  });
  it("says what a change is made of, or how much of the total is there", () => {
    const parts: [number, number][] = [
      [8, 7.7],
      [24, 22.9],
      [6, 6.9],
    ];
    expect(changeParts(parts, [38, 37.5])).toEqual({ change: near(-0.5), parts: [near(-0.3), near(-1.1), near(0.9)] });
    expect(changeParts([[96, 100]], [100, 100])).toEqual({ share: near(0.96) });
    expect(changeParts([[100, 103]], [100, 100])).toEqual({ share: near(1.03) });
    expect(changeParts([[99.6, 100]], [100, 100])).toMatchObject({ change: 0 });
    expect(changeParts([], [1, 2])).toBeNull();
    expect(changeParts([[0, 1]], [0, 1])).toBeNull();
  });
  it("finds the regions most alike", () => {
    const got = similar(
      [
        [1, 1, 1],
        [1, 1, 1.1],
        [9, 9, 9],
        [2, null, 3],
      ],
      0,
    )!;
    expect(got.order.map((o) => o.unit)).toEqual([1, 2]);
    expect(got.leftOut).toEqual([{ unit: 3, indicators: [1] }]);
    // By hand: three regions at 0, 1 and 2 of each indicator have a spread of 1.
    expect(
      similar(
        [
          [0, 10, 5],
          [1, 20, 5],
          [2, 30, 5],
        ],
        0,
      )!.order,
    ).toEqual([
      { unit: 1, distance: near(Math.sqrt(2 / 3)) },
      { unit: 2, distance: near(Math.sqrt(8 / 3)) },
    ]);
    expect(
      similar(
        [
          [1, 1],
          [2, 2],
          [3, 3],
        ],
        0,
      ),
    ).toBeNull();
    expect(
      similar(
        [
          [1, 1, null],
          [2, 2, 2],
        ],
        0,
      ),
    ).toBeNull();
  });
  it("measures how unequal regions are", () => {
    expect(gini([0, 10], [1, 1])).toBeCloseTo(0.5, 12);
    expect(gini([7, 7, 7], [1, 1, 1])).toBeCloseTo(0, 12);
    expect(gini([-1, 5], [1, 1])).toBeNull();
    expect(gini([0, 0], [1, 1])).toBeNull();
    // By its definition: half of the mean difference between any two people, by the mean.
    const [v, w] = [
      [4, 9, 1, 6],
      [3, 1, 2, 5],
    ];
    const people = v.flatMap((x, i) => new Array<number>(w[i]!).fill(x));
    const apart = people.flatMap((a) => people.map((b) => Math.abs(a - b))).reduce((a, b) => a + b, 0);
    expect(gini(v, w)).toBeCloseTo(apart / (2 * people.length * people.reduce((a, b) => a + b, 0)), 12);
  });
  it("carries a value on, and finds the rate behind two values", () => {
    expect(scenario(100, 0.02, 5).at(-1)).toBeCloseTo(110.408, 3);
    expect(scenario(100, 0.04, 5).at(-1)).toBeCloseTo(121.665, 3);
    expect(scenario(2.9, 0.2, 5, "points")).toEqual([3.1, 3.3, 3.5, 3.7, 3.9].map((v) => near(v)));
    expect(yearlyRate(100, scenario(100, 0.04, 5).at(-1)!, 5)).toBeCloseTo(0.04, 12);
    expect(yearlyRate(2.9, 3.9, 5, "points")).toBeCloseTo(0.2, 12);
    expect(yearlyRate(-1, 5, 5)).toBeNull();
    expect(yearlyRate(1, 5, 0)).toBeNull();
  });
});
