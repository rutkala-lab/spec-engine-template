# Chart library: plan of the next versions

From the approved chart issues of zohelo-bi. Building starts when zohelo has corrected them after the switch ([pull request](https://github.com/zohelo/zohelo-bi/pull/695)). The issues hold the scenarios; this file holds only the order, what goes where, and what the lab found while planning.

First come versions that change nothing until a product asks for them, then those that change what readers see.

| Version | Issue | In the lab | Stays in zohelo-bi |
| :--- | :--- | :--- | :--- |
| 1.1.0 | [CHART-012](https://github.com/zohelo/zohelo-bi/issues/540) colours of the page | field `colours`, from series id to colour, for drawing, legend and values at the pointer | which colour belongs to whom |
| 1.1.0 | [CHART-002](https://github.com/zohelo/zohelo-bi/issues/415) shares filled, totals as circles | `mapKind`: decides from unit and way of adding up | the pages ask it |
| 1.2.0 | [CHART-014](https://github.com/zohelo/zohelo-bi/issues/618) borders of counties | program, terms of the source, 16 files in `charts/src/maps/` | nothing |
| 1.2.0 | [CHART-015](https://github.com/zohelo/zohelo-bi/issues/619) map of counties | from county to neighbour by keyboard | loading only the files a page needs |
| 1.3.0 | [CHART-016](https://github.com/zohelo/zohelo-bi/issues/620) one level down | field `down`, small menu | the steps, the way back |
| 2.0.0 | [CHART-003](https://github.com/zohelo/zohelo-bi/issues/416) at most eight lines | the choice of lines and the sentence under the chart | names of the lines always kept |
| 2.0.0 | [CHART-005](https://github.com/zohelo/zohelo-bi/issues/428) no mixed units | the guard | nothing |
| 2.0.0 | [CHART-011](https://github.com/zohelo/zohelo-bi/issues/539) readable at 360 pixels | the rule for labels, at least 11 pixels, dashes and shapes, the proof for all 48 types | its colours |

## Found while planning
- **CHART-002:** circles exist already as the type `symbol-map`. A second way (`circles: true` in the filled map) would do the same twice, so the plan takes only the decision and draws with `symbol-map`.
- **CHART-003:** "Poland, the EU" are words of one product. The library gets a field with the ids that are always kept.
- **CHART-005:** a series can already have its own `unit`; only the guard is missing.
- **CHART-011, colours:** the scenario wants 15 points of lightness between neighbouring series; today they have 9, 4, 8 and 7 (L* computed from `theme.css`). zohelo keeps the hues and darkens four of them: `#2468ba`, `#eb6834`, `#127653`, `#c48500`, `#c72360`. Computed here again: neighbours 15.7 to 16.5 apart, contrast at least 3.1 on white and on the dark ground. It holds for neighbours only. Orange and amber (series 2 and 4) become equally light and nearly the same for a colour-blind reader (distance 1.7, wanted 8). So the lab adds dashes and shapes, not as an extra but as part of 2.0.0.
- **theme.css** keeps its colours until then. Lines cross, so any two series can meet, not only neighbours; the decision needs the shapes in real charts.
- **CHART-014:** the terms of the state register are read first. When they do not allow the use, CHART-015 falls away too, as the issue says.
- **CHART-015:** a map is data since 1.0.0, so counties need no drawing code of their own.

Each version: record of all samples before and after, old build beside new build in a browser, a line in `charts/README.md`, a pull request in zohelo-bi.
