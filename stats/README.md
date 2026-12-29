# Statistics

Trend, season, forecast, correlation and convergence for time series and regions. Pure functions on arrays of numbers: no dates, no screens, no packages, no AI. A repository names a fixed commit of this folder. Why it is built this way: `.spec-engine/changes/statistics/`.

## Use it

The product needs a bundler or a runtime that reads TypeScript, such as Vite or bun:

```sh
bun add "@rutkala-lab/parts@github:rutkala-lab/spec-engine-template#<commit>"
```

Charts and statistics are one package. A product that wants each at its own commit names it twice, as `"@rutkala-lab/charts"` and `"@rutkala-lab/stats"` with two commits, and imports from `@rutkala-lab/stats/stats` (tried with bun 1.4.5; npm installs it too).

```ts
import { forecast, trend } from "@rutkala-lab/parts/stats";

const t = trend(wages, 12, true); // 12 periods in a year; true: a level, so growth in per cent
t?.perYear; // 0.062 = 6.2% a year
const f = forecast(wages, 12, 12); // twelve months ahead
f?.forecast.mean; // the values; f.forecast.sd is their uncertainty, 1.2816 × sd on both sides holds 80%
```

| Function                                                                    | What it answers                                                                                                                     | Method                                                                                                                                                    | Gives null when                                          |
| :-------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------- |
| `trend(y, m, asLevel)`                                                      | Growth a period and a year; `p`: how sure the direction is; `carryOver`                                                             | Least squares with the season taken out, positive levels on a log scale; [RULES.md](RULES.md), section 2. `null` in `y` is a period without a value       | fewer than 3 values                                      |
| `direction(y, m)`                                                           | Only the slope, its `p` and `carryOver`                                                                                             | The same rule, on the values as they are                                                                                                                  |                                                          |
| `flat(xs)`                                                                  | Does the series ever change                                                                                                         | Largest and smallest value                                                                                                                                |                                                          |
| `stl(y, m)`                                                                 | The same, for a series with odd values; `weights`: how much each value counted                                                      | STL in its robust form, begun with weights from medians, the season as a mean of the years near by                                                        | fewer than three whole years                             |
| `decompose(y, m)`                                                           | Season, trend, the series without the season                                                                                        | Classical additive decomposition                                                                                                                          | fewer than two whole years                               |
| `forecast(y, m, h, limits)`                                                 | The next `h` periods, their uncertainty, the past error                                                                             | Damped exponential smoothing against "the same as a year ago"; the smoothing is used only when it was better on the past; [RULES.md](RULES.md), section 4 | fewer than two years, or 8 values of a yearly series     |
| `beforeAfter(y, m, at, limits)`                                             | What happened from place `at` on, against the forecast from before: `expected`, `low`, `high` (80%), `difference`, `above`, `below` | The same forecast                                                                                                                                         | under 3 whole years (yearly: 8) before or 3 values after |
| `comparable(y, m, kind)`                                                    | A series made ready for `correlation`; `kind`: "level", "rate" or "change" (already a change against a year ago)                    | [RULES.md](RULES.md), section 3                                                                                                                           |                                                          |
| `correlation(a, b)`, `crossCorrelation`                                     | Do two series move together, which one is first; `independent`: how many pairs really count                                         | Pearson, with Bartlett's correction, on the values and on their steps (`steps`): [RULES.md](RULES.md), section 3                                          | fewer than 4 pairs, or a series that does not change     |
| `dispersion(panel)`, `betaConvergence`                                      | Do regions grow closer                                                                                                              | Coefficient of variation; growth against the starting level, half-life of the gap                                                                         | `betaConvergence`: a value of zero or below              |
| `constantPrices(values, index, base)`                                       | Values at the prices of the period at place `base`                                                                                  | value × index(base) / index                                                                                                                               | for a place where either is missing                      |
| `changeParts(parts, total, tolerance)`                                      | What the change of a total is made of; `{ share }` when the parts miss the total by more than 0.5%                                  | Differences of pairs of first and last value                                                                                                              | no parts, or a total of 0                                |
| `similar(units, chosen)`                                                    | The most alike regions, nearest first, and those left out for a gap                                                                 | Root mean squared difference of standard values                                                                                                           | under 3 indicators, or a gap in the chosen row           |
| `gini(values, weights)`                                                     | How unequal, 0 to 1                                                                                                                 | Area under the Lorenz curve                                                                                                                               | a value below zero, or nothing to share out              |
| `scenario(last, rate, years, kind)`, `yearlyRate(first, last, years, kind)` | A value carried on by an assumed rate; the rate between two values. `kind`: "rate" or "points"                                      | Compound growth, or a sum                                                                                                                                 | `yearlyRate`: a rate from or to zero or less             |
| `ols`, `tPValue`                                                            | A line through points, a p-value                                                                                                    | Least squares, Student's t                                                                                                                                | `ols`: fewer than 3 points, or `x` that does not change  |
| `mean`, `sd`, `variance`, `quantile`, `change`                              | Basic measures                                                                                                                      | Sample variance (n − 1); quantile by linear interpolation                                                                                                 |                                                          |

