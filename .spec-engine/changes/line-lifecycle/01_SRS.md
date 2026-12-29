# Assembly line aligned with the lifecycle: requirements (change to `../assembly-line/01_SRS.md` and `../data-platform/01_SRS.md`)

Gate 1 (SPECIFY), approved by the owner 2026-12-26 (no comments; the owner takes the recommended answer). What and why only. Requirements not named here stay as they are.
**Owner** = the owner's words of 25 Dec 2026. **Agreed** = part of `LIFECYCLE.md`, which the owner agreed to on 26 Dec 2026. **P** = proposed here by the architect; approved with this document.

## 1. Purpose
The approved line reviews with AI and releases straight to live. The owner's workflow reviews with scripts and deploys to UAT first. This change makes the line's requirements follow `LIFECYCLE.md`.

## 2. Weak points of this document
- The reviews are scripts only. They cannot tell whether a well-formed ticket asks for the right thing (LFR-002).
- With no AI review, the scan for personal data is the only automatic check for it, and it matches patterns only (LFR-006).
- Nothing stands between a merge and the live product until the first official release (LFR-018). A fault no script finds is seen by users first.

## 3. Definitions that change
| Term | Definition |
| :--- | :--- |
| Ready | A ticket that passed the formal, technical and architectural reviews |
| Rework | One correction of a ticket after a failed review |
| Rejection | A change that waited for the owner and was declined. The AI review and the preview check no longer exist as causes |
| UAT | A permanent copy of the product at its own address, separate from production and closed to the public. Replaces "Preview" |

## 4. Functional requirements
**LFR-001 Every product type** (replaces the scope in 1.2 and U-02; Owner). The line builds software, data, reports, analyses and documents. A type runs only once its scripted tests and its UAT exist. Public repos only, as before (U-01).

**LFR-002 Three reviews before coding** (replaces FR-003 and U-04; Owner names the stations, their rules are Agreed). A ticket passes, by script and in this order:
- *Formal:* strict format complete; scenarios written as given, when, then, each with at least one example of exact input and result; traces to a requirement; files it changes exist, new ones declared as new; tickets it waits for are merged.
- *Technical:* every scenario has a check that runs and fails before the coding; tables, tools and packages it names exist or are declared; under the size limit for the coder.
- *Architectural:* changes only files inside the module the design names; adds no tool, key or data format the design does not name.

The architect writes every ticket, and before a release starts checks its tickets against the code already merged.

**LFR-017 Review of the whole backlog** (Owner, 26 Dec 2026: review the issues before the line starts). Before the owner approves a product's backlog:
- Every ticket passes one written list of mandatory rules, each with a number (Owner, 26 Dec 2026: "the script which validates each backlog issue against the clearly defined rules", spelling corrected). The script and the list come from one source, and a refusal names the rule. Rules no script can check are on the list and marked so.
- The scripts of LFR-002 run over every ticket. Two parts wait for the line, because they need merged code: that the tickets it waits for are merged, and that its checks fail on the current code. A file that does not exist yet passes when a ticket it waits for creates it.
- One AI session that did not write the tickets reads backlog and specification once and writes notes on tickets that ask for the wrong thing, contradict each other or can be read in two ways. It accepts and rejects nothing (P).
- The backlog goes to the owner only when no script fails and the architect answered every note.
- A ticket written or corrected later (a repeatable finding, a production bug, a ticket back from the architect) passes the same scripts against the backlog before it enters the line, without the AI reading. The owner approves it only when it changes the approved specification or design, or is on the list of changes that wait for the owner (P).

On the line the three reviews stay, as a recheck by the same scripts. LFR-004 is unchanged: it is about pull requests.

**LFR-003 Rework** (replaces the single repair in FR-003 and U-22; Owner: two reworks, then to architect). Two reworks per ticket, counted across the three reviews. A reworked ticket starts again at the formal review. A rework corrects format and names only; a script proves that the requirement, the scenarios and their checks did not change. After the second failed rework the ticket is marked "to architect", the owner gets one notification, and the line continues with tickets that do not depend on it.

