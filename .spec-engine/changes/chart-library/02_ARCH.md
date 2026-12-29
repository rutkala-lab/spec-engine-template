# Chart library: design

Requirements: `01_SRS.md`. How to use it: `charts/README.md`. All decisions are the architect's.

```mermaid
flowchart LR
  subgraph L[lab: charts/]
    T[types, catalogue] --> C[Chart]
    D[draw/: one file for each kind] --> C
    R[regions: a map is data] --> D
    M[maps/poland] -.-> R
    H[theme.css] -.->|names of colours| C
    C --> B[table, legend]
    S[samples] --> G[gallery and tests]
  end
  subgraph P[product]
    A[thin adapter: own words, map, names] --> X[pages]
    O[own colours]
  end
  L -->|fixed commit| A
  O -.->|instead of theme.css| C
```

- **C-1 The code of zohelo-bi, not a library from outside.** It exists, is tested, and carries what others do not have ready: IBCS variances, a table for every chart, a phone layout. A change to a ready library would alter every chart, against CHL-01.
- **C-2 A folder in this repository**, `charts/`, like items 1 to 3. The survey had proposed a separate repository; one place with one way of versions is simpler.
- **C-3 The source is delivered, not a build.** The product's own bundler and type check read it. So no build output has to be stored or published, and no key is needed. Shown in zohelo-bi with Vite, TypeScript and Vitest.
- **C-4 The package is this repository at a commit** (`@rutkala-lab/parts`, entries in the root `package.json`). A package manager can take a repository from GitHub but not a folder of it. The price: the product downloads the whole repository, 3 MB, once. Nothing of it but the used files comes into a page.
- **C-5 The adapter stays in the product.** zohelo-bi keeps its names, its map and its three texts in one small file, so no page of it had to change. One word changed: a variant now needs `regions`, not `voivodeships`.
- **C-6 Colours are names.** `theme.css` gives them values with the lowest weight, so a product wins without tricks. Light: the values of zohelo-bi. Dark: chosen anew, not inverted, and there the scale runs from dark to light so that a high value stands out.
- **C-7 The proof of a change is a sum for each sample** in `tests/drawings.json`, in two languages and three widths. It says that something changed, not what; `npm run gallery` shows it.
- **C-8 The drawing files were divided** by kind of chart, without a change of their logic.

## Proof of CHL-01
Before the move, 1,128 drawings were recorded from zohelo-bi: every sample, Polish and English, four widths, with values at the pointer, table and legend. The shared version gives the same, without one difference. This did not see two faults: a style sheet that no longer came with the chart, and outlines painted in another order behind the home page of zohelo-bi. A comparison of the built pages in a browser found both; they are repaired, and the first has a test.

**Weight** was not compared at first. The review in zohelo-bi found that its home page loaded 39% more program, because the adapter held the outlines and the chart in one file. Version 1.0.1 marks the library as free of side effects, so that a page loads only what it uses, and has a size test.

**Not checked:** other browsers than Chromium; a bundler other than Vite; the licence of the outlines at the office itself (R-1, R-2).
