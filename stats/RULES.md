# Rules for trend and links

For every product that says "rises", "falls" or "these two move together", in any language. A program that follows these rules and passes the cases gives the same answers as `stats/src`. Rules version 2.0.0; name the commit of this repository that you follow.

`n`: how many values. `m`: periods in a year (12, 4 or 1). Places count from 0. `p`: the chance of a result at least this clear when nothing is there.

## 1. A series that never changes

A series is **flat** when its largest minus its smallest value is at most `1e-10 ×` the larger of their two absolute values. A flat series has no trend (`p` = 1, `r2` = 0, slope 0) and no link (no answer).

Its season has strength 0. The same holds when the swings around the moving average have a standard deviation (n − 1) of at most `1e-10 ×` the largest absolute value of the series.

## 2. Trend

**Pace.** Least squares over the places 0 to n − 1. A level (not a rate) whose values are all above 0 is first put on a natural logarithm. A year is then `exp(slope × m) − 1`, else `slope × m`.

**Is there a direction?** Neighbouring values resemble each other, so the usual test is far too sure. On the same values (logarithms, where used):

1. Table X: the place, a column of ones and, when `m > 1` and `n ≥ 2m`, a column for each of the first m − 1 places in the season (1 there, else 0). `k` columns. With `n < k + 3`, stop: p = 1.
2. Least squares on X; residuals e. `seen = Σ e(t)·e(t−1) / Σ e(t−1)²`, t from 1.
3. `likely = (n × seen + 2) / (n − 4)`, kept between −0.99 and 1. This corrects a known bias.
4. `upper = likely + 2 × √((1 − likely²) / n)`.
5. The **carry-over** c is 1 when `n < 15` or `upper > 1 − (1 + 12/n) / √n`, else `upper`.
6. **c < 1:** replace each row of X and each value by itself minus c times the one before; multiply the first row and value by `√(1 − c²)`. Least squares; the usual error of the slope; n − k degrees of freedom.
7. **c = 1:** take differences from the row before, drop the first row and the column of ones. Least squares; residuals u, N = n − 1 of them. Multiply the squared error of the slope by the larger of 1 and `1 + 2 Σ (1 − j/(L + 1)) × Σ u(t)·u(t−j) / Σ u²`, j from 1 to L, where L is the smallest whole number with L³ ≥ N. N − k + 1 degrees of freedom.
8. p from Student's t, both sides. When this slope and the slope of the pace have opposite signs, p = 1.

**What to say.** p below 0.05: the direction and the pace. Otherwise: "no direction can be told", never "it stays the same".

Sources: Prais and Winsten 1954 (step 6), Newey and West 1987 (step 7), Kendall 1954 (step 3). Switching to 1 near 1 follows the idea of Perron and Yabu 2009; the limits in steps 4 and 5 are ours, chosen by trial. The papers were not opened again for this text.

## 3. Link between two series

1. Compare changes against a year ago (per cent for levels, difference for rates), never levels.
2. Keep every period in its place; one without a value stays empty. A **pair** is a place where both have a value; n pairs. Fewer than 4, or one side flat: no answer.
3. r: Pearson's correlation of the pairs. a and b: distances from the mean over the pairs.
4. For every shift k from 1 to the last place: over the places i where i and i + k both hold a pair, `ra = Σ a(i)·a(i+k) / Σ a²`, `rb` the same, and w = the number of such places / n.
5. `share = 1 + 2 Σ w × ra × rb`. **Independent pairs** = n / share when share is above 1, else n (Bartlett's correction).
6. p from Student's t with `r × √((independent − 2) / (1 − r²))` and independent − 2 degrees of freedom, which need not be whole. With 2 or fewer independent pairs, p = 1.

**What to say.** Name a link only when p is below 0.05, however large r is. Otherwise: "no link can be told".

**Which one leads.** Work out the correlation at every shift. Name the one with the largest |r| only when its p times the number of shifts is below 0.05.

## 4. Cases

| File                                   | What it holds                                                                                                                       |
| :------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| `cases/cases.json`                     | Input and answer for trend, season strength, link and shifts. `null`: a period without a value, or no answer                        |
| `cases/unrelated-monthly.csv`          | 400 walks of 120 months, one a line. Lines 1 and 2 are the first pair, and so on: 200 pairs that have nothing to do with each other |
| `cases/unrelated-monthly.expected.csv` | For each pair, the link of the differences against 12 months before, and p without the rule                                         |

Equal means: within one part in a million, or 1e-9 near zero. `cases/make.py` is the same set of rules in Python, written with SciPy and statsmodels; it may be copied.

## 5. How good the rules are

2,000 made-up series or pairs for each number; all tables are in `proof/`, made by `npm run proof`. A number can be off by about 1 by chance.

- **No trend there, 36 to 240 months, carry-over 0 to 1:** a direction is named in at most 5.5% (24 quarters 6.1%, 15 years 6.3%). The rule of 1.0.0 did so in 64 to 67% at carry-over 0.9 and 80 to 92% for random walks.
- **No link there, same range:** at most 6.2%.
- **A real trend is still found.** A walk that drifts by 0.4 of its usual step: 58% at 36 months, 82% at 60, 99% at 120. A line of six spreads: 98% at 36 months.
- **A real link is still found.** r = 0.7 between two walks: 47% at 36 months, 58% at 60, 88% at 120. r = 0.9: 89% at 36.

**Where they are weak:**

- A slow line in values that carry over by 0.8 is mostly missed under 240 months (7 to 10% at 36 to 60 months, 34% at 120). Such a series looks like a walk; no test can tell them apart in so short a time.
- A random walk seen through strong noise (two steps wide) is still called a trend too often: 19% at 36 months, 48% at 120. With noise of half a step: at most 6%.
- Growth that carries over by half from month to month: 8 to 12% false, in 15 years 20%.
- A series that breaks (a new definition, a crisis) is not covered.
