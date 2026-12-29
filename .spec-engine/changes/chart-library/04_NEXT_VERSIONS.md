# Chart library: plan of the next versions

From the approved chart issues of zohelo-bi, as corrected in [its backlog](https://github.com/zohelo/zohelo-bi/pull/697). The issues hold the scenarios; this file holds only the order, what goes where, and what the lab found.

| Version | Issue | In the lab | Stays in zohelo-bi |
| :--- | :--- | :--- | :--- |
| 1.1.0, built | [CHART-005](https://github.com/zohelo/zohelo-bi/issues/428) no mixed units | the guard and the sentence under the chart | nothing |
| 1.1.0, built | [CHART-011](https://github.com/zohelo/zohelo-bi/issues/539) readable at 360 pixels | the rule for labels, at least 11 pixels, point shapes, the proof for all 48 types | its colours |
| 1.1.0, built | [CHART-012](https://github.com/zohelo/zohelo-bi/issues/540) colours of the page | field `colours` | which colour belongs to whom |
| 1.2.0 | [CHART-014](https://github.com/zohelo/zohelo-bi/issues/618) borders of counties | program, terms of the source, 16 files in `charts/src/maps/` | nothing |
| 1.2.0 | [CHART-015](https://github.com/zohelo/zohelo-bi/issues/619) map of counties | from county to neighbour by keyboard | loading only the files a page needs |
| 1.3.0 | [CHART-016](https://github.com/zohelo/zohelo-bi/issues/620) one level down | field `down`, small menu | the steps, the way back |

[CHART-002](https://github.com/zohelo/zohelo-bi/issues/415) (which map fits a figure) and [CHART-003](https://github.com/zohelo/zohelo-bi/issues/416) (which lines are always kept) stay in zohelo-bi until a second product needs them.

## Decided for 1.1.0
- **Shapes, not dashes.** The issue asks for five different pairs of dash and point shape. A dashed line already means forecast, trend or reference here, so a dashed series would read as a forecast. Five shapes on solid lines are five different pairs.
- **A few shapes along a line,** about one every 80 pixels and always one at the end. Neighbours take turns, so that they do not cover each other. One coloured line among grey ones has none: nothing to tell apart.
- **Existing charts look different,** and the reason is the rule of CHART-011. In the portal of zohelo-bi, 801 drawings with example data at 360, 768 and 1440 pixels had 214 labels cut or covered with 1.0.1 and none with 1.1.0.
- **Widths of letters are measured** from the typeface Inter. The estimate before was a few per cent too small for long names; that cut most of the labels.
- **Colours by id** hold the point shape too: it follows the place in the list, so any colour works, not only the names of theme.css.

## Colours of zohelo
Its choice `#1359c3`, `#db5d42`, `#04573f`, `#d57f00`, `#bb358d`, computed here again: neighbours at least 15.4 points of lightness apart, contrast on white at least 3.06, closest pair for colour-blind readers 23.3 (CIELAB). That holds on white. On a dark ground (`#191919`) the first and third reach only 2.7 and 2.0, so a dark design needs a set of its own. By the stricter OKLab measure orange and amber stay close (5.6, wanted 8); the shapes carry that pair. `theme.css` keeps its own colours, which have a dark set.

## Found while planning
- **CHART-014:** the terms of the state register are read first. When they do not allow the use, CHART-015 falls away too, as the issue says.
- **CHART-015:** a map is data since 1.0.0, so counties need no drawing code of their own.

Each version: every sample beside the version before, old build beside new build in a browser, the weight of each page, a line in `charts/README.md`, a pull request in zohelo-bi.
