# Scenario checks from written steps

A scenario check becomes a short list of steps: what is there, what a person does, what must appear. One program runs them in a real browser against the source files of the product. It is the "shared program" of `CHECK_GUIDE.md`, kind 2. Why it is built this way, and what it cannot do yet: `.spec-engine/changes/scenario-steps/`.

```js
export const PROVES = ["app/src/shelf.ts"];
import { check } from "@rutkala-lab/parts/steps";

await check([
  {
    case: 'S-SHELF-001-1 the list shows "Emma"',
    given: [{ start: "/" }, { see: "Shelf" }],
    then: [{ type: "Emma", into: "field Name" }, { press: "Add" }, { see: "Emma", in: "list" }],
  },
]);
```

- `case`: the number of the scenario, then words. Put the exact result of the example into them, because C-02 looks for it in the text of the check itself, not in a helper.
- `given`: what works **today**. When a step here fails, the check ends as broken (exit 2, no count), because "failed" would look like a feature that is not built yet. So a wrong button name in the set-up shows itself at once.
- `then`: what the issue adds. At least one step has to say what is there: `gone`, `not` and `lacks` alone also hold on an empty page, and such a check is refused.

Every case has its own page, storage and clock, and three run at a time. A step waits up to five seconds for what it expects, so there is no step for waiting. After pressing something, name what appears before you go on.

## Install in a product

The application needs Vite and, for `mount`, React. Beside the checks, `proof/package.json`:

```json
{ "private": true, "type": "module", "dependencies": {
  "@rutkala-lab/parts": "https://codeload.github.com/rutkala-lab/spec-engine-template/tar.gz/<commit>",
  "playwright": "1.66.1" } }
```

Then `npm install` in `proof/`, commit `proof/package-lock.json`, and let the install command of the product run `npm ci --prefix proof && (cd proof && npx playwright install --with-deps --only-shell chromium)`. The checks themselves use no network.

A check that lies outside `proof/` does not find the package. It imports a helper instead: `proof/worlds/steps.mjs` with `export { check } from "@rutkala-lab/parts/steps";`.

`proof/steps.config.mjs` holds the settings:

| Setting | Meaning |
| :--- | :--- |
| `app` | folder of the application, with its `index.html` and Vite settings |
| `root` | root of the product, `..` when not named |
| `start` | options every `start` has unless it says otherwise |
| `language` | function: from a language to what the application stores for it, `(l) => ({ "app.prefs": { locale: l } })` |

## Steps

**Begin**

| Step | Options | Meaning |
| :--- | :--- | :--- |
| `start: "/path#place"` | `screen`, `language`, `clock`, `stored`, `answers` | opens an address; only under `given`, the options only at the first one. `"blank"` is an empty page of the same address, to prepare storage. `screen`: `computer` (1440 x 900), `tablet` (1180 x 820, touch), `phone` (390 x 844, touch) or `[width, height]`. `clock`: 15 January 2026, 10:00 UTC unless named. `answers`: beginning of an outside address and what it answers; every other one is refused |
| `mount: "file.tsx Name"` | `with` | shows one component alone, with these properties |

**Do**

| Step | Options | Meaning |
| :--- | :--- | :--- |
| `press: element` | `at`, `with` | click, or a tap on a touch screen. `at: [10, "50%"]` is a place inside it, `with: "Shift"` a held key |
| `type: words` | `into` | takes the place of what stood in the field; without `into` it goes where the cursor is |
| `keys: "Control+k Enter"` | | keys one after another |
| `choose: words` | `in` | from a list |
| `reload: true` | | |

**Expect**

| Step | Options | Meaning |
| :--- | :--- | :--- |
| `see: words` | `in` | they can be read on the page |
| `gone: element` | | it is not there, on a page that shows something |
| `reach: element` | | each can be scrolled to by a person and lies free there |
| `visible: element` | | each is on the screen without scrolling and nothing covers it |

**Read and compare** with `is`, `not`, `has`, `lacks`, `matches` (a pattern), `min`, `max`; `keep: "name"` stores the value, and `"{name}"` stands for it later.

| Step | Gives |
| :--- | :--- |
| `text`, `texts`, `value`, `choices`, `count` | the text of one element, of all that fit, what a field holds, what a list offers, how many there are |
| `height`, `width`, `rows` | the lowest, the narrowest, in how many rows they stand |
| `attribute: name, of: element`; `stored: key`; `address: true` | |
| `call: "file.ts name"` | what a function of the product gives, `with: [its arguments]`; `throws: "words"` expects an error. It runs in the page, on the same modules as the application |
| `run: "node app/x.mjs a"` | what a program prints; `exit: 0` unless named. No shell |

**An element** is named as a person would: `Save` or `button Save`, `field Width`, `dialog Rename`, `text Saved`, also `@test-id` and `css .bar button`. ` >> ` goes inside, `nth 2` counts: `list Rooms >> button >> nth 2`. Exactly one has to fit for pressing and typing.

**Own steps of a product** are functions in `proof/worlds/*.ts`, called with `call` and shown with `mount`: a house of four walls, a saved project. They import the product's own files.

## Traps

- `count` counts elements. To compare a number that the page shows, use `text`.
- `given` proves the way to the new feature. Where the new thing is a list entry, let `given` find an entry that is there today with the same words for the element; then a wrong name cannot pass for a missing feature.
- The application runs as in production: no strict mode, `import.meta.env.DEV` is false.

## Versions

Raise a product by naming a newer commit in `proof/package.json`.

| Version | Commit | What is new |
| :--- | :--- | :--- |
| 1.0.0 | `adea31877c4131560a4d850f2cfbfd863741f945` | The first one |
