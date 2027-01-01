# The lab as one product: review of what exists

Step 2.1 of `LIFECYCLE.md` for this repository, 29 Dec 2026, read at commit d1fcc06 and brought up to 6e742ad. The framework, the assembly line and every shared part are one product, each shared part a module (`LIFECYCLE.md`, "What the line cannot build"). Written by Claude.

**Tags** (`AGENTS.md`, 3b): *observed* has a file, a test or an issue beside it; *inferred* is a reading of Claude; *confirmed* is the owner's word, with its link; *decided* is Claude's decision, with its reason. A sentence with a path and no tag is observed.

**How it was read.** Whole: the rules at the root, `docs/`, all requirements in `.spec-engine/changes/`, the README of every part, `src/gates/`, `src/config.ts`, `src/setup.ts`, `src/claude.ts`, issues 153 and 172. In part: `src/round/round.ts`, the designs, `LESSONS.md`, `stats/RULES.md`, `prompts/`. Only the first comments and names: the rest of `src/`, `tools/`, `scripts/`, the workflows. Only listed: code and tests of the parts, element lists other than `core`, texts of finished backlogs. So a fault inside code that was only listed is not found here.

# The seven headings of the brief

## 1. The idea in one paragraph
One place holds what all projects of the owner share: one way of working from an idea to a live product, the scripts that hold everybody to it, a line that builds products from their issues, and finished parts such as a chart library or a sign-in setup. A project names one exact commit and copies nothing. The owner's words (confirmed): "to build reusable components across all orgs", "combine experience from all projects into common" practices, standards and a framework, "cooperate with main, rutkala project which is for integration of all projects", and to find by itself what belongs here ([message](https://claude.ai/code/project/chan_01QcajmywNRZw3GSHX2ja2Au?thread=cmsg_01QcajmywNRZw3GSHX2ja2Au1byEohC3PSjy1GW8zPNs9x), 29 Dec 2026; typing errors left out). The same goal stands in `README.md`, "Goal of the lab".

## 2. Who it is for, and which problem it solves
- **The owner**, one person with projects in several organisations (`README.md`; `.spec-engine/STANDARDS.md`: "one owner"). They want products without supervising each step.
- **Claude as the architect of each project**, the daily reader of the rules and parts (inferred from `LIFECYCLE.md` and `AGENTS.md`, which speak to it).
- **The coder**, a cheap model that gets one issue and nothing else (`prompts/code.md`, `src/claude.ts`).
- **The products** that use a part: `CATALOG.md`, column "Used by".
- **The problem:** the same thing was made several times and the copies drifted. Three programs set up Cloudflare (`.spec-engine/changes/cloudflare-setup/01_SRS.md`, 2), five checked accessibility (`.spec-engine/changes/accessibility-check/01_SRS.md`, 1), and one of three copies of the branch cleanup differed (`.spec-engine/changes/repository-safety/01_SRS.md`, 3). A fault found in one product also stayed unknown to the others; `LESSONS.md` is the answer to that.

## 3. What we found, each point with its link
- The way of working is used by three products, the line by one (`CATALOG.md`).
- In the first round with the paid coder 23 of 40 issues passed for 0.93 dollars (`LIFECYCLE.md`, "Not proven or not decided").
- Of 65 issues given to that coder, 19 of 19 inside the size limit passed within three answers and 19 of 46 outside (`LESSONS.md`, "The issue was too large"). So the size of an issue decides more than the coder does (inferred).
- Moving a part into the lab found faults that its own product had not seen: nine in the statistics (`.spec-engine/changes/statistics/01_SRS.md`, 4), four in the test browser (`.spec-engine/changes/test-users/01_SRS.md`, 3), and an address guessed in two of three Cloudflare programs (`.spec-engine/changes/cloudflare-setup/01_SRS.md`, 2).
- What the parts' own research found stands with its links in section "Research" of each `01_SRS.md` under `.spec-engine/changes/`. Most of it says itself that no second session tried to disprove it, and quotes were read through a tool. It counts as input here and is checked again in the research step.

