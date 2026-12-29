# Versions

A product names one exact commit of this repository and changes it only on purpose. This page says which one, and what is new. The lab sets no tags (`safety/README.md`, Versions).

**Recommended for the assembly line: `986236d70c302e98324ee1bc1e954d09763d409e`** (29 Dec 2026).

A commit is recommended when its tests are green and a product runs its real backlog with it. A line that is running takes a new version only between two rounds. `docs/runbook.md`, "Versions", says how to raise it. Run the setup itself from the newest `main`, and give it the recommended commit.

The safety set has its own versions, in `safety/README.md`.

| Commit | State | What changed for a product | What a product has to do |
| :--- | :--- | :--- | :--- |
| `42e1ca45084a44b1356f48d9979d6a9537acb40b` | For a product that has not started its run. my-house closed its first release and imported 255 issues with it on 29 Dec; no product has built its backlog with it | A large backlog is written and closed one release at a time, with `releases.json` (144) | For one release at a time: `releases.json` in the change folder. The import stops when an entry names the same blocker twice; a second start finishes it, and newer commits accept it |
| `e99b14030422557586dc46eeaa2d654caa7498db` | For a product that has not started its run. No product has run its backlog with it | `"released": false` for a product that nobody has yet (152); fixes for a round whose files changed underneath it, and for checks that were red before (142); the stop button also ends a full run (137) | `docs/new-organisation.md`, section 4. A round starts only when the settings hold `undoTried` or `"released": false` |
| `300d5436d100c0f469d305f17cf393d462438974` | Not recommended yet: no product has run its backlog with it | A group is asked with every finished check, up to 15 minutes; a cut-off landing or round goes on by itself; the coder is measured over the last 100 issues (136). The run waits while an issue is too large or two ready answers clash (132). A check that broke off tells the coder the reason (135) | Write `build.yml` again, between two rounds |
| `1f6f31623a39e18e7bf95f0fbcd8f771e4cbec76` | For a product that has not started its run, when it needs what is new here. No product has run its backlog with it | Element list `design-tool` for design tools in the browser; the gate says when a product names no list for its type (128) | To use the list, name it in `sets` of `state.json`. That opens the specification again, and every step after it |
| `986236d70c302e98324ee1bc1e954d09763d409e` | **Recommended.** zohelo-data names it since 29 Dec; the lab has not seen a finished round with it | A Python check gets at most 6 GB of address space; a lost test machine no longer ends the round; a silent test store costs no try; the plan is refused while a check lacks the result of an example (118) | Programs in checks that reserve much memory, such as DuckDB, have to be tried first |
| `ff183046de4424a464a1b792962cc638d19a13b0` | Replaced | The next round is written while the one before goes live (114); GitHub shows which issue waits for which (113, new rule B-16); an answer is compared with the product it was written on (116, 117) | Write `build.yml` again, and use the newest `templates/import-backlog.yml` |
| `f1c38b6ce5abe4370b84df8f6194e59ce02753ad` | Replaced | A round takes every free issue; every plan holds the hierarchy of the issues (110) | |
