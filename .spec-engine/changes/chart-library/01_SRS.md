# Chart library: requirements

What and why. A change to the framework itself (`LIFECYCLE.md`, Exception); `src/gates/` was not run. Sources: **Owner** = decision card "Approve moving the ten ready candidates into the lab?", answer "All ten, in the listed order", 29 Dec 2026. **BI** = zohelo-bi, `packages/visuals`, read at `main` on 29 Dec 2026. **ZC** = zohelo-bi, its approved issues CHART-001 to 016. **P** = proposed by the architect.

## 1. Purpose
A chart is hard to get right: scales, labels that do not collide, a phone, a screen reader, colours that everybody can tell apart. zohelo-bi solved this for 48 types and tested it. One shared version gives it to every product, and a repair reaches all of them.

## 2. Weak points
- **One product uses it today.** The gain comes with the second one. Until then the lab carries a version step that zohelo-bi did not have: a change goes to the lab first, then into the product by a pull request.
- The lists of samples and the outlines of the map are long and in one piece.
- The texts of the catalogue take their examples from Poland, and only Polish and English exist.

## 3. As it was, read and run on 29 Dec 2026
The survey named the library ready, with zohelo names and the map of Poland to take out. Checked:
- 48 types, 93 variants, 141 samples; 345 tests, all pass. It needs React and nothing else.
- zohelo was in it by names (`ZChart`), by three texts, by the colours, by two style classes of the design template of zohelo and by the word "Polska" in the scorecard. The map of Poland stood inside the drawing code, so no other map was possible.
- Six files were longer than the 500 lines of our rule; zohelo-bi has issues for them (CHART-001 and 006 to 010).
- zohelo (website) draws its own few charts at build time because a page may weigh 200 kB; its approved design compared the library and decided so. It stays that way. my-house, job-radar and zohelo-data have no charts that a search found; my-training could not be read; my-guitar is GPL and was not used.

## 4. Requirements
- **CHL-01 Nothing changes for readers** (Owner's limit through the coordinator). In zohelo-bi every chart shows and looks as before.
- **CHL-02 No product in it** (Owner). No names, texts, colours or classes of a product. A product sets its own words and colours.
- **CHL-03 A map is data** (P). Any set of regions can be drawn; a map chart without a map stops with a clear message.
- **CHL-04 Ready colours** (P). A product without a design system gets a set that passes a check for colour blindness and contrast, light and dark.
- **CHL-05 Fixed version** (Owner). A repository names the commit.
- **CHL-06 A change is seen** (P). A test names every sample whose drawing, table, legend or value at the pointer changed.
- **CHL-07 Files under 500 lines** (ZC), except samples and outlines.
- **CHL-08 A page carries only what it uses** (BI). Samples and maps are separate entries.
- **CHL-09 Readable everywhere** (BI, CHART-011; since 1.1.0). No label is cut, covered or under 11 pixels at 360, 768 and 1440 pixels, and coloured lines differ by shape too. Here looks may change, against CHL-01.
- **CHL-10 One page, one colour for a thing** (BI, CHART-012; since 1.1.0).
- **CHL-11 One unit on one scale** (BI, CHART-005; since 1.1.0). What is not drawn is named.
- **CHL-12 One level down** (BI, CHART-016; since 1.2.0). A mark offers the steps that the page gives, by click, touch and keyboard. The page owns the next level and the way back.

## 5. Research
| Id | Finding | Source | Read |
| :--- | :--- | :--- | :--- |
| R-1 | The repository of the outlines names the MIT licence and the state office of geodesy (GUGiK) as a source; it states no terms for the data itself | [polska-geojson](https://github.com/ppatrzyk/polska-geojson) | 29 Dec 2026, copy of 22 Oct |
| R-2 | "Free data" of the state register of borders is the word of zohelo-bi in its file of outlines | BI, `polandMap.ts` | 29 Dec 2026; not checked at the office |

No second session tried to disprove the findings.
