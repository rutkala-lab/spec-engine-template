# Statistics

Trend, season, forecast, correlation and convergence for time series and regions. Pure functions on arrays of numbers: no dates, no screens, no packages, no AI. A repository names a fixed commit of this folder. Why it is built this way: `.spec-engine/changes/statistics/`.

## Use it

The product needs a bundler or a runtime that reads TypeScript, such as Vite or bun. It is the same package as the charts, so name one commit for both:

```sh
bun add "@rutkala-lab/parts@github:rutkala-lab/spec-engine-template#<commit>"
```

```ts
import { forecast, trend } from "@rutkala-lab/parts/stats";

const t = trend(wages, 12, true); // 12 periods in a year; true: a level, so growth in per cent
t?.perYear; // 0.062 = 6.2% a year
const f = forecast(wages, 12, 12); // twelve months ahead
f?.forecast.mean; // the values; f.forecast.sd is their uncertainty, 1.2816 × sd on both sides holds 80%
```

| Function                                       | What it answers                                         | Method                                                                                                                                        | Gives null when                                         |
| :--------------------------------------------- | :------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------ |
| `trend(y, m, asLevel)`                         | Pace a period and a year, how sure the direction is     | Least squares; positive levels on a log scale, so the pace is a rate                                                                          | fewer than 3 values                                     |
| `decompose(y, m)`                              | Season, trend, the series without the season            | Classical additive decomposition                                                                                                              | fewer than two whole years                              |
| `forecast(y, m, h)`                            | The next `h` periods, their uncertainty, the past error | Damped exponential smoothing (Holt, Holt-Winters) against "the same as a year ago"; the smoothing is used only when it was better on the past | fewer than two years, or 8 values of a yearly series    |
| `correlation(a, b)`, `crossCorrelation`        | Do two series move together, which one is first         | Pearson                                                                                                                                       | fewer than 4 pairs, or a series that does not change    |
| `dispersion(panel)`, `betaConvergence`         | Do regions grow closer                                  | Coefficient of variation; growth against the starting level, half-life of the gap                                                             | `betaConvergence`: a value of zero or below             |
| `ols`, `tPValue`                               | A line through points, a p-value                        | Least squares, Student's t                                                                                                                    | `ols`: fewer than 3 points, or `x` that does not change |
| `mean`, `sd`, `variance`, `quantile`, `change` | Basic measures                                          | Sample variance (n − 1); quantile by linear interpolation                                                                                     |                                                         |

`m` is the number of periods in a year: 12, 4 or 1.

## Before you show a result

- **Fill or refuse gaps first.** The functions see positions, not dates. A missing month moves every later month in the season, the forecast and the yearly change.
- **Compare changes, not levels.** Two series that both rise always correlate. Use `change` first.
- **A flat series has no trend.** For one whose values are all equal, `p` can be 0, which reads as "certain". Check for it before you name a direction.
- **`p` counts every period as new information.** Neighbouring periods resemble each other, so `p` is too sure. Worst for changes against a year ago in monthly data, which share eleven months: of 2,000 made-up pairs of unrelated wandering series (120 months), 50% got `p` below 0.05, where 5% would be right. Quarterly data (48 quarters): 24%. Yearly data: 5%. Don't call such a link certain.
- **A forecast knows only the past of its series.**

The third and the fourth point are faults to repair in a next version. They stay in 1.0.0 because it had to give the same results as the product it comes from.

## Change it

`npm ci && npm run check && npm test`. Three kinds of tests:

- `tests/methods.test.ts`: small cases with a known answer.
- `tests/reference.test.ts`: the same questions answered by SciPy and statsmodels, stored in `reference.json`. For a new method, add it to `tests/reference.py` and run that by hand.
- `tests/results.test.ts`: every result for 14 made-up series, stored in `results.json`. A change that alters a result names the series. When it is wanted, `npm run results`, and say in the table below what a reader will see differently.

## Versions

| Version | Commit                                     | What changed         |
| :------ | :----------------------------------------- | :------------------- |
| 1.0.0   | `c1577c5239bdfd521c32f6ee87af78081f1d92c7` | First shared version |

A new version gets a line here and a pull request in every repository that uses it. No tags: the reason stands in `safety/README.md`.
