# Rules for trend, growth, links and forecasts

For every product that says "rises", "falls", "these two move together" or "next year about", in any language. A program that follows these rules and passes the cases gives the same answers as `stats/src`. Rules version 3.1.0; name the commit of this repository that you follow.

`n`: how many values. `m`: periods in a year (12, 4 or 1). Places count from 0. `p`: the chance of a result at least this clear when nothing is there.

## 1. A series that never changes

A series is **flat** when its largest minus its smallest value is at most `1e-10 ×` the larger of their two absolute values. A flat series has no trend (`p` = 1, `r2` = 0, slope 0) and no link (no answer).

Its season has strength 0. The same holds when the swings around the moving average have a standard deviation (n − 1) of at most `1e-10 ×` the largest absolute value of the series.

## 2. Trend and growth

A period without a value stays empty and keeps its place; n counts the values, and every sum below runs over them.

**Growth has one rule.** The season is taken out, because a series that ends in its high season would otherwise seem to grow.

1. A level (an amount, not a rate) whose values are all above 0 is first put on a natural logarithm. Everything else stays as it is.
2. Table X: the place, a column of ones and, when `m > 1` and `n ≥ 2m`, a column for each place in the season that has a value, but the last (1 there, else 0).
3. Least squares on X. `slope` is the coefficient of the place.
4. On logarithms growth is a rate: `exp(slope) − 1` a period, `exp(slope × m) − 1` a year. Else it is in the units of the series: `slope` a period, `slope × m` a year.

Say it a year. A product that says it a month takes the figure for a period from the same rule; it never divides a yearly rate by 12. The average rate between two single values (`yearlyRate`) is another question: it knows nothing of the years in between, so never call it the trend.

**Is there a direction?** Neighbouring values resemble each other, so the usual test is far too sure. On the same values (logarithms, where used):

1. Table X as above, `k` columns. With `n < k + 3`, stop: p = 1.
2. Least squares on X; residuals e. `seen = Σ e(t)·e(t−1) / Σ e(t−1)²` over the places t where t − 1 has a value too. When no residual is above `1e-10 ×` the largest absolute value, seen = 1.
3. `likely = (n × seen + 2) / (n − 4)`, kept between −0.99 and 1. This corrects a known bias.
4. `upper = likely + 2 × √((1 − likely²) / n)`.
5. The **carry-over** c is 1 when `n < 15` or `upper > 1 − (1 + 12/n) / √n`, else `upper`.
6. **c < 1:** let g be the periods since the value before (1 without gaps). Replace each row of X and each value by itself minus `c^g` times the one before, divided by `√((1 − c^(2g)) / (1 − c²))`; multiply the first row and value by `√(1 − c²)`. Least squares; the usual error of the slope; n − k degrees of freedom.
7. **c = 1:** take differences from the row before, divided by √g, drop the first row and the column of ones. Least squares; residuals u, N = n − 1 of them. Multiply the squared error of the slope by the larger of 1 and `1 + 2 Σ (1 − j/(L + 1)) × Σ u(t)·u(t−j) / Σ u²`, j from 1 to L, where L is the smallest whole number with L³ ≥ N. N − k + 1 degrees of freedom.
8. p from Student's t, both sides. When this slope and the slope of the pace have opposite signs, p = 1.

**What to say.** p below 0.05: the direction and the pace. Otherwise: "no direction can be told", never "it stays the same".

Sources: Prais and Winsten 1954 (step 6), Newey and West 1987 (step 7), Kendall 1954 (step 3). Switching to 1 near 1 follows the idea of Perron and Yabu 2009; the limits in steps 4 and 5 are ours, chosen by trial. The papers were not opened again for this text.

## 3. Link between two series

1. Compare changes against a year ago, never levels. The numbers alone don't show what a series is, so whoever calls says it:
   - **level**, an amount: the change in per cent;
   - **rate**, a share, a rate or an amount that can be below zero: the difference;
   - **change**, already a change against a year ago, such as inflation or GDP growth: as it is. Changing it once more moves its peaks and can turn "together" into "a year later, the other way round". A change against the period before is first put together over a year.
