# Spec Engine

**Master source of Radek's spec-driven framework.** Framework rules change only here. A product keeps its own specification, and uses the rules and programs of one exact commit of this repository (`VERSIONS.md`); it does not copy them, because a copy goes out of date.

## Goal of the lab
Set by the owner on 29 Dec 2026, for the project `rutkala-lab` and this repository:
- **Reusable components** for the projects of all organisations.
- **Common practices, standards and framework**, combined from the experience of all projects.
- **Cooperation with the main project `rutkala`.** That project integrates all projects; the lab supplies what they share.
- **Active search**: the lab looks through all projects itself for content that belongs here, and does not wait to be asked.

## How the projects and the lab work together
- **One owner.** The lab changes this repository; the projects use it. A project with a run in progress may repair here what stops its run, and the lab reviews it afterwards.
- **A finding becomes an issue here**, with the form [Finding about the framework](https://github.com/rutkala-lab/spec-engine-template/issues/new?template=finding.yml): what happened, evidence, suggested change. This repository is public, so nothing private goes in. A project that cannot open issues here passes the same answers to the lab's chat, and the lab files them.
- **Every finding gets an answer.** Taken in: closed as completed, with the pull request. Not taken in: closed as not planned, with the reason.
- **Versions:** a product uses one exact commit. `VERSIONS.md` names the recommended one and what changed.
- **Catalog:** `CATALOG.md` lists every reusable part with its source, its state and who uses it.
- **A new organisation** is connected with `docs/new-organisation.md`.

## Product card
- **What:** a framework that takes any idea through Specify → Plan → Tasks → Build (rules, templates, scripts, pipeline workflows).
- **For:** every idea, software or not, gets a full spec and backlog before anything is built. AI only where a script can't do the job.
- **Type:** framework / template, not an app.
- **Where:** `rutkala-lab/spec-engine-template` (master). Products name one commit of it; `docs/new-organisation.md` says how one is connected.
- **Build mode:** conversational (the architect builds it from the closed backlog; `LIFECYCLE.md`, "What the line cannot build"). The assembly line is one of its parts.
- **State:** the gates, the rules and the assembly line are built. `CATALOG.md` says which parts exist and who uses them; open work is in the issues.

Every new idea starts with a product card like this one.

## AI layers and handoffs
| Layer | Role | Tool (current) |
| :--- | :--- | :--- |
| 1. Personal guide | The owner's digital twin: holds their personal information, supports daily and operational work, sits beside them during ideation. Research, ideas, design and coding are not its role. Answers only with sources; when unsure it checks or asks, never guesses. | Muse (under review) |
| 2. Ideation | Where every idea starts: brainstorming, research, critical thinking. Ends with a brief. | Claude; before that, when the owner wants a discussion, any tool the owner likes |
| 3. Architect | Initial specification, research on every module, product card, full specification, design and backlog, critique. Decides the technical side and reports it. | Claude |
| 4. Assembly | Takes many issues at once, each through scripted reviews, coding at three levels, cheapest first, scripted tests, merge and deploy to UAT. | GitHub Actions + API models |
| 5. Testers | Black-box testing of the product in UAT as business users: no code, no backend. Each tester gets its own brief. | Scheduled browser agents |

**Handoffs are files, not copy-paste.** Brief (pasted once into the project chat) → `ideas/<topic>.md` → architect turns it into the gate files → pipeline builds from them → testers get only the UAT address plus a test brief. Git is the shared memory between layers.

**Meeting mode (layers 1+2)** is only for a discussion that the owner wants to have; no step needs it, because Claude researches every brief alone (`LIFECYCLE.md`, step 1). When the owner uses Google AI Mode for it, the owner types and presses everything. Muse only gives the owner questions and context; it opens, types and presses nothing there, because Google forbids automated access (`templates/brief.md`).

## Development lifecycle
One workflow for every product and topic: idea → prototyping (design only) → assembly line → UAT → production. The steps, the stations and who decides what are in `LIFECYCLE.md`.

## Working rules with the architect
- Discussion, critique and architecture happen in chat, with no separate threads.
- Separate threads only for prototypes or work the chat can't do (reading a repo, using the browser). Never one thread per issue.
- Production work goes through the assembly line.
- Every new ask expands into a full product, module or feature with its own backlog. It never gets shrunk into a quick fix.

## Files
- `LIFECYCLE.md`: the workflow from idea to production.
- `ISSUE_RULES.md`: the mandatory rules every issue has to pass. Printed from `src/review/rules.ts`, which the script uses.
- `safety/`: the repository safety set that every repository uses at a fixed commit: pinned actions, Dependabot settings, security policy, search for keys, cleanup of merged branches, and the settings on GitHub.
- `accessibility/`: the accessibility check that every website of ours uses at a fixed commit: WCAG 2.2 A and AA, keyboard focus, small screens, a list of known faults.
- `testers/`: test users that every website of ours can start at a fixed commit: an AI agent with a role and tasks, a browser that shows it only the screen, and a report.
- `charts/`: the chart library that every product of ours can use at a fixed commit: 48 chart types, maps, legend, table, light and dark colours.
- `theme/`: the look and page layout for our websites: colours, letters, header, footer, basic parts, logo style.
- `stats/`: the statistics that every product of ours can use at a fixed commit: growth and trend, season, forecast, before and after, correlation, prices, parts and regions, checked against SciPy and statsmodels.
- `python/`: helpers for Python programs, used at a fixed commit: robots.txt rules, run reports on GitHub, parallel workers of which one may stop, the cells of an Excel workbook.
- `steps/`: the program that runs a scenario check from written steps, used at a fixed commit: open a page, press, type, read, call a function, run a program.
- `templates/brief.md`: the text that turns a discussion into a brief.
- `AGENTS.md`: provider-agnostic rules (gates, interview protocol, locks, build mode).
- `.spec-engine/00_PIPELINE_STATE.json`: a template for a new product, not the state of this repository. The state of a product or change is the `state.json` in its folder.
- `.spec-engine/01_SRS_ISO29148.md`: requirements (what and why).
- `.spec-engine/STANDARDS.md`: which official standards the files follow, what was read of them, and where we leave them.
- `.spec-engine/02_ARCH_ARC42_C4.md`: plan (how).
- `.spec-engine/03_BACKLOG.json`: tickets, in the format of `templates/backlog.json`; a script turns them into GitHub Issues in `ASSEMBLY_LINE` mode.
- `templates/state.json` starts the change folder of a product. `node dist/src/gates/main.js close <step> --repo <folder> --change <folder in it> --issues <file with open issue numbers>` closes `input`, `initial`, `research`, `questions`, `specification`, `design` and `backlog`, in this order; `specification`, `input` of a new product and `design` of a website (`website` in `sets`) need `--decision`, `--why`, `--link` and `--date` of Claude's decision, or `--words`, `--link` and `--date` when the owner really gave them; a decision on `specification` also needs `owner-check.md` (`templates/owner-check.md`), and one on the `design` of a website `look-check.md` (`templates/look-check.md`); `research` needs `research-check.md` of a second session (`templates/research-check.md`), which names every finding, and `quotes.md` from the workflow `templates/research-links.yml`, which opens every link on GitHub; `design` needs `risk-trial.md`, the trial of the riskiest part (`templates/risk-trial.md`); `design` and `backlog` need `--link` and `--date` of the report to the owner. `check --base origin/main` checks a pull request. A source marked `owner`, an answer and an approval link to a message or an answered card of the owner, never to a file: `close` refuses anything else, `check` only names it for a step that is closed on main already. `sources --repo <folder> --change <folder in it>` counts the requirements without the owner's words or a source from outside, for any specification, closed or open, and changes nothing. `open <step>` goes back to that step: it and every later one are open again. The later files stay as they are on main until their step is closed again; a new or changed later file is refused. While `backlog` is open, `import`, `plan` and `workflow` refuse the backlog beside this `state.json`. Once issues of the backlog are merged, `--finished <file with their ids>` says which; their files are then not compared with the repository again.
- `node dist/src/release/main.js --repo <folder> --change <folder in it> --name <owner/repository>` refuses a release while a proof is missing or older than the commit (`LIFECYCLE.md`, step 5). It reads `release-check.md`, `security-check.md`, `text-check.md` and, when a test changed, `test-changes.md` in the change folder; the forms are in `templates/`. A product calls it with the workflow `templates/release-check.yml`. `GITHUB_TOKEN` is needed for a private repository.
- `elements/<set>.json`: the standard elements a product of one type must have, each with its source: `core` for every product, `bi` for business intelligence, `reporting` for printed or sent reports, `data-platform` for a data platform, `website` for a website, `design-tool` for a drawing or design tool in the browser, `android` for an Android app, `game` for a game on any engine with `unity` or `unreal` beside it, `data-science` for a data science project, `ai-training` for training an AI model, `instrument` for a musical instrument or audio app, `offline-app` for a web app on the phone that works offline and keeps its data only there. A product that names its sets in `state.json` (`"sets": ["bi"]`) needs `elements.md` beside its specification, one line for each element: `- BI-01 | DAT-01, DAT-03`, `- BI-04 | from other-product | KPI-01 | DAT-01`, `- CORE-12 | does not apply | reason` or `- BI-30 | not needed | reason`. A mandatory element without a line refuses the specification (B-14). `node dist/src/review/elements.js --set bi --elements <elements.md> --spec <01_SRS.md>` compares at any time. Its `feasibility.md` is closed with the design: `- Module: Feature | build | why`, `| reuse other-product | why` or `| take Name | why | licence | cost | link` for every feature and every requirement on the whole product (B-15).
- `templates/backlog.json`, `templates/design.json`: the format of a product's backlog and design file. `node dist/src/review/backlog.js --backlog <json> --spec <target.md> --baseline <as-is.md> --design <json> --repo <folder> --initial <initial-spec.md> --research <research.md> --notes <notes.md>` reviews a whole backlog before the owner sees it. A large product may write and approve its issues one release at a time, with `releases.json` in its change folder: `{ "written": 1, "later": { "2": ["FR-010"], "3": ["FR-020"] } }`. `written` is the last release whose issues are in the backlog, and `later` names every other requirement that is not built under the release that writes its issues (B-06). Each release closes the step `backlog` again. `--tree <file>` writes it as a tree of core, modules, features, requirements and tickets. `--spec` ids must all be covered by a ticket unless their status is `built`, `--baseline` ids (what exists already) may only be named. It lists the tickets that touch stored data. Every `--spec` requirement needs a source, and every module needs research (`templates/research.md`). `--ticket <id>` instead of `--initial`, `--research` and `--notes` reviews one later ticket. `node dist/src/review/quotes.js --initial <initial-spec.md> <research.md>` opens every link of the research and looks for the quoted words; what does not open is listed as not checked. The workflow `templates/research-links.yml` does it on GitHub and writes `quotes.md`.
