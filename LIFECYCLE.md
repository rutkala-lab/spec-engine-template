# Development lifecycle

The one workflow for every product and every topic: software, data, reports, documents, plans. The owner described it on 25 Dec 2026 and agreed to the design on 26 Dec 2026.

Gates and locks are in `AGENTS.md`. The tools of each layer are in `README.md`. This file holds the order of work, the stations and who decides what.

**Tokens:** as few as possible at every step. The effort goes into what surrounds the coding: description, specification, tight limits, then tests (owner, 26 Dec 2026).

**Goal:** all work with AI at the highest quality. No hallucinations, no simplifying, no assumptions. Proper planning, research and design.

| Step | Who works | Ends with |
| :--- | :--- | :--- |
| 1. Idea | The owner gives the idea, Claude researches it | A closed brief |
| 2. Prototyping, design only | Architect | Closed specification; design and full backlog that pass every script |
| 3. Assembly line | Scripts, and coders at three levels, the cheapest first | A merged change, deployed to UAT |
| 4. UAT | Tester agents acting as business users | Findings |
| 5. Production | A script releases | A release, which the owner judges live |

**Development phase (owner, 26 Dec 2026): production is also UAT.** Until the first official release of a product there is no separate UAT and no release step. A merge goes live as the product deploys today, a script opens its main pages, and a failure is undone. Testers use the live product. Steps 4 and 5 below describe the time after that. Only the release check of step 5 comes earlier too: when the run of a backlog, or of a part of it, has ended, and before the owner hears that the product is ready to try (Claude's rule).

## Who decides what

The architect decides technical and infrastructure choices, writes each one down with its reason, and reports it. The owner can overrule any of them.

**Claude takes every decision that it can recommend itself** (owner, 29 Dec 2026: "I want you make all recommended decisions. I will.not review before release"). That includes what the product must do when neither the input nor the research answers it, the brief, the specification, the look of a website, a change to a closed specification, and the release. No step is left out for it. Every decision is written down with what was decided, why, the date and a link, and Claude can change it later.

**Only the owner decides:**
- Money above the limits the owner has set.
- New access: accounts, keys, rights.
- Deleting something for good.
- Contacting people.
- Making a private repository or private data public (Claude's rule: the owner's words do not clearly cover it).

**A fact that only the owner knows is never guessed.** It is marked unknown and stays out of the product until the owner gives it. For an existing product that holds for every fact about the owner and how they use it.

**No decision of Claude is written down as the owner's.** Words that cover many decisions, such as the ones above, are no yes to one text and never stand as its approval. Nothing says that the owner read, reviewed or approved a text when that did not happen. An approval that the owner really gave stays as it is.

The record of the specification opens with the weak points: the architect's own proposals, how many requirements neither the owner nor a source from outside asked for, facts not checked, rules no script checks, places where the brief and the market disagree. It names everything the product will delete for good, make public, or send to people.

**The owner judges the live product.** What they say about it goes into `LESSONS.md` and the backlog of the product, in their own words.

### A second reader

The two rules on the owner's words and on the way back are Claude's, not the owner's, because nobody looks at the text before a release.
- **A second session that did not write the specification compares it with the owner's own words** before the step closes, and compares the finished product with them before a release. `owner-check.md` holds each point the owner made, with the exact words, the link, and the requirements that do it (`templates/owner-check.md`). A point that is not met keeps the step open. A script refuses the specification without this file, and the release without the second comparison (step 5).
- **A second session tries to disprove the research** before that step closes (step 2, point 3).
- **A second session that did not build the product reviews its code for security** before a release (owner, 30 Dec 2026: "go", for this and the next point), over all chapters of OWASP ASVS 5.0 (`templates/security-check.md`). A high or medium finding is fixed first.
- **A second session that did not write the texts compares help texts, pages and documents with the finished product** before a release and tries what they say (`templates/text-check.md`). A wrong text keeps the release back.
- **Every release needs a way back that was tried.** The line refuses a released product without it (`undoTried` in its settings).

The design and the backlog need no decision of this kind. The owner gets a report with pictures of the main screens, and work goes on without waiting for an answer.

**The look of a website** is decided before the backlog is written. A second session that did not make the design compares pictures of the main pages, on a phone and a computer, with the specification (`templates/look-check.md`), and the decision links it. This is Claude's rule: it takes the place of the owner's yes to a clickable sample. A sample may still be made as a throwaway trial where pictures do not answer a question. It shows the look and the way through the pages, not a smaller product, and the specification stays complete.

**The run of a backlog asks the owner nothing** (owner, 27 Dec 2026: "remove my answer requests"). The closed specification covers the issues that build it. What used to wait for the owner is handled like this:
- Rules, workflows, secrets, existing tests, test and release settings, and a licence that is not on the allowed list: no cheap model may change them. The architect writes them, and they pass the same tests.
- Stored data: a script saves a copy before the change, checks the tables after it, and brings the copy back when the check fails. Until a product has this step, such an issue is written but does not go live.

**Claude develops the backlog, the assembly line, the execution plan and the tests** (owner, 27 Dec 2026). The cheap models only write the code of the issues.

## Newest versions

**Every product works with the newest version that the lab has tested and recommends**, of this workflow, of the assembly line and of every shared part it uses (owner, 29 Dec 2026). `VERSIONS.md` names them. A newer commit that is not recommended is not taken.

- **When.** At the start of each piece of work, and before each run of a backlog, a script compares the product with the list (`tools/versions.mjs`). What is behind is raised first, in a pull request of its own with green tests.
- **Never in the middle of a run.** A run ends with the version it started with.
- **This workflow** has no version to raise: every product links to it on `main` in its `AGENTS.md`, and a change counts from the next step of the product on.
- **The lab announces** each change of this workflow and each newly recommended version: what changed, the commit to use, who has to act, and how urgent it is.

## 1. Idea and brief

An idea starts with a few sentences of the owner, or with a discussion in the ideation tool when the owner wants one. Claude researches it and writes a brief with seven parts (`templates/brief.md`). The brief is scanned for personal details before it is filed as `ideas/<topic>.md`; if any are found, nothing is filed until the owner answers. The initial specification starts only after the brief is closed by the words of the owner or by a recorded decision. The architect writes the product card from it.

**Claude researches every brief alone.** It makes several separate web searches, also for what speaks against the idea, and opens each source before a fact goes into the brief. What it could not find or check stands in the brief under "Open questions". The owner is not needed for the research. Claude does not operate Google AI Mode, because Google forbids automated access to its search without its permission (`templates/brief.md`).

## 2. Prototyping: design only

Everything made here is a document or a throwaway trial, never the product. Always in this order. A script holds the architect to points 1 to 7 (`src/gates/`): each step leaves its file, a later file is refused while an earlier step is open, a change to an earlier step opens every later one, and one pull request closes one step. What the script cannot see is under "Not proven or not decided".

1. **Input.** A new product: the closed brief. An existing product: a review of its whole repository and all its issues (below).
2. **Initial specification**, from the input alone. It names every module of the product and what each one does. Nobody approves it; it shows what to research.
3. **Research on every module** of the initial specification (owner, 26 Dec 2026). Four topics each: the products that solve it, with their features; proven practices and known mistakes; the standards that apply; layouts and UX/UI, down to screens, charts and states. A topic that does not apply to a module says why. Every fact carries a link, a date and the quoted words. A script opens every link on GitHub and looks for the quote (`templates/research-links.yml`); what it cannot open is marked "not checked". Its report `quotes.md` stands beside the research, and the step is refused without it, or while a quote is not on its page. Facts in the brief go through the same check. A second AI session, which did not write the research, tries to disprove each finding and writes the result of each into `research-check.md` (`templates/research-check.md`). A script refuses the step while a finding is missing there or stands as wrong.
4. **Open questions**: what the product must do, only where neither the input nor the research gives the answer. Each ends in one of three ways: the owner has answered it, with the link; Claude decides it, with the reason; or it is a fact only the owner knows, and stays unknown and out. **A module that is not needed is dropped here** (Claude, 31 Dec 2026): a line `Dropped: <module>` stands below the answer or the decision that says why. The initial specification and the research stay as they are, because they show what the decision rests on.
5. **Full specification** (Gate 1). A modern, complex product with many modules and features, even when the idea is a simple tool. Research may add modules; an added module is researched too. A dropped module has no functions; a script refuses the specification when it still has some. Its sections follow ISO/IEC/IEEE 29148:2018 (`.spec-engine/STANDARDS.md`); a script refuses it when one is missing or empty. Its functions are one tree: core, modules, features, requirements. Every requirement names its source, so every issue leads back to a finding, an earlier issue, the owner's words, the existing product or a marked proposal of the architect. A script refuses the backlog when a source or a topic is missing, and counts the proposals.
   - **Standard elements** (owner, 28 Dec 2026: whatever the product is, nothing mandatory may be missed). The specification is compared with stored lists in `elements/`: one for every product, one for its type, one for its platform. Each element has a requirement here, comes from another product of ours, does not apply, or is not needed; the last two need a reason, and the record of the specification names them. A script refuses the specification while a mandatory element has no answer (B-14). The lists are made by research, with a quote and a link for each element. When a product type has no list yet, the list comes first. The research of point 3 already covers every element of the lists.
6. **Feasibility study, then design** (Gate 2). The study (owner, 28 Dec 2026) comes first, because an issue names exact files and these depend on it. Every feature, and every requirement on the whole product, gets one way: build it, reuse it from a product of ours, or take a part of others. The architect compares fit, licence, cost, upkeep and what happens when the part disappears. **No way removes anything from the backlog**: a script refuses the design while a requirement has no way (B-15), and what is reused or taken still has an issue that connects and tests it. Money is the owner's to decide. **The riskiest part is proven before the design closes** (owner, 30 Dec 2026: "go"). The architect names the one part that would cost most if it did not work, and a throwaway trial takes it from start to end, as close to the place where users have it as can be. When the trial fails, the design changes and the next one follows. A script refuses the design without a trial that worked (`templates/risk-trial.md`). It changes nothing in the order of the build, which only the dependencies decide. Then the design: architecture, tools, data and UX/UI: every screen, with its empty, loading and error states.
7. **Full backlog** (Gate 3). **Every issue is as small as it can be** (owner, 28 Dec 2026): the coder writes one file for at most three scenarios, or two files for at most two (rules T-01 and T-02), and the check stays short (C-04). A script counts this, and one issue that is too big refuses the whole backlog. A larger issue is never let through: it becomes several that wait for each other, cut where one function or one file ends. More issues cost nothing, because the plan of the run orders them. The number of a check is known only when it is written, so the script counts again before the run and before an issue is asked. Every feature as issues in the strict format, each with scenarios, ordered in releases. Release 1 is usable on its own. Nothing is left out. **Every issue keeps the structure of the product** (owner, 26 Dec 2026: critical): it names one module and one feature, and builds only requirements of that feature, or requirements on the whole product such as speed and security. Inside a release the core comes before the modules, and the core never waits for a module or depends on one. A script refuses anything else, and prints the backlog as a tree (core, module, feature, requirement, issue). A large product may write and close its issues one release at a time. The specification and the design still cover the whole product, and a file names the later release of every requirement that has no issue yet. A script refuses the backlog when one is missing (owner, 29 Dec 2026).
8. **Which line.** The architect decides whether the product runs on the existing line with its own settings or needs a dedicated one.
9. **Review of all issues**, before the backlog is closed (owner, 26 Dec 2026), against one written list of mandatory rules: `ISSUE_RULES.md`. Every rule has a number, there are no exceptions, and a refusal names the rule.
   - By script, over the whole backlog: every rule of the list whose number does not start with R. The one thing that has to wait for the line is whether the issues it waits for are merged (F-15).
   - Then (architect's proposal) one AI session that did not write the issues reads the backlog and the specification once. It looks for what a script cannot see, rules R-01 to R-07. For an existing product it also reads the repository. It only writes notes; the architect answers each one.
   - The architect corrects the issues here. The backlog is closed only when no script fails and no note is unanswered.
   - Issues written or corrected later (a UAT finding, a production bug, an issue back from "to architect") pass the same scripts before they enter the line, without the AI reading. When they change the closed specification, that step is opened and closed again.
10. **Import into GitHub Issues** (owner, 27 Dec 2026: part of the lifecycle, nobody asks him). The closed backlog is the go. Once it is on the main branch, a script makes one issue from every entry (`templates/import-backlog.yml`); it leaves existing issues alone and starts no coding. Then the old issues the new ones replace are closed, as the backlog says.
11. **All tests** (owner, 27 Dec 2026: developed before the run). As few as possible are written by hand (owner, 27 Dec 2026: automate what can be automated, no AI where it is not needed). An issue that the existing checks already decide gets none. Where a page, a saved file, a command or a function shows the result, the backlog holds the exact steps, and one shared program of the product runs them all. Claude writes a check by hand only for what that program cannot do, and never codes an issue once just to try its check. The method is in `CHECK_GUIDE.md`. A script refuses a check that passes on today's code, leaves out a scenario, or does not hold the result of an example. A test uses only the files of its own issue, what is on main today, and agreed names; what several issues do together is tested by the group test of the round. **Agreed names:** when an issue uses a file that another issue writes, the architect first writes the names, inputs and answers of that file into `.assembly/agreed/`. Both coders get it, so both issues can be coded in the same round. **A changed pass condition is reported** (owner, 30 Dec 2026: "go"). Claude may change what a test asks for, also after it failed, and never only to let a change through. Each such change stands in `test-changes.md` with the condition before, the one now and the reason (`templates/test-changes.md`), and in the next report to the owner. A script refuses the release while a test that changed or went away is missing there.
12. **Execution plan and workflow** (owner, 27 Dec 2026: like the plan of a query, dedicated to each product). A script reads the backlog, sorts every "blocked by", and writes one workflow with all issues (`build.yml` in the product). It refuses while one test is missing. **A large product may run its closed backlog in parts** (Claude, 29 Dec 2026). The architect names issues or modules, a script adds everything they wait for, and only the tests of that part must be there. The plan, the run and its report name every issue that is left out. Fewer issues run side by side than in one run of everything, so a part is chosen only when writing all tests first would hold up the whole product. **Every plan holds the hierarchy of the issues** (owner, 29 Dec 2026: mandatory, "To make sure we run as much issues as possible at the time"): `.assembly/plan.md` in the product shows which issue waits for which, how many can be worked on at the same time at each step, and which issues hold back the most others. **Only the dependencies decide what is worked on** (owner, 29 Dec 2026), inside a part too: every issue that waits for nothing is in work, also one that Claude writes, and no topic, module or release goes before another. An issue joins the round as soon as the last one it waits for has passed. Only where a technical limit forces an order, the issues with most others behind them go first. A link between two issues stays only for a reason: they change the same file, or one needs what the other makes. With `oneRun` in the settings of the product nothing else starts issues: outside the run, one starts only when a person names it.

**An existing product starts here, at step 2** (owner, 26 Dec 2026, for the three zohelo repositories and all similar cases). It has no separate brief (owner, 29 Dec 2026). The review of the whole repository and all issues takes its place. It opens with the seven headings of the brief, filled from the repository, the issues and the owner's own words, each with its source; what no source answers stands under "Open questions" and goes to point 4. Then it names the modules, rules, decisions, known faults and wishes. The rules of the review are in `AGENTS.md`, 3b. An earlier description is input and is checked against the code. Then points 2 to 12 above, with two additions:

- Every requirement says whether it is built, to change or new. A built one names what exists, needs no issue, and stays in the tree.
- After the full backlog, it is merged with the current one. Every open issue ends in one of three ways: covered by a new issue, rewritten in the strict format, or proposed for closing with the reason. A script checks that no open issue is left out (architect's proposal).

**A product that did not follow the steps goes back to the first step without its proof** (owner, 29 Dec 2026). A new product goes back to the brief when that is missing, an existing one to the review. Every later step is opened and checked again, also when its file is there already: what holds is kept, what is missing is added, and the step is closed with the day on which this was done. No date, approval or check is written down that did not happen. An approval counts only for the step and the text it was given for.

**What works stays online.** Until the product has caught up, only faults that do harm are repaired: those that harm users, lose data or open a security hole, a used part with a known security fault included. Each repair is written into the review or the backlog afterwards. Nothing new is built.

**A small change goes through every step too, with less text** (owner, 29 Dec 2026). It uses the change folder of the product, and a script opens the steps again because their files change.
1. *Input:* what is wanted, in the owner's words or a finding, and which files and issues it touches.
2. *Initial specification:* the module it belongs to. When no module fits, the change is not small.
3. *Research:* the four topics for what changes. A finding that is there already and still holds is named again; a topic that does not apply says why.
4. *Questions:* only what is still open, or "none".
5. *Specification:* the changed requirements, compared with the standard elements they touch and with the owner's words. The decision names the difference.
6. *Feasibility and design:* the way for each changed requirement, and every changed screen with its states and a picture. The riskiest part of the change is tried; what runs already is tried where it runs. The owner gets a report; a changed look of a website needs its pictures checked and a decision.
7. *Backlog, reading, import, tests, plan:* the same rules and the same scripts, for a few issues.
8. *Assembly line, test users, release, lessons:* unchanged. The test users get the tasks that the change touches. The second sessions of the release read what changed since the last check and what that touches; the first check of a product covers all of it.

Each product is specified on its own. What another product needs from it is no input (owner, 26 Dec 2026, about zohelo-data).

A trial answers one design question. Its code is thrown away, no issue lists a trial file, and it never touches production storage.

## 3. The assembly line

**One run builds the whole backlog** (owner, 27 Dec 2026), or one part of it (step 2, point 12). The product's own workflow holds every issue in rounds. A round takes the open issues, those that hold up most others first. An issue is written only when everything it needs is written or has passed in the same round, and then on top of it, so one round can go through six steps of a chain. A round writes and tests many issues side by side, tests everything that passed together, and brings it live in groups. A group that fails comes back, is halved until the issue that broke it stands alone, and the others go live without it. Issues that only pass together say so in the backlog (`lands_with`, rule B-17) and are tested and go live as one. A script also makes small faults in the new code on purpose; a check that misses most of them goes to the architect. Stored tables are marked before a change, checked after it, and come back by themselves when something is lost. A product says how long building them takes. Up to 30 minutes they are built for whatever is ready. A longer build happens at most once in a round, and only when 40 written issues need it, no other issue of the run can join them, the free limit of the day is used up, or no round is left; when the build names the table that broke, only its issue goes back. What a round leaves open goes on in the next one. The run is done when every issue of its part is closed, the backlog when every issue is. When the free limit of the model is used up, what is finished still goes live, and the line starts the next run for the rest by itself.

The stations below are the way of one issue through a round. A single issue can still be started alone. Stations 2 and 3 repeat the reviews of step 2 above with the same scripts, because issues merged earlier change the code. No AI reads the issue again.

1. **One issue** from the backlog. The architect writes every issue and, before the run, its exact steps or its scenario check.
2. **Formal review**, by script: rules F of `ISSUE_RULES.md`.
3. **Technical review, then architectural review**, by script.
   - Technical: every scenario has its check, which runs and fails before the coding. It is small enough for a lower model (rules T).
   - Architectural: it stays inside the closed design (rules A).
4. **Coding, then the pull request tests.** The cheapest coder starts (levels below). Every code rule is checked by a script, built into a template, or decided in the issue; any other rule goes on a visible "not checked" list. Each product has one short page of context for the coder. Scripts, not AI, accept or reject the pull request (on the first 20 issues an AI also reads it and only writes findings), in this order: only the named files changed, tests and rules untouched; style and types; unit tests; scenario checks, with Playwright for pages; accessibility; keys, licences and personal data.
5. **Merge and deploy to UAT**, without the owner. A failed deploy to UAT is undone automatically and costs one try.

**Rework.** A failed review sends the issue to rework. After two reworks, counted across all reviews, it is marked "to architect". A reworked issue starts again at the formal review. A rework may correct the format and names, never the requirement, the scenarios or their checks.

**The coder is Haiku on the Claude platform** (owner, decided 28 Dec 2026). It gives at most three answers to an issue, in every product. After the third the issue is taken as wrong: it goes to the architect, who corrects it before anybody is asked again. A product names the model and its limit in dollars in its settings (`coder`). Each job signs in with GitHub's word for the run, so no key is stored. A script counts the money over all runs, and the limit stops the coder. The first limit, more money and a dearer model are the owner's decision. A run inside the limit needs no yes, the first one included.

**Three levels of coder** (owner, 26 Dec 2026). Every issue starts at level 1 and moves up only when the level below has used its tries. One exception (architect's proposal): an issue that divides a file above the size limit starts at level 2, because level 1 would have to send the whole file and get it back. A Python file is first divided by a script without any model: the architect writes into `.assembly/agreed/` which names move to which new file, and the script moves them as they are, or says why that would change what the program does. Such an issue changes no behaviour; its proof is that every definition is the same as before and is still found. All levels work from the same issue, may change the same files and pass the same tests.

| Level | Coder | Tries | What it does |
| :--- | :--- | :--- | :--- |
| 1 | Haiku, one request of our script | 3 | Returns the files, nothing else. The line's own tests find the faults |
| 2 | Haiku, for an issue that divides a file | 3, only for an issue that divides a file | The same as level 1 |
| 3 | Claude, on the owner's subscription | 1 session | First decides whether the issue is wrong. If so, corrects it and sends it back to the formal review and level 1. Codes only when the issue is clear and simply hard. Its files wait in `.assembly/solved/<issue>/`; the next round tests and lands them like any other answer. When Claude corrects such a file before it is live, the next round takes the new one |

A product without the setting `coder` still uses the free Google models that levels 1 and 2 had before, with six and two tries. No product of the owner does so any more.

When level 3 fails too, the issue stops and the owner is told.

**To architect.** The issue leaves the line and the owner gets one notification. The architect rewrites it, splits it or changes the design. In the run of a backlog there is no notification; the next round takes the corrected issue. Coding it is allowed only as level 3. A design change is reported to the owner.

**Scenario checks** are test files in the product's repository, written before the coding by the architect for the first product. The coder never writes or changes the tests that decide on its own work.

**Keeping the line honest:**
- **By hand first.** One real issue goes through every station by hand before the workflow is automated, station by station.
- **Planted faults.** Before the first real issue, the line must reject four faulty changes.
- **After a change of the line.** The planted faults run again whenever a rule, the coder setting or the model changes. Whether the change helped, the next 100 issues show (step 6).
- **Repeated faults.** When the same kind of fault fails two issues, the architect proposes one new check. For an issue it becomes a rule in `ISSUE_RULES.md`.
- **Scoreboard**, by script: issues merged at the first try, reworks and fix tries per issue, issues sent to the architect, findings a script could repeat, faults found in UAT and after a release.

## 4. UAT

A permanent copy of the product at its own address, updated after every merge, separate from production and closed to the public. Scheduled tester agents each get the address and a brief (who they are, what they try to do, what they report), and no code. Every finding goes to the architect first. It becomes an issue only when a script can repeat it. What the specification does not cover goes back to design. The rest is closed with the reason.

## 5. Production

Every release, the first one included, goes out by script when every test and the tester agents on UAT find nothing open, the second reader finds no point of the owner unmet, and the way back was tried. The owner gets a report and judges the live product.

**The release check** (owner, 30 Dec 2026: "go" to a proposal with five points: this check, the security review, the comparison of the texts, the trial of the riskiest part and the report of changed pass conditions; how each is done is Claude's decision). Every release proves the same fixed list of test types on the commit that goes out: rules, unit, scenarios, the whole together, stored data, accessibility, speed, the real environment, the way back, test users, the owner's points (`templates/release-check.md`). The real environment is the product as users get it, on their kind of device, with real accounts, hardware and data. A type that does not apply says why; six of them always apply. With the security review, the comparison of the texts and the changed tests that makes four files in the change folder. A script (`src/release/`, workflow `templates/release-check.yml`) refuses the release while one is missing, while a run on GitHub that is named as proof did not pass, or when the product changed after it was tested. After a correction the tests run again, and the second sessions read only the correction. No person approves anything here.

A release that needs one of the decisions under "Who decides what" waits for it. The undo is one scripted command, tried on UAT before the first release (before that, on the live product). Once a release exists, a script watches production and files a finding. A bug found after a release becomes an urgent issue.

## 6. Learning, after every run

Every run of every product ends with this step (owner, 27 Dec 2026), so that each next run starts from better rules.

Every round also says on the page of its run how well the coder worked alone: how many issues it got, how many passed at the first try and within three, why the others did not, and which issues held up most others (`src/round/score.ts`). The workflow is improved round by round until, of the last 100 issues, at least 80 percent pass within three answers and 95 percent of those go live without a correction by Claude; only then do people test the product. Inviting people is the owner's decision.

1. **A script collects** the reason of every failed try of the run and groups them by cause: how many tries, how many issues, whether they passed later, one example.
2. **The script compares** the groups with `LESSONS.md` of this framework. It writes the new causes, and those that came back although they have an answer, into one issue for the architect.
3. **The architect answers each group**, not each failure: a script that repairs it, a hint given before the coder writes, a rule for issues, a better test or a better specification. The answer stands in `LESSONS.md` and works for every product.
4. **The next backlog, or the next part of one, gets no workflow while that issue is open.** A restart of the same run is not held up.

## What the line cannot build

**The steps hold for everything in this repository**: the framework, the line and every shared part (owner, 29 Dec 2026). Together they are one product, with each shared part as a module, so there is one specification. It ends with lessons like every product. A part that moves here from a product is an existing product: the review of its code and issues is part of the input.

One thing differs: the line cannot build itself. The architect builds it, issue by issue from the closed backlog, with the check written first. Its code and workflows are merged without asking when every test is green and they follow the closed backlog, or repair a fault that does harm; a script merges, no AI, wherever GitHub lets it (owner, 27 Dec 2026). What is under "Only the owner decides" waits for the owner.

**This file is changed by Claude too** (owner, 29 Dec 2026: "Yes, and later changes too"): in a pull request of its own that says what changes and why, merged when every test is green, and the owner is told what changed. A change that would take one of the points under "Only the owner decides" away from the owner is not covered and is asked first (Claude's rule).

A shared part goes through the line as soon as the line can take it. Until then the architect writes it in the same way as the line, and the state of the part says so.

## Not proven or not decided

- That a decision of Claude is what the owner would have chosen. A script sees that the decision, its reason and the second reading exist, not that they are right, and not that the second session really was another one. The owner finds out on the live product, so a wrong turn costs more than it did with a yes before the build.
- The specification follows the names and order of the standard's sections. The full text of the standards is paid and was not read (`.spec-engine/STANDARDS.md`).
- The check on the order of the design steps sees files, not thinking. It cannot tell whether the architect had research or another product in mind while writing, whether a source really supports what cites it, whether `quotes.md` was changed by hand after the run, whether the study was thought through before the design, whether a line of the review was written after reading the file, or whether the owner's quoted words are real: the link has to be opened. It binds only where it is a required check of the repository.
- The release check sees that each proof is there, belongs to this commit and, where it is a run on GitHub, passed. It cannot see whether a session really was a second one, whether the named part is the riskiest, whether a trial or a review looked well, whether a run holds every scenario, or whether "same condition" is true. It knows tests by the names of their files, documents only as files, and no exact result that changed in the backlog. It binds only where the workflow that releases waits for it. No product has used it yet.
- The checks on standard elements and on the feasibility study hold for a product that names its lists in `state.json`.
- A list shows what comparable products and standards have on the day it was made. It is no proof that nothing else is worth having.
- Whether strict rules make a lower model good enough. The goal in step 6 measures it, over the last 100 issues. An issue is finished when it is live (after the first official release: on UAT) with all tests passed.
- How often each level of coder succeeds on real issues, and how level 3 starts without a person. In the first round with Haiku (28 Dec 2026, zohelo-data) 23 of 40 issues passed for 0.93 dollars; most of the others failed because of faults in the issue texts and settings.
- How testers sign in to UAT and report. It is tried before the line depends on it.
- For the architect: a UAT for data products.

The approved specifications in `.spec-engine/changes/` predate this file. Until each is changed through its own gates, they stay as they are; where they differ, nothing new is built on the differing part.