2. Keep every period in its place; one without a value stays empty. A **pair** is a place where both have a value; n pairs. Fewer than 4, or one side flat: no answer.
3. r: Pearson's correlation of the pairs. a and b: distances from the mean over the pairs.
4. For every shift k from 1 to the last place: over the places i where i and i + k both hold a pair, `ra = Σ a(i)·a(i+k) / Σ a²`, `rb` the same, and w = the number of such places / n.
5. `share = 1 + 2 Σ w × ra × rb`. **Independent pairs** = n / share when share is above 1, else n (Bartlett's correction).
6. p from Student's t with `r × √((independent − 2) / (1 − r²))` and independent − 2 degrees of freedom, which need not be whole. With 2 or fewer independent pairs, p = 1.

**What to say.** Name a link only when p is below 0.05, however large r is. Otherwise: "no link can be told".

**Which one leads.** Work out the correlation at every shift and take the one with the largest |r|. Name a leader only when its p times the number of shifts is below 0.05 and it stands on at least 15 pairs. From fewer pairs even a strong lead is rarely found, so among many tried pairs most leaders named there would be chance.

**Many pairs at once.** About 1 to 2 of 100 pairs without a link still name a leader, and 5 name a link. One pair that a reader chose may be shown; a list of the links found among hundreds may not.

## 4. Forecast

h: how many periods ahead. Fewer than two whole years, or 8 values of a yearly series: no answer. No empty periods.

**Same as a year ago.** The value of the same place in the last season (m = 1: the last value). `sigma` is the root of the mean of `(y(t) − y(t − m))²`. Its uncertainty at step k is `sigma × √(⌊(k − 1) / m⌋ + 1)`.

**Smoothing** (Holt, Holt-Winters, additive, damped), from 2m + 2 values on (m = 1: 6):

1. Start for m > 1: `first` and `second` are the means of the first and second year, `slope = (second − first) / m`, `line(i) = first + slope × (i − (m − 1) / 2)`, `season(i) = y(i) − line(i)`, `level = line(m − 1)`; begin at place m. For m = 1: level y(0), slope y(1) − y(0), no season; begin at place 1.
2. For each value: `e = y − (level + φ·slope + season)`; then `level = level + φ·slope + α·e`, `slope = φ·slope + α·β·e`, and the season of this place `+ γ·e`.
3. Try α 0.1 to 0.9 by 0.1, β 0.01, 0.05, 0.1, 0.2, 0.4, γ 0.05, 0.1, 0.2, 0.4 (m = 1: none), φ 0.85, 0.95, 1, in this order, φ changing fastest. Keep the first with the smallest Σ e².
4. `D(k) = φ + φ² + … + φ^k`. Step k: `level + D(k)·slope + season`. `sigma = √(Σ e² / max(1, number of e − 3))`. Its uncertainty at step k is `sigma × √(1 + Σ c(j)²)`, j from 1 to k − 1, with `c(j) = α·(1 + β·D(j))`, plus γ where j is a multiple of m.

**Which of the two.** `room = n − max(2m + 2, 6)`, `H = min(h, room)`. For up to 8 end points (the last H values left out, then H + 1, and so on, `min(8, room − H + 1)` of them) both methods forecast H steps. Smoothing is used only when its mean absolute error is smaller; with no room, never.

**The range.** Multiply the uncertainty by `1 + (0.7m + 2) / n × max(0, c)²`, c being the carry-over of section 2, worked out on the values as they are. The past of a short series shows too little of how far a series that carries over can wander. The 80% range is the forecast ± 1.2816 × uncertainty.

**Limits.** Whoever calls may say what the values can't pass: at least 0 for an amount, at most 100 for a share in per cent. Forecast, both ends of the range and the test forecasts are then cut there; the uncertainty stays. A limit that the series itself has passed is ignored.

**Before and after a date.** Forecast from the values before the date, at least three whole years, and compare at least 3 values after it.

Sources: Holt 1957, Winters 1960, Gardner and McKenzie 1985 (damped slope). The factor for the range is ours, found by trial and measured on other made-up series than those it was chosen on.

## 5. Cases

| File                                   | What it holds                                                                                                                                                                                            |
| :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cases/cases.json`                     | Input and answer for growth and trend, season strength, series made ready to compare (`comparable`), link, shifts with the leader (`leads`) and forecast. `null`: a period without a value, or no answer |
| `cases/unrelated-monthly.csv`          | 400 walks of 120 months, one a line. Lines 1 and 2 are the first pair, and so on: 200 pairs that have nothing to do with each other                                                                      |
| `cases/unrelated-monthly.expected.csv` | For each pair, the link of the differences against 12 months before, and p without the rule                                                                                                              |

Equal means: within one part in a million, or 1e-9 near zero. `cases/make.py` is the same set of rules in Python, written with SciPy and statsmodels; it may be copied.

## 6. How good the rules are

2,000 made-up series or pairs for each number; all tables are in `proof/`, made by `npm run proof`. A number can be off by about 1 by chance.

- **No trend there, 36 to 240 months, carry-over 0 to 1:** a direction is named in at most 5.5% (24 quarters 6.1%, 15 years 6.3%). The rule of 1.0.0 did so in 64 to 67% at carry-over 0.9 and 80 to 92% for random walks.
- **No link there, same range:** at most 6.2%.
- **The 80% range of a forecast** holds 79 to 92% of later values, for 24 to 120 months, 24 and 48 quarters and 10 to 25 years, for a carry-over of 0 to 1, with and without a season (500 series for each number, so it can be off by 2 or 3). In 2.0.0 it held 70 to 87%.
- **Before and after**, when nothing happened, "more than half of the values lie outside on one side" is still true at about 1 in 8 dates for monthly and quarterly series and at 1 in 4 for yearly ones. This is zohelo's measurement on its published series, at dates chosen at random (29 Dec 2026). 12 values after the date were no better than 3. Our made-up series gave 6 to 20% with 3 months and 0 to 11% with 12; the second figure was too good, because their growth does not go on by itself as real growth does. So tell readers how often it happens by chance, and give no answer for yearly series.
- **A real trend is still found.** A walk that drifts by 0.4 of its usual step: 58% at 36 months, 82% at 60, 99% at 120. A line of six spreads: 98% at 36 months.
- **A real link is still found.** r = 0.7 between two walks: 47% at 36 months, 58% at 60, 88% at 120. r = 0.9: 89% at 36.

**Where they are weak:**

- A slow line in values that carry over by 0.8 is mostly missed under 240 months (7 to 10% at 36 to 60 months, 34% at 120). Such a series looks like a walk; no test can tell them apart in so short a time.
- A random walk seen through strong noise (two steps wide) is still called a trend too often: 19% at 36 months, 48% at 120. With noise of half a step: at most 6%.
- Growth that carries over by half from month to month: 8 to 12% false, in 15 years 20%.
- On zohelo's 837 published series the 80% range held about 90% of the monthly and quarterly values and 73% of the yearly ones (zohelo's measurement, 29 Dec 2026). The yearly range is too narrow; until it is repaired, call it "7 cases out of 10".
- The 80% range holds only 74 to 84% where growth goes on by itself: a walk that drifts, or one whose steps carry over by half.
- A series that breaks (a new definition, a crisis) is not covered.
