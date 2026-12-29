# Accessibility check: design

Requirements: `01_SRS.md`. How to use it: `accessibility/README.md`. All decisions are the architect's.

```mermaid
flowchart LR
  subgraph product
    P[settings and list of known faults]
    B[build or running site]
  end
  subgraph lab[spec-engine-template, accessibility/]
    A[action.yml] --> C[check.mjs]
    C --> S[scan.mjs: browser] --> X[axe-core] & O[rules.mjs: focus, small screen, edges]
    C --> K[baseline.mjs] --> R[report.mjs]
  end
  P -->|fixed commit| A
  B --> S
```

- **C-1 A folder in this repository**, like the safety set (its S-1): one place and one way of use. The survey proposed separate repositories so that a product made from this template gets no copy. That price is one unused folder.
- **C-2 An action at a fixed commit that brings its own rules and browser.** The versions stand in the lab's lock file, not in the products, so all products are judged alike and a new version of axe arrives by one pull request of the lab. A product no longer needs axe among its own packages.
- **C-3 Built on the zohelo runner.** Its settings, its list of known faults and its options keep working, so a swap changes a few lines of a workflow. What my-house and zohelo-bi add becomes rules and settings beside it.
- **C-4 axe-core and Playwright are taken, not built.** axe-core is MPL-2.0 and Playwright Apache-2.0; both are used unchanged, in tests only, and cost nothing. If axe disappears, the own rules and the list of known faults stay. pa11y-ci and similar programs were not compared in depth: the working runner is ours, and the products' settings need its form.
- **C-5 Focus is judged by pictures.** Each stop is pictured with and without focus; equal pictures mean no visible focus. The two older checks read the outline or the shadow of the element, which passes a card that always has a shadow and fails a ring drawn by a neighbour. A text field with only a cursor passes with a remark.
- **C-6 Covered means every point of a grid** on the element lies under something painted. The centre alone, as in my-house, refuses more than the standard does.
- **C-7 Own rules look like rules of axe**: name, weight, elements. So the list of known faults, the report and the exceptions treat them alike.
- **C-8 Several pages at a time**, each in a browser context of its own. Data made once is handed to every context as a stored state.
- **C-9 JavaScript without a build step**, because an action runs straight from the commit.

The program for a product that has a server of its own: the action can only prepare the check and hand over its path (`run: 'false'`), and the product's script starts it. zohelo-bi needs this to keep its keys away from the browser.