**LFR-004 No AI review of a change** (removes FR-007; Owner: "it should all scripted, not ai"). Only scripts accept or reject a pull request. On the first twenty tickets an AI also reads each pull request and only writes findings; it never accepts, rejects or delays a change (owner, 26 Dec 2026).

**LFR-005 Escalation** (changes FR-008). Reasons for "to architect": two failed reworks, all tries of coder levels 1 and 2 used (LFR-016), two declines by the owner (U-24), or the coder's answer "cannot be done", which uses no fix try (P).

**LFR-016 Three levels of coder, fewest tokens first** (replaces the three fix tries of FR-006; Owner, 26 Dec 2026: script, then Antigravity after 2 to 3 failures, then Claude). Every ticket starts at level 1, except one that divides a file above the size limit: it starts at level 2 (P).
- *Level 1:* Haiku on the Claude platform, six tries. *Level 2:* Haiku again, two tries (Owner, 28 Dec 2026; before that two free Google models and the Antigravity agent). *Level 3:* Claude, one session. The numbers for level 2 and 3 are the architect's (P).
- Every level gets the same ticket, may change the same files, and passes the same pull request tests. No level changes tests or rules.
- Level 3 first decides whether the ticket is wrong. A wrong ticket is corrected and starts again at the formal review; only a clear, hard ticket is coded (P). A ticket comes back this way once; the second time the owner is told.
- Level 3 runs on the owner's subscription. The money for Haiku has a limit that a script counts; more needs the owner's yes.
- The scoreboard shows, per level, tickets passed and tokens used.

**LFR-006 Pull request tests** (extends FR-009; Owner: scripted tests incl. browser and accessibility). In this order: only the named files changed, tests and rules untouched; style and types; unit tests; scenario checks, in a browser for pages; accessibility for pages; keys, licences and personal data. A test that does not apply to a product type is listed as not applicable, never skipped silently.

**LFR-007 Coding rules** (extends FR-005; Agreed). Every code rule is checked by a script, built into a template or decided in the ticket. Any other rule is on a "not checked" list the owner can see. Each product has one page of context for the coder. The coder never writes or changes the tests that decide on its own work; the architect writes the scenario checks for the first product. `LIFECYCLE.md` counts as a rules file, so a change to it waits for the owner (P).

