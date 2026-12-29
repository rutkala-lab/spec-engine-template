# Where to go on: the lab as one existing product

Paused on 29 Dec 2026, 23:15 UTC, because of the shared Claude limit. Working note, not a lifecycle file: delete it before the first pull request. **No step is closed. `input.md` is not written.** Read against main 088333f (the inventory: 2b73a71).

## Next
1. Fetch main, `npm ci`, `npx tsc`. Read what changed since 088333f and the open issues again.
2. Write `state.json` (`templates/state.json`, `change_id` "lab", `kind` "existing") and `input.md`. Close with `node dist/src/gates/main.js close input --repo . --change .spec-engine/changes/lab --issues <file with open numbers>`. One pull request for each step.
3. Then `initial-spec.md`, `research.md`, `questions.md`, `01_SRS.md` with `elements.md` and `owner-check.md`. A second session tries to disprove the research and reads the specification against the owner's words.

Form of `input.md` (`src/gates/content.ts`): the seven headings of `templates/brief.md`, each answer with its source; then modules, rules, decisions, faults, wishes. Every tracked file or its folder as `- <path> | text` (`- .` is refused), every open issue as `- #<number> | text`.

## Decided by Claude
- One product. The core is the framework (rules, step check, element lists, templates) with the line; each shared part is a module: safety, accessibility, testers, charts, stats, cloudflare, python, steps, theme.
- The parts keep their requirement numbers: SAF 11, ACC 13, TST 12, CHL 12, STA 16, CF 16, PY 11, ST 8, WEB 8 (107). The line has FR 15, LFR 21, DFR 8.
- Android in the line (issue 153) goes into the specification as new, wanted behaviour. Issue 172 is input too.
- `elements/` has no list for a framework or a library. By the lifecycle the list comes first; agree on it with whoever maintains `elements/`.

## Read so far
- Whole: LIFECYCLE.md, AGENTS.md, README.md, CATALOG.md, VERSIONS.md, ISSUE_RULES.md, LESSONS.md, STANDARDS.md, CHECK_GUIDE.md, docs/, the specifications of all parts and of the line, src/gates/, src/config.ts, src/setup.ts, src/claude.ts, issues 153 and 172.
- In part: src/round/round.ts, the design of line-lifecycle, README of python, stats/RULES.md, prompts/.
- Outline only (first comments and exports): the rest of src/, tools/, scripts/audit/, workflows.
- Only listed: code and tests of the parts, element lists other than core. The full test suite was not run here; CI on 2b73a71 was green.

## Faults seen
- The nine parts have no `state.json`, initial specification, questions, comparison with the element lists, feasibility study or second reader. Requirements, design and code came together. LESSONS.md has nothing from them. Steps and theme have no user yet.
- `AGENTS.md` 3b sends the review to `.spec-engine/brownfield/<module>/`; the step check wants `input.md` in the change folder.
- `merge.yml` still says that LIFECYCLE.md waits for the owner. LIFECYCLE.md says since PR 215 that Claude changes it.
- README.md still names Muse and Google AI Mode in the layer table and "Meeting mode".
- "Not proven" in LIFECYCLE.md says that the three zohelo products name no element lists: reported as outdated, check again.
- `tools/__pycache__/` holds two tracked files that `.gitignore` excludes.
- `scripts/audit/` has no tests. No test imports these directly (perhaps tested through others): apptoken, gates/sections, live/stored, merge3, picture/main, picture/where, question, queue, review/architectural, round/branch.
- Leftovers: spikes/ and its workflow, trials/ and trial-coder.yml, the coder paths for Gemini.
- The repository is public without a licence, private vulnerability reporting and Dependabot security updates are off. Changing these is the owner's.
- Not finished: review and design agents (PR 193), quality rules and role checklists, private-data guard.