`m` is the number of periods in a year: 12, 4 or 1.

## Before you show a result

- **Fill or refuse gaps first**, except for `trend` and `correlation`, which take `null`. The functions see positions, not dates. A missing month moves every later month in the season, the forecast and the yearly change.
- **Compare changes, not levels, and never the change of a change.** Two series that both rise always correlate. Use `comparable` first and say what the series is; inflation and GDP growth are "change".
- **Name a trend, a link or a lead only by its `p`**, not by its size. [RULES.md](RULES.md) says how, how often the answer is wrong, and where the rules are weak.
- **Say what the values can't pass**: `{ min: 0 }` for an amount, `{ min: 0, max: 100 }` for a share. The numbers alone don't show it. Take `low` and `high` from the answer.
- **A forecast knows only the past of its series.**

## Change it

`npm ci && npm run check && npm test`. Four kinds of tests:

- `tests/methods.test.ts`, `tests/measures.test.ts`: small cases with a known answer.
- `tests/reference.test.ts`: the same questions answered by SciPy and statsmodels, stored in `reference.json`. For a new method, add it to `tests/reference.py` and run that by hand.
- `tests/results.test.ts`: every result for 14 made-up series, stored in `results.json`. A change that alters a result names the series. When it is wanted, `npm run results`, and say in the table below what a reader will see differently.
- `tests/cases.test.ts`: the public cases in `cases/`, whose answers come from `cases/make.py`, the same rules in Python. A changed rule needs both programs, `RULES.md` and `python cases/make.py write`.

`npm run proof` measures how often the rules are wrong and rewrites the tables in `proof/`. It is no test: run it when a rule changes. `bun proof/real.ts series.json` tests the ranges on real series, prints only shares and counts, and says at its top what the file holds.

## Versions

| Version | Commit                                     | What changed                                                                                                                                                                                                                                                                                                                                                                                                                        |
| :------ | :----------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.0.0   | `c1577c5239bdfd521c32f6ee87af78081f1d92c7` | First shared version                                                                                                                                                                                                                                                                                                                                                                                                                |
| 2.0.0   | `19157f51767a12b94398340ef2e3669a29b8e2e4` | Trend and link are named far less often without reason. `p` of `trend`, `correlation` and `crossCorrelation` counts what neighbouring values share; a flat series has no trend and no season. Readers see "no clear trend" and "low confidence" more often. Pace, r, season and forecast stay                                                                                                                                       |
| 3.0.0   | `846c89a8c365a151f07ae95a578b30af32b58b58` | **Forecast:** a growing series with a season no longer starts too low, and the 80% range of a short series is wider, so that it holds what it says. **Growth:** the season is taken out first, so the pace of a series that does not end with a whole year changes; periods without a value keep their place. New: `stl`, `beforeAfter`, `comparable`, `constantPrices`, `changeParts`, `similar`, `gini`, `scenario`, `yearlyRate` |
| 3.1.0   | `df60887f2c644261a4f4085bd28804da33ac23a3` | New: `limits` for `forecast` and `beforeAfter`, so that a range no longer goes below zero or above 100%; `low` and `high` in the answer of `forecast`. Without limits every figure stays                                                                                                                                                                                                                                            |
| 3.2.0   | `18b02caf01000a2de7262806e4e06ee24865c22f` | **Links:** two amounts that only both grow, slow down or fall are no longer named a link; `p` of `correlation` and `crossCorrelation` also asks for a link between their steps, which stand in `steps`. Readers see fewer links, and few in under 25 yearly values; r stays. **Forecast with limits:** where the whole range lay beyond a limit, "same as a year ago" takes the place of "0, from 0 to 0"                           |

**Without the newer charts**, for a product that can't take charts 1.1.0 or later yet, the same statistics stand beside chart library 1.0.1 in these commits. All are part of the history of `main`, so they stay:

- 3.2.0: `2b2011586a4b9afdaa21b690c8b91471efe42f72`
- 3.0.0: `69a4424db4dc780b78512387a1a1c70400cc67dd`
- 2.0.0: `9ac395ef7d386ca0833cab6c29c28e184e4dcbf6`

A new version gets a line here and a pull request in every repository that uses it. No tags: the reason stands in `safety/README.md`.
