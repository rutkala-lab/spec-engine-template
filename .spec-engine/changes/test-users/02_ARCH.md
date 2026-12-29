# Test users: design

Requirements: `01_SRS.md`. How to use it: `testers/README.md`. All decisions are the architect's.

```mermaid
flowchart LR
  S[Claude session that starts the round] -->|start, role| T[tester.mjs]
  P[product: testers.config.mjs] --> T
  T -->|brief.md| A[fresh agent = tester]
  T --> K[keeper.mjs: holds the browser] --> W[build or live site]
  A -->|do| K
  K -->|picture, visible words| A
  G[guard.mjs] -.->|refuses everything else| A
  K --> L[log] --> R[report] --> S
```

- **U-1 A folder in this repository**, `testers/`, like items 1 and 2.
- **U-2 Built on Playwright, not taken ready.** Playwright MCP was compared by its documents. It works from snapshots of the page, which show names a person cannot see (against TST-02), and has no brief, log or report. Playwright itself is taken (Apache-2.0, free); it is the version of `accessibility/`.
- **U-3 A command, not a server of tools.** Any agent that can run a command can be a tester, whoever makes it (`AGENTS.md`, 1).
- **U-4 A process keeps the browser** and listens on a socket in the folder of the tester. So errors, boxes, tabs and downloads between two calls are not lost. It closes itself after an hour without a call.
- **U-5 The words of the screen are computed**: text counts when it is inside the window, not transparent, and nothing painted lies over it. Names for screen readers do not count. The little text that appears under a resting mouse is given, because the browser does not draw it in a picture.
- **U-6 The screen after every call** is stored and numbered. Findings name its number, and the program refuses one that does not exist.
- **U-7 Findings go through the program**, not into a free text. So a script can write the report, sort it and compare testers. The tester needs no right to write files.
- **U-8 Two kinds of start.** Normally the tester is blind. With `--open`, for experts and developers, addresses of elements, a script in the page and the list of errors are allowed too.
- **U-9 The guard is a hook** in the agent file of the product. It lets through only the command of one tester and its own pictures. It ends with 2 when it refuses, and `onFailure: block` covers a missing guard (R-3). It leaves a mark, so the report can say whether it was there.
- **U-10 The settings name the commit of the lab**, and the program refuses to start from another one. There is no workflow that could hold the version, because an agent starts the round.
- **U-11 The build is copied** at the start, so a new build does not change the page under a tester.
- **U-12 Lists of a select are drawn in the page** (from my-house). Checked again on 29 Dec 2026 with Chromium 159: without a window the browser opens no visible list.
- **U-13 A word that stands in two places is not clicked.** The first real tester landed on the wrong one of two "Catalog" because the program chose. Now it names the places and the tester decides.
- **U-14 Sample data is announced** in the brief. Without it, the first round reported the notices about sample data as the worst fault of two products.

**Not checked:** the hook was tested as a program with the input that the documentation shows, not inside Claude Code. In the cloud session of 29 Dec 2026 its debug log said that it skips the hooks of a project agent, because no folder counts as trusted there. The first round in a trusted folder on a computer shows whether the guard works: the report says whether it was seen.

**First round**, 29 Dec 2026, one tester on a build of each of my-house, zohelo and zohelo-bi: 140 steps, 37 findings, 9 of 9 tasks answered.