**LFR-008 Merge and UAT** (replaces FR-010's preview and automatic release; Owner). A change that passes all tests merges without the owner and is deployed to UAT. The list of changes that wait for the owner (FR-009, DFR-007, DFR-008, U-39) stays.
- Edge (P): when the deploy to UAT fails, the merged change is undone automatically and the ticket goes back to the coder as one fix try. Replaces FR-011.
- Edge: a merge held by a stop is not deployed until the owner restarts (as U-38).

**LFR-009 UAT for data** (replaces DFR-006's production run after merge; Agreed). A merged data change runs against UAT storage, never production. Production runs only at a release. Until UAT storage exists, data tickets do not enter the line.

**LFR-010 Findings** (replaces FR-002's automatic ticket and U-15; Agreed). Testers test UAT, not the live product, and get no code. Every finding goes to the architect. It becomes a ticket only when a script can repeat it. What the specification does not cover goes back to design. The rest is closed with its reason; a repeated false alarm is linked to the closed one.

**LFR-011 Release** (replaces automatic release, U-07; Agreed for the first product). The owner says yes to each release after opening UAT; a script releases. Letting a script release alone needs a new decision of the owner.

**LFR-012 Undo a release** (Agreed). One scripted command returns the product to the previous version. It is tried on UAT before the first release. The owner decides when it runs on production (P). It does not restore deleted data (DFR-008).

**LFR-013 Watch on production** (Agreed). Once a release exists, a script watches the live product and files a finding. A bug found after a release becomes an urgent ticket at the front of the queue (U-26, unchanged).

**LFR-014 Scoreboard** (extends FR-015; Agreed). By script: tickets merged at the first try; reworks and fix tries per ticket; tickets to the architect; findings a script could repeat; faults found in UAT and after a release.

**LFR-015 Keep the line honest** (Agreed). Before the first real ticket the line rejects four planted faulty changes. The first twenty tickets and the planted faults are kept and run again when a rule, the coder setting or the model changes. When the same kind of fault fails two tickets, the architect proposes one new check.

**LFR-019 Many issues at once** (Owner, 27 Dec 2026: "My goal is to have the assembly line running for as much issues as possible at the tkme"). Every issue whose blockers are merged starts by itself, up to a number the product's settings name. Two issues that change the same file never run at the same time. This replaces "one ticket per repo at a time".

Unchanged: free quota only, pause and stop.

**LFR-020 One run builds the whole backlog, by a plan** (Owner, 27 Dec 2026: "Lets think of all issues as elements of whole product or sql query plan"; "one assembly line run should be one gothub action, the same as one sql query"; "one run is done once all issues ar completed/closed").
- After the import a script makes the plan of the backlog: which issues really need each other, what is written side by side, what goes live together. The plan is made before anything runs, and the owner can look at it.
- From the plan a script writes the product's own workflow. It holds all issues. One run of it works through all of them and ends when every issue is closed.
- A large backlog may run in parts (Claude, 29 Dec 2026). The architect names issues or modules; a script adds everything they wait for. The run holds that part and ends when its issues are closed. The plan, the run and its report name every open issue that is left out.
- This replaces one run for each issue (LFR-019). Unchanged: two issues that change the same file are written one after the other; free quota only; pause and stop.

**LFR-021 No questions to the owner, and all tests before the run** (Owner, 27 Dec 2026: "remove my answer requests"; "all tests which are going to be run against" are built with the workflow; "Bablog, assrmbly line, execution plan, tests are developed by claude").
- The run asks the owner nothing. What waited for the owner in LFR-008 is written by the architect (rules, workflows, secrets, existing tests, settings) or protected by a script (stored data: copy before, check after, copy back). To the owner stay: money, accounts, keys.
- The workflow is written only when every open issue of its part has its scenario check.

**LFR-018 Development phase: production is also UAT** (Owner, 26 Dec 2026: "prod is also uat"). It holds for every product until the owner names its first official release. Until then:
- LFR-008: a change that passes all tests merges and goes live the way the product deploys today. Where a requirement says UAT, read the live product. There is no second environment and no release approval per change.
- LFR-009: a merged data change runs on production. Changes that delete or rewrite stored data still wait for the owner, because undoing code does not bring data back (P).
- LFR-010: testers use the live product and get no code.
- LFR-011 is asleep. It wakes, together with a separate UAT, before the first official release.
- LFR-012: the undo is one command and is tried once on each repository before the line runs there on its own (P).
- LFR-013: the watch runs from the first automatic merge, not from the first release (P).

## 5. Verification and acceptance (changes section 4)
- Twenty tickets on one repo, at least 14 without the owner (U-17, U-36), stay.
- **Finished** means live with all tests passed and its main pages open (P). No finding that a script can repeat is left open (P).
- U-35 named a new small web app as the first product. Replaced: the line serves the three existing repositories `zohelo-bi`, `zohelo-data` and `zohelo` (owner, 26 Dec 2026). Their audit specifications and draft tickets are the start.
- Order of building: one real ticket goes through every station by hand first, then the stations are automated one by one.

## 6. Open items
One question stays with the owner, and the line follows the stated rule until it is answered: does the line build what the personal guide asks for without the owner's approval? The approved answer (U-03) stays, but every such item now passes the architect first (LFR-010).

The architect decides in Gate 2: the models and settings of each coder level, how UAT is closed and how testers sign in, the UAT for data, and the size limit of a ticket.
