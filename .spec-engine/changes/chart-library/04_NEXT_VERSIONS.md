# Chart library: plan of the next versions

From the approved chart issues of zohelo-bi, as corrected in [its backlog](https://github.com/zohelo/zohelo-bi/pull/697). The issues hold the scenarios; this file holds only the order, what goes where, and what the lab found.

| Version | Issue | In the lab | Stays in zohelo-bi |
| :--- | :--- | :--- | :--- |
| 1.1.0, built | [CHART-005](https://github.com/zohelo/zohelo-bi/issues/428) no mixed units | the guard and the sentence under the chart | nothing |
| 1.1.0, built | [CHART-011](https://github.com/zohelo/zohelo-bi/issues/539) readable at 360 pixels | the rule for labels, at least 11 pixels, point shapes, the proof for all 48 types | its colours |
| 1.1.0, built | [CHART-012](https://github.com/zohelo/zohelo-bi/issues/540) colours of the page | field `colours` | which colour belongs to whom |
| 1.2.0, built | [CHART-016](https://github.com/zohelo/zohelo-bi/issues/620) one level down | field `down`, small menu | the steps, the way back |
| 1.2.1, built | [CHART-011](https://github.com/zohelo/zohelo-bi/issues/539), repairs | text colours, more shapes in narrow charts, line ends | its text colours |
| 1.2.2, built | repairs found by zohelo | darker ends of the diverging scale, lighter circles, longer names, a test in three browsers | its own red |
| 1.3.0 | [CHART-014](https://github.com/zohelo/zohelo-bi/issues/618) borders of counties | program, source and its terms, 16 files in `charts/src/maps/` | nothing |

[CHART-015](https://github.com/zohelo/zohelo-bi/issues/619) (map of counties) stays in zohelo-bi: it joins the files of CHART-014 into one map, and the library draws any map since 1.0.0.

[CHART-002](https://github.com/zohelo/zohelo-bi/issues/415) (which map fits a figure) and [CHART-003](https://github.com/zohelo/zohelo-bi/issues/416) (which lines are always kept) stay in zohelo-bi until a second product needs them.

## Decided for 1.1.0
- **Shapes, not dashes.** The issue asks for five different pairs of dash and point shape. A dashed line already means forecast, trend or reference here, so a dashed series would read as a forecast. Five shapes on solid lines are five different pairs.
- **A few shapes along a line,** about one every 80 pixels and one at the end (narrow charts and line ends: see 1.2.1). Neighbours take turns, so that they do not cover each other. One coloured line among grey ones has none: nothing to tell apart.
- **Existing charts look different,** and the reason is the rule of CHART-011. In the portal of zohelo-bi, 801 drawings with example data at 360, 768 and 1440 pixels had 214 labels cut or covered with 1.0.1 and none with 1.1.0.
- **Widths of letters are measured** from the typeface Inter. The estimate before was a few per cent too small for long names; that cut most of the labels.
- **Colours by id** hold the point shape too: it follows the place in the list, so any colour works, not only the names of theme.css.

## Decided for 1.2.0
- **Always a menu, also with one step.** A click that leaves the page at once would surprise readers who only want the value, above all on a phone.
- **The menu stands under the values** that the mark shows anyway, so the reader sees what the step starts from. Each step is 44 pixels high.
- **The mark says what it stands for** (`x`, `series`), checked for all 141 samples. Computed marks say nothing and offer nothing.
- **The limit for the weight of all charts went from 50 to 52 kB:** the menu costs about 1 kB.

## Decided for 1.2.1
zohelo tried 1.1.0 with its new colours and found three faults. Our check of 801 drawings missed them because it looked only at labels against labels, with the old colours, at 360 pixels and wider.
- **A text colour for each series colour.** On zohelo's colours: white on 1, 3 and 5 (6.5, 8.6 and 5.2 to 1), ink `#111827` on 2 and 4 (4.8 and 5.8). All five reach 4.5.
- **The distance between shapes follows the plot:** a fifth of its width, from 36 to 80 pixels. Each of five crossing lines has at least three.
- **Shapes make room.** Where a shape would cover another one or a label, the line shows it at its next free point before that. The end of a line is no longer sure to have one.
- **Found on the way, repaired too:** the name of a reference line was hidden behind columns, and the values in the circles of a map had 2.8 to 1.

## Decided for 1.2.2
zohelo tried 1.2.1 on its live pages and reported three small things.
- **White on the red of the diverging scale had 4.46 to 1.** Now 4.63. The blue end (4.42) and `--seq-2` of the dark set (4.28) had the same fault and are repaired too: 4.67 and 4.60.
- **Dark text on a blue circle of the map** had 4.7 to 1 at best. The circles are a little lighter: 5.1, and the circle itself keeps 3.1 to 1 against the land.
- **Long names at line ends were cut a letter or more earlier than with 1.0.1,** because 1.1.0 measures letters correctly and they need more room than the old estimate gave. In a narrow chart they may take 40% of the width, not 36%.
- **Three browsers.** All samples run in Chromium, Firefox and WebKit on GitHub for every pull request. WebKit is the engine of Safari, not Safari on a phone.

## Colours of zohelo
Its choice `#1359c3`, `#db5d42`, `#04573f`, `#d57f00`, `#bb358d`, computed here again: neighbours at least 15.4 points of lightness apart, contrast on white at least 3.06, closest pair for colour-blind readers 23.3 (CIELAB). That holds on white. On a dark ground (`#191919`) the first and third reach only 2.7 and 2.0, so a dark design needs a set of its own. By the stricter OKLab measure orange and amber stay close (5.6, wanted 8); the shapes carry that pair. `theme.css` keeps its own colours, which have a dark set.

## Found while planning
- **CHART-014:** the terms are read. GUGiK writes that the data of the register are free and for any use ([geoportal.gov.pl](https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/)); article 40c of the surveying law asks to name the source, so every file names it. zohelo-data holds the official file and hands over an extract.

Each version: every sample beside the version before, old build beside new build in a browser, the weight of each page, a line in `charts/README.md`, a pull request in zohelo-bi.
