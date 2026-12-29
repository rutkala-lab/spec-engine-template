# Web page theme

One look and one page layout for our websites: colours, letters, distances, header, footer, sections, buttons, cards, lists, tables, print, and a logo in the common style. Plain CSS, no JavaScript, nothing from other addresses. The charts of `charts/` take their colours from the same list. Why it is built this way: `.spec-engine/changes/web-theme/`.

See it: `npm ci --prefix ../charts && npm ci && npm run sample`, then serve this folder and open `sample/start.html`, `start-dark.html`, `text.html`, `404.html`. The site in them is invented.

## Use it

With any bundler that reads CSS, such as Astro or Vite. The letters are copied into the build, so they come from the site's own address.

```sh
npm install "@rutkala-lab/parts@github:rutkala-lab/spec-engine-template#<commit>"
```

```css
@import "@rutkala-lab/parts/theme"; /* or only /theme/colours.css, /theme/fonts.css, /theme/page.css */
```

In Astro this is one line in a style file that the layout imports; no plugin is needed. With npm add `--legacy-peer-deps`, or npm also installs React for the charts.

A product with its own CSS can import `colours.css` alone and use the names. What it sets on `:root` wins. In Dependabot, ignore `@rutkala-lab/*`, because versions are raised on purpose. With the charts, leave out `charts/theme.css`.

## Layout

| Part | Class | Rule |
| :--- | :--- | :--- |
| Width | `w-wrap` | 1168 pixels of content; 16, 24, 32 pixels at the sides |
| Section | `w-section`, `--soft`, `--tint`, `--deep` | 40 to 72 pixels above and below. White, a quiet ground for figures, a tint for the one thing to do. `--deep` also needs `data-theme="dark"` |
| Columns | `w-row w-row--2`, `--3`, `--4`, `--main`, `--pairs` | `--main` is text with a side column, 764 to 340. One column on a phone, `--pairs` two |
| Things below each other | `w-stack`, `--wide` | 16 or 32 pixels apart |
| Header | `w-header`, `w-brand`, `w-nav`, `w-header__end`, `w-header__wide`, `w-menu` | logo, links, one button. Below 900 pixels a `details` menu that needs no script |
| Footer | `w-footer`, `w-links` | who runs the site, legal links |
| Start page | | question or claim as title with one lead and two buttons, side column; figures; what there is, in three columns; news; one closing section with one button |

## Parts

`w-skip` skip link, `w-hero` large title, `w-lead`, `w-quiet`, `w-prose` long text, `w-button` and `w-button--second`, `w-more` link that leads on, `w-card` (line above) and `w-card--box`, `w-figure` large number, `w-list` and `w-list--dated`, `w-news`, `w-facts` for `dl`, `w-table` inside `w-scroll`, `w-open` for `details`, `w-note`, `w-field`. `sample/build.mjs` has the HTML of each.

Dark: `data-theme="dark"` on `html` or on one section. It never switches by itself.

## Colours of charts

`--series-1` to `--series-5`, always in this order, with `--on-series-1` to `--on-series-5` for text on them. Each has 3 to 1 or more on all four grounds. For the usual and the three other ways of seeing colours, the nearest two are at least 11 apart (Oklab times 100), light and dark. This is a calculation, no reader has tried it. So a colour never stands alone: a name, a value or a shape is beside it, and areas that touch have a gap of 2 pixels.

## Logo

The common style is the name in small Newsreader letters with a short line under the first one, and an icon with that letter. A product with its own logo keeps it: any image or SVG goes into `w-brand`, 40 pixels high.

```sh
npm ci && node logo.mjs tidewater public/logo   # --ground --ink --line take colours like #2c6e76
```

It writes `logo.svg`, `logo-on-dark.svg`, `icon.svg` and `icon-square.svg` as outlines.

## Limits

- The accessibility check finds a part of the faults. Nobody has tried the sample with a screen reader yet.
- Tried in Chromium, Firefox and WebKit (the engine of Safari, not Safari itself), and in one small Astro site.
- Letters: a page loads up to three files, 139 kB together; Polish adds up to 137 kB. Drop a family by leaving out `fonts.css` and importing your own.

## Change it

`npm run check && npm test`, and `npm run sample` for the eyes. `npm run browsers -- chromium` opens the sample at four widths and tries letters, menu, skip link and print; with a folder and paths it does so for a built site. The tests hold contrast on every ground, chart colours that any reader can tell apart, and that `page.css` has no colour of its own. A new version gets its commit here and a pull request in every repository that uses it.

## Versions

| Version | Commit | What changed |
| :--- | :--- | :--- |
| 1.0.0 | named after the merge | First shared version |
