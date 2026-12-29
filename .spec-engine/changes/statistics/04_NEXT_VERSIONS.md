# Statistics: plan of the next versions

The order is zohelo's, 29 Dec 2026, through the coordinator. The issues hold the scenarios; this file holds only the order and what goes where. The page, its texts and its proof stay in zohelo-bi. 2.0.0 (trend and links) is done.

**Next, 3.0.0: the forecast range and one rule for growth.** Both change what readers see, so zohelo compares first.
- The 80% range has to hold 80% of later values, also for series with a carry-over up to a random walk, measured as in `stats/proof/`.
- Growth has one rule for the portal (per cent a year) and zohelo-data (units a month), in words and with cases.

**With it, the methods zohelo asked for.** Each gives only numbers, and null when there is no answer.

| Method | Issue | Null when |
| :--- | :--- | :--- |
| `stl(y, m)`: season that one odd value does not upset, with the weight of each value | [ANALYS-006](https://github.com/zohelo/zohelo-bi/issues/633) | under 3 whole years |
| `constantPrices(values, index, base)` | [ANALYS-008](https://github.com/zohelo/zohelo-bi/issues/638) | a value is missing, for that place |
| `changeParts(parts, total, tolerance)`: what a change is made of, or the share that is missing | [ANALYS-009](https://github.com/zohelo/zohelo-bi/issues/639) | |
| `similar(units, chosen)`: the nearest regions and those left out | [ANALYS-010](https://github.com/zohelo/zohelo-bi/issues/640) | under 3 indicators |
| `gini(values, weights)` | [ANALYS-011](https://github.com/zohelo/zohelo-bi/issues/641) | a value below zero |
| `beforeAfter(y, m, at)`: the forecast from before against what happened; its 80% range is proven like that of the forecast | [ANALYS-012](https://github.com/zohelo/zohelo-bi/issues/642) | under 3 years before or 3 values after |
| `scenario(last, rate, years, kind)`, `yearlyRate(first, last, years, kind)` | [ANALYS-013](https://github.com/zohelo/zohelo-bi/issues/643) | |