## 4. What we considered and rejected, and why
- **Copies in each product:** they go out of date (`README.md`, first paragraph).
- **Git tags as versions:** a tag could make update programs of a product move the line. Products name full commits (`safety/README.md`, `VERSIONS.md`).
- **Publishing the parts as packages:** needs an account and a key; the commit is the version (`.spec-engine/changes/python-helpers/02_ARCH.md`, P-2).
- **An AI that accepts or refuses changes:** only scripts decide (`.spec-engine/changes/line-lifecycle/01_SRS.md`, LFR-004).
- **Free models and Google's agent as coders:** replaced by a paid small model on 28 Dec 2026 (LFR-016 there). Their code is still here, see "Known faults".
- **Google AI Mode for research:** its terms do not allow it (`templates/brief.md`).
- **A finished browser for test users** (`.spec-engine/changes/test-users/02_ARCH.md`, U-2), **GitHub's new lock file for actions** (`.spec-engine/changes/repository-safety/02_ARCH.md`, S-3; to be looked at again), **dashes to tell lines apart** (`.spec-engine/changes/chart-library/04_NEXT_VERSIONS.md`).
- **Each part as a product of its own:** the lab is one product (`LIFECYCLE.md`, "What the line cannot build").

## 5. Open questions
They go to step 2.4, after the research.
1. May people outside the owner's projects use the parts? The repository is public and has no licence, so by default nobody else may (inferred; the owner has not said).
2. What must the line do for an app on a phone: which stores, who holds the signing key, what "live" and "back to the version before" mean ([issue 153](https://github.com/rutkala-lab/spec-engine-template/issues/153))?
3. How is data on users' own devices protected after a first release? `LESSONS.md` says "not decided".
4. When does a product get a UAT of its own, and which release is the "first official" one (`.spec-engine/changes/line-lifecycle/01_SRS.md`, LFR-018)?
5. Does the line build what the owner's personal guide asks for without approval (same file, section 6)? The owner's later rule that Claude decides may have answered it; to be checked.
6. Are the statistics needed in Python too? Today a Python program gets the rules and test cases, not code (STA-08).
7. Which old parts of the line go: Gemini, Google's agent, the levels 1 and 2 made for them?
8. How does a product learn that a part changed, beyond a notice in a chat? `tools/versions.mjs` shows who is behind, but only when somebody runs it.
9. Which kinds of product does the line take after web and data? LFR-001 names software, data, reports, analyses and documents.

## 6. Constraints
- Public repository: no private details, client names or keys (`README.md`, "How the projects and the lab work together").
- The owner decides about money above the limits, new access, deleting for good, contacting people and making private things public (`LIFECYCLE.md`, "Only the owner decides"). Everything else Claude decides and writes down ([card](https://claude.ai/code/project/chan_01QcajmywNRZw3GSHX2ja2Au?thread=cmsg_01QcajmywNRZw3GSHX2ja2Au1ZzWoiDykKnJx38UoxDpNj), 29 Dec 2026, confirmed).
- Claude writes the shared parts until the line can take them ([card](https://claude.ai/code/project/chan_01QcajmywNRZw3GSHX2ja2Au?thread=cmsg_01QcajmywNRZw3GSHX2ja2AuNvBzmEmpDPMVgVnXSe8aMh), 29 Dec 2026, confirmed). The line cannot build itself (`LIFECYCLE.md`).
- A script where no AI is needed (`README.md`, "Product card"; `AGENTS.md`).
- The history of `main` stays, because products name its commits (`VERSIONS.md`).
- The line takes public repositories only, of the kinds web and data (`src/setup.ts:22`, `src/setup.ts:50`).
- No job that holds a key runs code of a product (`src/round/round.ts`, first comment; `.github/workflows/round.yml`).
- A GPL product's code must not come in (`CATALOG.md`, "Sound engine").
- What products use today keeps working at the commit they name; the requirement numbers of the parts stay (decided: issues and lessons already name them).

## 7. What "done" means
No message of the owner says when the lab is finished. What does stand:
- For the line, two measures stand side by side: twenty issues, at least 14 without the owner (`.spec-engine/changes/assembly-line/01_SRS.md`, 4; that trial never ran), and 80 percent of the last 100 issues solved within three answers (`LIFECYCLE.md`, step 6). Since pull request 219 `LIFECYCLE.md` names only the second. This specification takes the second too (decided: it is counted after each round, the first by nobody).
- For a part: it swaps in without loss, and a second product can use it (inferred from the "Swap without loss" requirements ACC-13, CF-15, PY-11 and the weak points of the charts and statistics).
- For this specification: every module, built or wished, has requirements with a source, and an open issue for all that is not built (`LIFECYCLE.md`, step 2).

# Modules

Built, unless it says otherwise. "Requirements" are those that exist today.

| Module | What it does | Where | Requirements | Version | Used by (`CATALOG.md`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Way of working | Steps from idea to lessons, a script that closes and checks them, templates, inventory of an existing repository | `LIFECYCLE.md`, `AGENTS.md`, `src/gates/`, `templates/`, `scripts/audit/` | none of its own; the rules are the text | by commit | zohelo, zohelo-bi, zohelo-data |
| Standard elements | Lists of what a product of one type must have, and the comparison | `elements/`, `src/review/elements.ts` | none | by commit | the same three |
| Review of issues | Rules for issues, review of a backlog, import, links, plan | `ISSUE_RULES.md`, `CHECK_GUIDE.md`, `src/review/`, `src/import.ts`, `src/plan.ts` | LFR-002, 003, 017, 020 | by commit | the same three |
| Assembly line | Codes, tests, merges, brings live and undoes, with limits on money | `src/`, `.github/workflows/line.yml`, `round*.yml` | FR-001 to 015, LFR-001 to 021, DFR-001 to 008 | `VERSIONS.md` | zohelo-data |
| Catalog and versions | What exists, which commit is recommended, who is behind, findings from products, connecting an organisation | `CATALOG.md`, `VERSIONS.md`, `tools/versions.mjs`, `docs/`, `.github/ISSUE_TEMPLATE/` | none | by commit | all |
| Repository safety | Pinned actions, updates, policy, search for keys, cleanup of branches, settings on GitHub | `safety/` | SAF-01 to 11 | 1.0.0 | six public products |
| Accessibility check | WCAG 2.2 A and AA, focus, small screens, known faults | `accessibility/` | ACC-01 to 13 | 1.0.0 | zohelo, zohelo-bi, my-house |
| Test users | An AI with a role and tasks that sees only the screen, and a report | `testers/` | TST-01 to 12 | 1.0.0 | my-house, zohelo, zohelo-bi |
| Charts | 48 chart types, maps, legend, table | `charts/` | CHL-01 to 12 | 1.2.2 | zohelo-bi |
| Statistics | Growth, trend, season, forecast, links between series | `stats/` | STA-01 to 16 | 3.2.0 | zohelo-bi |
| Cloudflare setup | Site, address, sign-in from one settings file | `cloudflare/` | CF-01 to 16 | 1.1.0 | zohelo, zohelo-bi |
| Python helpers | robots.txt, run reports, workers, Excel cells | `python/` | PY-01 to 11 | 1.0.0 | job-radar |
| Checks from steps | Runs a scenario check from a list of steps | `steps/` | ST-01 to 08 | 1.0.0 | nobody yet |
| Web page theme | Colours, letters, layout, logo style | `theme/` | WEB-01 to 08 | 1.0.0 | nobody yet |
| Review and design agents | Read a change or a design and write notes | draft [PR 193](https://github.com/rutkala-lab/spec-engine-template/pull/193) | none | not built | |
| Quality rules and role checklists | What each role looks at | `CATALOG.md`, "moving" | none | not built | |
| Guard against private data | Stops private data before it gets into git | `CATALOG.md`, "moving" | none | not built | |

The last three belong to the ten parts whose move the owner approved on 29 Dec 2026 (`CATALOG.md`, "States"). The card itself was seen, its answer only as "Sent"; the answer is taken from the repository.

# Rules

They stay in their files and are not repeated: the steps in `LIFECYCLE.md`, conduct in `AGENTS.md`, issues in `ISSUE_RULES.md`, checks in `CHECK_GUIDE.md`, statistics in `stats/RULES.md`, standards in `.spec-engine/STANDARDS.md`. Those that shape every module:
- One exact commit, a table of versions in the README of the part, a notice for each change (`VERSIONS.md`, `tools/versions.mjs`).
- No name, text or colour of a product inside a part (CHL-02, STA-02).
- Anything unknown refuses; nothing is left out silently (SAF-06, ACC-09, CF-11, `src/config.ts`).
- No part switches on a setting of security or access (SAF-11).
- Tested work is merged without asking ([card](https://claude.ai/code/project/chan_01QcajmywNRZw3GSHX2ja2Au?thread=cmsg_01QcajmywNRZw3GSHX2ja2AuKuRp4sVkKchU6q8m8323Pj), 29 Dec 2026, confirmed).
- A large product writes its issues one release at a time ([card](https://claude.ai/code/project/chan_01QcajmywNRZw3GSHX2ja2Au?thread=cmsg_01QcajmywNRZw3GSHX2ja2Au7bNpaKM2ks4UWyxtj4zAFA), 29 Dec 2026, confirmed).

# Decisions

Design decisions stand with their reasons in each `02_ARCH.md` under `.spec-engine/changes/`. New ones in this review (decided):
- **One specification with the modules above.** The way of working, the elements, the issues, the line and the catalog are the core, because every part leans on them and they lean on no part.
- **Requirement numbers stay**, for the 107 of the parts and the 44 of the line.
- **Android in the line is wanted, new behaviour** of the module Assembly line, not a module of its own: it uses the same rounds, limits and merges (issue 153).
- **A list of standard elements for a library or developer tool comes first.** None of the 14 lists fits the lab, and `LIFECYCLE.md`, step 2.5, wants the list before the specification.

# Known faults

**The steps were not followed.**
1. The nine parts have requirements, a design and code, but no `state.json`, initial specification, questions, comparison with standard elements or feasibility study, and no second reader. Each `01_SRS.md` says "`src/gates/` was not run". `web-theme` has no backlog file either.
2. `LESSONS.md` holds nothing from building the parts.
3. The three specifications of the line carry approvals of 22, 24 and 26 Dec 2026 in an older form, name one another as changes, and contradict what is built: LFR-016 names a level 2, LFR-009 a UAT that LFR-018 puts to sleep. One text has to replace them.
4. 13 entries of the first backlog of the line still say "in review", and 24 of the second are open, though part of the work is live. Which of them are done was not checked.

**Rules and files that contradict each other.**
5. `AGENTS.md:36` sends this review to `.spec-engine/brownfield/<module>/`; the step check reads `input.md` in the change folder (`src/gates/content.ts`).
6. `.github/workflows/merge.yml:42` holds back a change to `LIFECYCLE.md` as "the owner's"; `LIFECYCLE.md` says that Claude changes it.
7. `README.md:33` and `README.md:41` still give a place to Muse and to a session in Google AI Mode.
8. Repaired during this review: `LIFECYCLE.md` said that the three zohelo products name no element lists (pull request 219).
9. `.spec-engine/STANDARDS.md:54` lets the owner validate before a release; by the newer rule they judge the live product.
10. `AGENTS.md` and the empty `.spec-engine/00_PIPELINE_STATE.json` describe an older way to keep state beside `state.json` of the step check. Their words were repaired on 29 Dec 2026 (pull request 218); two files for one thing remain (inferred).

**Gaps in proof.**
11. Nobody has used the step program or the theme in a product.
12. The guard that keeps a test user away from the code was never seen working (`.spec-engine/changes/test-users/02_ARCH.md`, "Not checked"), and no round ran on a live site.
13. The Cloudflare setup was not tried with a Worker on a real account (`cloudflare/README.md`, "What it can't promise").
14. The 80% range of a yearly forecast holds 73% on real series (STA-15). More limits: `stats/RULES.md`, section 6.
15. The charts were never tried in Safari itself, only in its engine, and the licence of the outlines of Poland was not checked at the office (`.spec-engine/changes/chart-library/02_ARCH.md`, "Not checked").
16. `scripts/audit/` has no tests. Ten files of `src/` are imported by no test directly; whether others cover them was not checked: apptoken, gates/sections, live/stored, merge3, picture/main, picture/where, question, queue, review/architectural, round/branch.
17. A full run in parts, the repaired joint test and Claude's decision in place of an approval are new since 29 Dec 2026, and no product has used them yet.
18. `LESSONS.md` names causes without an answer: wrong results on 21 issues, not read yet, `AttributeError`, `PLR0913`, `TypeError`, `B007`; and one answer "Not built yet".

**Security and rights.**
19. The repository is public and has no licence (GitHub's answer: `license: null`), though products of several organisations use it. Without one it is not said what others may do.
20. Private reporting of weak points is off (`enabled: false`), though `.github/SECURITY.md` points to it. This breaks SAF-03 and SAF-10 in the lab itself.
21. Security updates of Dependabot are off, against SAF-10. Secret scanning and push protection are on.

**Leftovers.**
22. `tools/__pycache__/` holds two compiled files that `.gitignore` excludes.
23. `spikes/` and `trials/` with their workflows are finished trials; `LIFECYCLE.md` calls trials throwaway.
24. `src/coder-agent.ts`, `src/model.ts` and the Gemini key in `line.yml` serve coders that no product uses any more (inferred from `LIFECYCLE.md` and LFR-016).

# Wishes

- **Android in the line** (issue 153): the type, a build with an emulator, checks and planted faults for Kotlin and C++, context for the coder, a signed release with a way back, and telling a hung emulator from a faulty app.
- **Say when the list for the product's own type is missing** (issue 172, second suggestion).
- **The three parts not built**: agents, quality rules with checklists, guard against private data.
- **Next versions already planned:** charts 1.3.0 with borders of counties (`.spec-engine/changes/chart-library/04_NEXT_VERSIONS.md`), statistics 3.3.0 with a range that holds on real series (`.spec-engine/changes/statistics/04_NEXT_VERSIONS.md`), the steps under "Not there yet" (`.spec-engine/changes/scenario-steps/02_ARCH.md`).
- **More users of what exists:** zohelo-data for the accessibility check, the Cloudflare setup and the Python helpers; my-house for the step program (open entries of their backlogs).
- **Open entries of the line** (`.spec-engine/changes/line-lifecycle/03_BACKLOG.json`): planted faults, a repeat run, scheduled testers behind a sign-in, a findings form, a watch on production, a separate UAT, a release button, UAT for data, code rules for web products.
- **Waiting parts in the catalog:** storage on R2, plugin kit, checks for dead code and page size, names of keys. Each needs its reason solved first (`CATALOG.md`).

# Every open issue and pull request

- #153 | Android apps cannot join the line; becomes new requirements of the module Assembly line
- #172 | The list for instruments is done; open is the message when a product's own list is missing (module Standard elements)
- #221 | Merged during this review: repaired faults 5 and 6 and the words on the meeting in fault 7
- #220 | This review itself
- #222 | Research closes only with the note of a second session (module Way of working); it holds for the research of this specification too
- #223 | Research closes only with the report of the script that opened its links on GitHub
- #193 | Draft of the shared review and design agents, half done and paused (module Review and design agents)
- #147 | Update of packages for the charts; a normal update, no requirement
- #148 | Update of TypeScript for the charts, two major versions; to be tried by the tests
- #149 | Update of vite for the charts, a major version
- #158 | Update of packages for the statistics
- #159 | Update of TypeScript for the statistics, two major versions
- #160 | Update of vite for the statistics, a major version
- #184 | Update of packages for the Python helpers
- #201 | Update of prettier for the theme
- #202 | Update of fontkit for the theme, a major version

The nine updates wait because nobody has decided on major versions of tools. That is a missing rule of the module Repository safety: SAF-02 says that updates come, not what happens to them (inferred).

# Every file and folder

- .github | Workflows of the line, tests of each part, merge by label, form for findings, security policy, Dependabot
- .gitignore | What git leaves out
- .spec-engine | Blank templates, `STANDARDS.md`, and the requirements, designs and backlogs of the line and the parts
- AGENTS.md | Rules of conduct for every AI: steps, questions, existing products, locks
- CATALOG.md | Every reusable part, its state and its users
- CHECK_GUIDE.md | How a check of an issue is written
- ISSUE_RULES.md | Rules for issues, printed from `src/review/rules.ts`
- LESSONS.md | What the runs taught, cause by cause
- LIFECYCLE.md | The way of working from idea to lessons
- README.md | Goal, how projects work with the lab, list of files
- VERSIONS.md | Recommended commits and what changed
- accessibility | The accessibility check, its tests and sample pages
- agents.json | Accounts whose issues the line may build: the owner, and an empty list of agents
- charts | The chart library with samples and pictures of its tests
- cloudflare | The Cloudflare setup and its tests
- docs | Runbook, level 3 by hand, connecting an organisation
- elements | 14 lists of standard elements
- package-lock.json | Fixed versions of the packages
- package.json | Package of the line and the entries through which products take charts, statistics, steps and theme
- prompts | Texts for the coder, the writer of checks, readers and level 3
- python | The Python helpers and their tests
- safety | The safety set: checks, cleanup, reader of settings
- scripts | Inventory of an existing repository
- spikes | One finished trial of a test store, 24 Dec 2026
- src | The line, the step check, the review of issues, import, plan and picture
- stats | The statistics, their rules, cases from other programs, and measurements
- steps | The program for checks from steps, and its tests
- templates | Forms for the files of each step
- testers | The test users: browser, brief, report, guard
- tests | Tests of the line, the step check, the reviews, the safety set and the versions
- theme | The web page theme, letters, sample pages and tests
- tools | Python helpers of the coder, and the script that compares versions
- trials | Three finished trials: by hand, coder, writer of checks
- tsconfig.json | Settings of TypeScript
