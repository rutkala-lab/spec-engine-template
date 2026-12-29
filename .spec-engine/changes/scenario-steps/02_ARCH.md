# Scenario checks from written steps: how

| Decision | Reason |
| :--- | :--- |
| A check is an `.mjs` file that calls `check([...])`, not a YAML file | The line starts a check with `node <path>`, so nothing changes there. Repeated steps can be a constant |
| `given` and `then` | A step that fails under `given` ends the check as broken. The line sends a check that did not run to its end to the architect, a failed case to the coder |
| Vite serves the source files, no build | A build takes 24 s in my-house. A function called by a step shares its modules with the running application |
| Production mode | React's strict mode starts everything twice in development. In my-house a page opened straight at an item then never loads, which no user sees |
| Prepared packages are kept in the temporary folder, under the hash of the lock file | The first check of a product prepares them, the others copy them |
| Playwright, with one browser for each check and one context for each case | Clock, refused requests, touch and names as a screen reader sees them are there already |
| `call` and `mount` in place of a step "run code" | Code in a step would bring the programs back. A product's own functions have a name and can be read alone |
| `reach` looks for a way to scroll before it scrolls | The browser scrolls hidden areas for a script, but not for a person |
| `gone` needs a page that shows something, for half a second | Before the first drawing everything is gone |

Files: `index.mjs` (cases, output, settings), `product.mjs` (server, browser, page), `verbs.mjs` (steps), `tests/` with a small product.

## Not there yet
Named by my-house for its other issues, 29 Dec 2026, from reading only. The wider sample starts here. When a third issue needs the same one, it goes in (`CHECK_GUIDE.md`, kind 3).

- focus: the ring is visible
- files: read a downloaded one, choose one for upload, keep one from loading
- take a feature of the browser away
- two tabs of one storage; before and after a change; drag, pen, two fingers; movement over time; pictures
- contrast: today a function of the product measures it
- a place in the drawing in millimetres: a function of the product gives the pixels, but `press` takes only fixed ones

There on purpose only as functions of a product: running code in the page.
Already there: a control is large enough (`height`, `width`) and not covered (`visible`, `reach`), a stored value (`stored`).
