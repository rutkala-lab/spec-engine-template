# Chart library

48 chart types as React components that draw SVG: lines, bars, parts of a whole, spread, maps, tables, scorecards, variances. Values at the pointer, the finger and the keyboard, a legend, the same data as a table, a phone layout, Polish and English. A repository names a fixed commit of this folder. Why it is built this way: `.spec-engine/changes/chart-library/`.

Look at all of them: `npm ci && npm run gallery`, then open `gallery.html` (light and dark).

## Use it

The product needs React 19 or newer and a bundler that reads TypeScript and CSS, such as Vite. With bun:

```sh
bun add "@rutkala-lab/parts@github:rutkala-lab/spec-engine-template#<commit>"
```

```tsx
import { Chart, Legend, legendItems, type ChartProps } from "@rutkala-lab/parts/charts";
import "@rutkala-lab/parts/charts/theme.css";

const p: ChartProps = {
  type: "line-highlight",
  lang: "en",
  unit: { symbol: "%", isRate: true, decimals: 1 },
  ariaLabel: "Unemployment fell from 5.1% to 2.9%.",
  series: [{ id: "PL", label: "Poland", role: "hero", points: [{ x: "2023", y: 5.1 }, { x: "2024", y: 3.4 }, { x: "2025", y: 2.9 }] }],
};

<div className="zc-legend"><Legend items={legendItems(p)} /></div>
<Chart {...p} />
```

| Import from `@rutkala-lab/parts` | What it holds                                                                                                                              |
| :------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `/charts`                        | `Chart`, `Legend`, `toTable` (rows for a table or a download), number formats, the catalogue of types and variants (`LIBRARY`, `VARIANTS`) |
| `/charts/samples`                | one documented example for each type and variant; load it only where you show them, the figures are examples                               |
| `/charts/maps/poland`            | `POLAND`, the 16 voivodeships                                                                                                              |
| `/charts/theme.css`              | ready colours and fonts, light and dark                                                                                                    |

All fields and what each type expects: `src/types.ts`. In Dependabot, ignore `@rutkala-lab/parts` for the package ecosystem, because versions are raised on purpose.

## Maps

`choropleth`, `tile-map` and `symbol-map` need the field `map`. A map is data: a name for one region, a box, and for each region a key, names, a place in the grid of tiles, an outline and a point for its label (`RegionMap` in `src/regions.ts`). `regionSeries(POLAND, { "PL-14": 3.6 }, "Unemployment")` turns values into a series. A map of another country is a new file in `src/maps/` or in the product.

## Colours

The charts use names (`--series-1`, `--seq-3`, `--ink`), never colours. Import `theme.css`, or define every name that stands in it yourself. Dark colours apply inside `data-theme="dark"`. Series take their colour by place, at most five, the rest is grey: after five, colours can't be told apart safely.

Where a chart has two or more coloured lines, each also has its own point shape, in the drawing, the legend and at the pointer, so that nobody needs the colour. A dashed line means a forecast, a trend or a reference, never a series.

A page with several charts gives all of them the same `colours`, for example `{ PL: "var(--series-1)", DE: "var(--series-2)", CZ: "var(--series-3)" }`, by series id or category key. Then the Czech line keeps its colour and shape on a chart without Germany. It applies where colour says who it is (lines, areas, stacked and grouped charts, parts of a whole, groups on a map); one highlighted item among grey ones stays in series colour 1.
Three of the light series colours have less than 3:1 contrast with white, so keep the labels, the legend or the table with them.

## Labels and units

One rule for every type: a name that does not fit is replaced by `short` (of the category or series), then cut with "…", then left out. The table and the values at the pointer keep the whole name. No text is smaller than 11 pixels. `tests/labels.test.ts` draws every sample at 360, 768 and 1440 pixels and fails on a label that is cut or covered.

A chart with one scale draws one unit: that of the chart, or of its first series. Series with another `unit` are named under the chart ("Not on this scale: average wage (zł)") and stand in the table with their unit. Scatter, tables, scorecards and circles on a map have a scale for each series and draw everything.

## One level down

`down` tells the chart which steps a mark offers. Click, touch and Enter on such a mark open a small menu; a chart without `down`, and a mark with an empty list, only show the value.

```tsx
<Chart {...p} down={(mark) => (mark.x === "2025" ? [{ label: "By quarter", go: (year) => open(year) }] : [])} />
```

`mark` holds what the mark stands for: `x` (period, category or region; `"from>to"` for a flow), `series` (a row or panel that is one series), or both. `go` gets `x`, or the series where there is no `x`. Computed marks, such as a total or "Other", have no steps. The page draws the next level and the way back, and gives the step a second way in (a link or the table) for readers who cannot use a drawing.

## Limits

- Text widths are computed for the typeface Inter. With another one, labels can be cut or sit a little too far apart.
- Two languages, `pl` and `en`. Descriptions of variants in the catalogue use Poland as the example.
- The aria-label is yours to write: one sentence with the finding.

## Weight

A page loads only what it uses: a number format 0.4 kB, the chart with all types 50 kB, compressed; React not counted. Two habits of the product keep it so. A file that passes on names of the library holds nothing else that a page may need alone, such as the outlines of a map. And its own package says `"sideEffects": ["*.css"]`. `tests/size.test.ts` keeps the limits.

## Change it

`npm run check && npm test`. `tests/drawings.json` holds a sum of every sample; a change that alters a drawing names the samples. When the change is wanted, `npm run drawings`, and say in the table what looks different.

## Versions

| Version | Commit                                     | What changed                                                                                                                                                                                                                                                                                                    |
| :------ | :----------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.0.0   | `46361b7eff518290262f6bc7dffd132adb91e699` | First shared version                                                                                                                                                                                                                                                                                            |
| 1.0.1   | `fc1120c0809ebe0090fa0d12a68855b7dabd3de6` | A page loads only what it uses. No drawing changed                                                                                                                                                                                                                                                              |
| 1.1.0   | `a9090e6569a06d43348a35c4d3f97bffed90b603` | New: `colours`, `short` for series, one unit on one scale. **Looks different:** coloured lines have point shapes; labels are measured exactly, so names that were cut or covered fit now and plots move by a few pixels; a name without room becomes its short name; on a phone whole names stay where they fit |
| 1.2.0   | named after the merge                      | New: `down`, one level down from a mark. No drawing changed. **Behaves differently:** a tap shows the value under the finger; before, it showed the last or first value unless the finger moved                                                                                                                 |

A new version gets a line here and a pull request in every repository that uses it. No tags: the reason stands in `safety/README.md`.
