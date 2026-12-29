# Accessibility check

One shared check for every website of ours. A repository names a fixed commit of it and holds only its settings and its list of known faults. Why it is built this way: `.spec-engine/changes/accessibility-check/`.

It opens every listed page in a browser and refuses new faults, a page that did not load, and a known fault without a Bug.

| Rule | What it finds | Weight |
| :--- | :--- | :--- |
| the rules of [axe-core](https://github.com/dequelabs/axe-core) for WCAG 2.0, 2.1, 2.2, A and AA | contrast, names, size of targets, structure and more | as axe says |
| `focus-visible` | an element that takes focus and shows no sign of it, or is off the screen | serious |
| `focus-text-cursor` | a text field that shows focus only by its cursor | minor |
| `focus-not-obscured` | something, such as a fixed bar, that covers an element with focus | serious |
| `reflow` | what makes the page scroll sideways at 320 pixels | serious |
| `reflow-cut` | what sticks out at 320 pixels and is cut off | moderate |
| `control-boundary` | a field whose edge is weaker than 3:1 | moderate |

Serious and critical block, the rest is reported. **A green check does not mean that a page is accessible**: a script finds a part of the faults. Try the page with a keyboard and a screen reader too. Frames of other sites are not walked through with the keyboard, and a part of the page that changes by itself can hide a missing focus sign.

## Use it

Put the commit from the table of versions in place of `<commit>`. After the build of the site:

```yaml
- uses: rutkala-lab/spec-engine-template/accessibility@<commit> # v1.0.0 of the accessibility check
  with:
    config: scripts/a11y.config.mjs
```

It needs Node 22.12 or newer and brings its own browser and rules. Other inputs: `working-directory`, `origin` (a site that already runs), `report-name`. A product that starts its own server first, for example to keep keys away from the browser, takes the program instead:

```yaml
- id: a11y
  uses: rutkala-lab/spec-engine-template/accessibility@<commit> # v1.0.0 of the accessibility check
  with: {run: 'false'}
- run: ops/a11y.sh # ends with: node "$A11Y_CHECK" --config ops/a11y.config.mjs --origin http://localhost:8789
  env: {A11Y_CHECK: "${{ steps.a11y.outputs.program }}"}
```

By hand, from the folder of the product:

```sh
git clone https://github.com/rutkala-lab/spec-engine-template ../lab && git -C ../lab checkout <commit>
npm ci --prefix ../lab/accessibility && (cd ../lab/accessibility && npx playwright install chromium)
node ../lab/accessibility/check.mjs --config scripts/a11y.config.mjs
```

`--only <page>` checks one page (repeatable), `--origin <address>` a running site, `--report <file>` names the report, `--update-baseline` writes the list of known faults. `CHROMIUM_PATH` names another Chromium.

## Settings

`a11y.config.mjs` has one default export. A name that is not in this table is refused.

| Setting | Meaning |
| :--- | :--- |
| `root` | folder of the build |
| `spa` | an unknown address gets `index.html`; else the nearest `404.html` |
| `api`, `fixtures` | addresses that start with `api` get 503; `fixtures` answers an address from a file |
| `ignoreResponses` | starts of addresses that may fail |
| `pages` | list of `{ path, name, status, widths, open }`, or a function of what `setup` returned. `open` is a selector to click or a function of the page. `path` is the name when there is none |
| `ready`, `failText`, `failSelectors` | what must be visible (`main`), what must not be on the page; for all pages or one |
| `widths` | 1440 and 390 when not named |
| `setup({ page, context, origin })` | runs once, to sign in or make data; cookies, local storage and IndexedDB reach every page |
| `prepare(page, made)` | runs after each page has loaded |
| `init` | entries of local storage, for all pages or one |
| `context` | options of the browser context, or a function of the width; for all pages or one, such as `{ colorScheme: "dark" }` |
| `off` | rules that do not apply, each with its reason: `{ reflow: "a map" }`; for all pages or one |
| `blocking` | weights and names of rules that block: `["serious", "critical"]` |
| `tags` | groups of axe rules |
| `maxTabs`, `workers` | stops of the keyboard for a page (150), pages at a time (4) |

## Known faults

`a11y-baseline.json` stands beside the settings: `{ "known": [{ "page", "width", "rule", "impact", "bug", "targets" }] }`. An element that is not on the list blocks, also when its rule is. Every entry needs its Bug. Positions in a row do not count: a tenth card with the fault of the other nine is not new. What no longer fails is named in the summary; take it off the list.

## Versions

| Version | Commit | What changed |
| :--- | :--- | :--- |
| 1.0.0 | `c9905770d26ac8ff9dbdcf52e9f449af424c881c` | First shared version |

A new version gets a line here and a pull request in every repository that uses it. No tags: the reason stands in `safety/README.md`.
