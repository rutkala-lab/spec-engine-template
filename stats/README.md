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

| Function                                       | What it answers                                                                             | Method                                                                                                                                        | Gives null when                                         |
| :--------------------------------------------- | :------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------ |
| `trend(y, m, asLevel)`                         | Pace a period and a year; `p`: how sure the direction is; `carryOver`                       | Pace: least squares, positive levels on a log scale. `p`: [RULES.md](RULES.md), section 2                                                     | fewer than 3 values                                     |
| `direction(y, m)`                              | Only the slope, its `p` and `carryOver`                                                     | The same rule, on the values as they are                                                                                                      |                                                         |
| `flat(xs)`                                     | Does the series ever change                                                                 | Largest and smallest value                                                                                                                    |                                                         |
| `decompose(y, m)`                              | Season, trend, the series without the season                                                | Classical additive decomposition                                                                                                              | fewer than two whole years                              |
| `forecast(y, m, h)`                            | The next `h` periods, their uncertainty, the past error                                     | Damped exponential smoothing (Holt, Holt-Winters) against "the same as a year ago"; the smoothing is used only when it was better on the past | fewer than two years, or 8 values of a yearly series    |
| `correlation(a, b)`, `crossCorrelation`        | Do two series move together, which one is first; `independent`: how many pairs really count | Pearson, with Bartlett's correction: [RULES.md](RULES.md), section 3                                                                          | fewer than 4 pairs, or a series that does not change    |
| `dispersion(panel)`, `betaConvergence`         | Do regions grow closer                                                                      | Coefficient of variation; growth against the starting level, half-life of the gap                                                             | `betaConvergence`: a value of zero or below             |
| `ols`, `tPValue`                               | A line through points, a p-value                                                            | Least squares, Student's t                                                                                                                    | `ols`: fewer than 3 points, or `x` that does not change |
| `mean`, `sd`, `variance`, `quantile`, `change` | Basic measures                                                                              | Sample variance (n − 1); quantile by linear interpolation                                                                                     |                                                         |

`m` is the number of periods in a year: 12, 4 or 1.

## Before you show a result

- **Fill or refuse gaps first.** The functions see positions, not dates. A missing month moves every later month in the season, the forecast and the yearly change.
- **Compare changes, not levels.** Two series that both rise always correlate. Use `change` first.
- **Name a trend, a link or a lead only by its `p`**, not by its size. [RULES.md](RULES.md) says how, how often the answer is wrong, and where the rules are weak.
- **A forecast knows only the past of its series.**

## Change it

`npm ci && npm run check && npm test`. Four kinds of tests:

- `tests/methods.test.ts`: small cases with a known answer.
- `tests/reference.test.ts`: the same questions answered by SciPy and statsmodels, stored in `reference.json`. For a new method, add it to `tests/reference.py` and run that by hand.
- `tests/results.test.ts`: every result for 14 made-up series, stored in `results.json`. A change that alters a result names the series. When it is wanted, `npm run results`, and say in the table below what a reader will see differently.
- `tests/cases.test.ts`: the public cases in `cases/`, whose answers come from `cases/make.py`, the same rules in Python. A changed rule needs both programs, `RULES.md` and `python cases/make.py write`.

`npm run proof` measures how often the rules are wrong and rewrites the tables in `proof/`. It is no test: run it when a rule changes.

## Versions

| Version | Commit                                     | What changed                                                                                                                                                                                                                                                                                  |
| :------ | :----------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.0.0   | `c1577c5239bdfd521c32f6ee87af78081f1d92c7` | First shared version                                                                                                                                                                                                                                                                          |
| 2.0.0   | `19157f51767a12b94398340ef2e3669a29b8e2e4` | Trend and link are named far less often without reason. `p` of `trend`, `correlation` and `crossCorrelation` counts what neighbouring values share; a flat series has no trend and no season. Readers see "no clear trend" and "low confidence" more often. Pace, r, season and forecast stay |

**2.0.0 without the newer charts:** commit `9ac395ef7d386ca0833cab6c29c28e184e4dcbf6` holds these statistics with chart library 1.0.1, for a product that can't take charts 1.1.0 or later yet. It is part of the history of `main`, so it stays.

A new version gets a line here and a pull request in every repository that uses it. No tags: the reason stands in `safety/README.md`.
