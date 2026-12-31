# Assembly line aligned with the lifecycle: architecture (change to `../assembly-line/02_ARCH.md` and `../data-platform/02_ARCH.md`)

Gate 2 (PLAN), approved by the owner 2026-12-26. Requirements: `01_SRS.md`. What those two documents say stays unless named here.
All decisions are the architect's (**L-n**), with the reason beside them. **[try]** = not proven; section 10 says how it is tried and what happens if it fails.

## 1. Weak points of this design
- Untried: the free quota over a full day of tickets, testers entering UAT, their findings form, and one workflow with several starts on a real repository.
- The coder levels rest on one small ticket. Real tickets are larger, and the numbers will move.
- The size limits for a ticket (L-5) are starting values, not measurements.
- The reviews compare a ticket with files the architect writes. A mistake in those files passes every review.
- Until the first official release a merge goes straight to production (L-20). The tests before the merge and the undo after it are the only protection.
- Undoing code does not bring stored data back.

## 2. The line in one picture
```mermaid
flowchart TB
  B[Whole backlog] --> BR[Same reviews by script, then one AI reading]
  BR -->|faults| AR[Architect corrects] --> BR
  BR -->|clean| OK[Owner approves the backlog] --> I
  I[Issue from the backlog] --> F[Formal recheck]
  F --> T[Technical recheck] --> A[Architectural recheck]
  F & T & A -->|fails| R[Rework by the lower model, at most 2] --> F
  R -->|third failure| X[To architect]
  A --> C[Coder] --> P[Pull request] --> K[Tests by script]
  K -->|fails: script 6 tries, Antigravity 2| C
  K -->|still fails| CL[Claude]
  CL -->|issue was wrong, corrected| F
  CL -->|issue is hard, coded| P
  CL -->|fails too| O
  K --> G{Waits for the owner?}
  G -->|no| M[Merge] --> U[Live, main pages checked]
  G -->|yes| O[Owner] -->|approves| M
  O -->|declines twice| X
  U -->|deploy fails| V[Undo the merge] --> C
  U --> W[Testers] -->|findings| X2[Architect]
  U --> Y[Owner says yes] --> Z[Release by script]
```

## 3. One workflow, several starts (L-1)
Each product has one file, `.github/workflows/line.yml`, which calls one shared workflow of the template at a pinned version. It replaces the planned `build-ticket`, `check`, `merge`, `tick`, `undo` and `resume` workflows. `import` and `intake` stay. Separate files, not starts of this one: `release`, `stop` and `repeat` start by the owner's button, `watch` by an hourly schedule.

| Start | Trigger | Jobs, in order | Secrets |
| :--- | :--- | :--- | :--- |
| A. Reviews and coding | every hour, after a ticket is live, and after a rework or a failed pull request | formal, technical, architectural, rework or coder, publisher | model key only in rework and coder; app only in publisher and state |
| B. Tests and merge | the line's pull request | the tests of section 6, AI reading, merge gate | none in the tests; model key in the AI reading; app in the merge gate |
| C. Live | the merge | the product's own deploy workflow, then open every main page, undo if it fails | the deploy keeps its own keys; none in the page check; app in the undo |

- **Why more than one start:** GitHub counts tests toward a merge only when a pull request or a push started them ([docs](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)), and jobs cannot loop.
- Every start writes its link into the ticket's one status comment, so the issue shows the whole story.
- The GitHub App makes the pull request and the merge, because events made with the default token start no workflow.
- The publisher runs from the main branch and refuses files the ticket does not name. So a pull request of the line can never change the workflow that tests it. The repository's merge rule requires the test job, accepts it only from GitHub Actions, and allows no direct push.

**L-24. How the starts work together** (RUN-101, found in a dry run of the whole line, `tests/workflow.test.ts`).
- **All tries of a ticket run in one start**, up to five, as jobs one after the other (`try.yml`). Only an answer that passes the quick tests becomes a pull request. Reason: a new start for each try costs a queue and a new installation, and nobody needs to read failed pull requests.
- **The code and the test of a try are two jobs.** The first holds the model key and runs nothing of the product; the second runs it and holds no key. The state travels between them as a file.
- **The merge gate looks at every open pull request each time**, whatever woke it: the end of the tests, the product's own check, the owner's review or the hourly run. Reason: a lost event then costs an hour and not the ticket. For the same reason the hourly run continues a ticket whose start was lost, one that waited for the free limit, and a live check that never ended.
- **What broke by itself is not a failed try.** Tests that did not run are started again, at most twice. A start that breaks is tried once more and then goes to the architect.
- **An undo is a pull request** (`line/undo-<issue>`). It is tested against what was finished before, and it does not wait for the owner, because it only brings back files that were live already. The owner's undo is the same program, started with `do: undo` and the number of the issue.
- **One start at a time for each issue** (L-28).
- **Waiting checks are no checks.** Files in `.assembly/proof` are left out when the finished checks run. Without this rule the check of the second ticket would fail the first one.

- **What cannot be tested waits.** An issue that changes data waits until the product names a command that tests data in a throwaway store (`commands.data`), and one that touches stored data until its tables can be compared (`commands.tables`). Other issues do not wait for that.
- **The label `stops the line` and `Blocked by` also hold a ticket the owner starts by name.**

**L-25. Stop switches the workflow off** (CTL-102). One button in any product stops the line in every repository of the organisation: it disables `line.yml` there, cancels its runs and holds a deploy on its way. Restart does it for the product in which it is pressed, and for no other (29 Dec 2026: it can start a paid run): it turns the workflow on, starts the held deploy again and lets the line go on. Reason: a switched-off workflow cannot start by any event, so nothing depends on a program that reads a setting. A cancelled run writes nothing on its way out.

**L-26. The board is an issue, not a GitHub project** (OBS-101). It shows what is at work, what waits and for whom, live issues by module, and the numbers of LFR-014. Reason: a project needs one more key with wide rights and a second place for the state; an issue needs neither and opens on a phone. The state itself stays the label of each issue.
- **The picture of the line** (`src/picture/`, `picture.yml`; owner, 28 Dec 2026). GitHub draws one column for every step of a run, so 13 rounds become a thin line that no name repairs. A script therefore draws where every issue stands. The script is here, once for all products; every product has its own small `picture.yml`, written together with its `build.yml`, and keeps its picture on the branch `picture` of its own repository. GitHub starts it with every run of the backlog; it draws every three minutes until the run has ended. The first job of a run and the board show it; an image is loaded anew with the page, so it moves on although the text of a job does not. It runs outside the run and only reads the product, so it can neither slow the run down nor make it red. **Weak points:** GitHub keeps an image for up to 5 minutes. Between two runs the picture stays as the last run left it, unless somebody starts `picture.yml` by hand; its date says so. It starts its own successor every five hours, because a job may last six at most.

**L-27. Issues without code wait** (DAT-005 moves to release 6). None of the 289 issues of zohelo-data is one; the nine known before belonged to the other two products.

**L-28. Many issues at once** (LFR-019). `atOnce` in the product's settings says how many are in work together, 1 to 20; without it, one.
- **One start hands out the work, and every issue gets a run of its own.** The first only marks the free issues and orders their runs, so it is short and never waits for one of them. It runs after every merge, when an issue goes to the architect, and by a clock. A run is limited to one at a time for each issue.
- **Free means:** every blocker is merged, no issue in work, waiting for the owner, waiting for the free limit or in its live check changes one of the same files, and a place is free. The issue with the longest row of others behind it goes first. Reason: the longest row decides the end. By script over the three backlogs of 27 December: 290, 251 and 182 issues need at least 27, 14 and 20 rounds; with ten places 30, 30 and 21.
- **A start counts as lost** when the issue is marked as in work, its last run has ended, nothing changed on it for 15 minutes, and it has no pull request in tests.
- **The clock is not GitHub's schedule.** Counted on 27 December: the hourly run of zohelo-data never came in six hours, and a schedule for every half hour came five times in a day. So the line also looks again when a workflow ends that the settings name. In zohelo-data that is `Pipeline`, which the product's own clock starts every half hour.
- **Merges stay one after the other, each tested with the newest main branch.** Only the oldest finished pull request takes in the main branch, because each merge makes all others old again. Next step, when this is the slowest station: GitHub's merge queue, which tests several together.
- **The owner's word stays good** when a pull request only takes in the main branch after it. Otherwise he would be asked again after every merge.

**L-29. Any red check stops a merge** (found on 27 December). Issue 4011 of zohelo-data merged with a type error: the product's `check` was green, its `check-portal` was red, and the settings named only the first. The deploy refused the build, the line undid the change, and the old portal kept running. So:
- A failed check of the product sends the change back to the coder, also when the settings do not name it. A workflow of the product that still runs holds the merge, because a later job of it may fail.
- The type check runs already after each answer of the model (`commands.typecheck`), so it learns about the fault before a pull request exists. The command finds the changed files in `CHANGED_FILES`, so that a product of several parts checks only the part that changed.
- The architect names under `Read` the file that declares the types a coder needs. The model had guessed two fields that do not exist.

**L-30. The plan of a backlog, and one run for it** (LFR-020). The plan: `src/plan.ts`, command `plan <backlog.json>`. The run itself is L-31.
- **"Blocked by" says what must be live first, not what must be written first.** A script sorts every link by the files of both issues: they change the same file; one reads a file the other makes; the other makes what every test needs (`first` in the settings); or nothing in common. Only the first three hold the writing up. Counted on 27 December over the 635 links between the open issues of zohelo-data: 108, 74, 19 and 434.
- **Agreed names.** A file that one issue makes and others read is described once in `.assembly/agreed/<its path>`: names, columns, types. From then on nobody waits for it.
- **A round builds on everything written before it, not only on what is live.** Finished issues collect on one branch of the run. Reason: an issue may wait long for its turn to go live, and the next change of the same file would wait with it. With "live" as the base the three backlogs never come to an end by script.
- **At the end of a round the largest complete group goes live:** every issue in it finds all it needs live or in the same group. It is tested as a group, because it goes live as one.
- **By script:** zohelo-data 8 rounds (12 without agreed names, 27 when every link holds the writing up), zohelo-bi 11 (11, 14), zohelo.com 9 (17, 20).
- **A job works on several issues**, as a worker of a database works on many rows. Reason: GitHub allows 256 jobs of a matrix in one run. The run may take 35 days and can be started again 50 times; both are GitHub's documented limits.
- **Weak points:** that two issues without a common file can be written apart is read from the backlog, not proven; the group test finds where it is wrong. A run keeps the workflow it began with, so after a repair of the line a new run is planned from the issues that are still open.

**L-31. The run of a backlog** (LFR-020, LFR-021). `src/round/`, `round.yml`; the command `workflow <backlog.json>` writes the product's own `build.yml`. With names behind a colon it writes one part (`partOf` in `src/round/workflow.ts`); the branch of the run stays while an issue of another part is written and not live.
- **One round:** open, review, six tries, group test, commits, live. Between the jobs many issues travel as one file. A job that holds a key runs nothing of the product, as before.
- **The branch of the run** (`line/build`) is the main branch and one commit for each issue that is written and not live. Git holds the whole state, so a run that broke goes on where it stopped. New label: `line:written`.
- **Every round looks at the facts again.** The plan says which issues belong to a round. What really can be written is decided when the round opens, from what is written by then. What is left goes to the next round, and three more rounds stand at the end.
- **Live in groups of 20** (`group`). Reason: one bad issue takes its whole group back, and every group costs one deploy. A red group is halved, and only the issue that breaks it stays out.
- **The joint test works in portions of 40** and saves after each one. A test that would not end in the time of the job is not begun. Only an answer that passed together with the others counts as finished; the commit says so (`Line-Together`). Every other one is kept, and the next round tests it again without a model. A commit without that word, from an older version, goes the same way before anything of it goes live.
- **Who is to blame.** A red portion is asked again unchanged, and an issue is blamed only when the group is red twice with it and green without it. Otherwise the checks disturb each other: the log names them, and no try is counted. The same holds for an issue alone in its pull request. A test that did not end in time says nothing about an issue.
- **Who is to blame at a landing** (decided by Claude, 31 Dec 2026; the owner chose to build it). The tests job of a group asks a red command of the product again and then on the main branch, in the same job, with the main branch's own packages (`fairly` in `src/check.ts`). A finished scenario check is compared by its cases, not by its words, because a check of the speed prints another number each time. The product's own checks on GitHub are repeated, and then asked by a pull request without any change on a branch `main-check/`, which is never merged. Red with the change twice and green without it: the issue is blamed. Red without it: nobody is, and the landing rests. Red and then green: the group goes on, and one open issue names the test. Reasons: the same machine compares best; only the red test is repeated, which costs less than a second pull request with all tests; stopping for a test that is green the second time would make the line stop more often, not less.
- **How a landing rests and goes on** (decided by Claude, 31 Dec 2026). It opens one issue for the architect, looks at the main branch every three minutes and goes on when something other than a waiting text was merged. Without a change it tries again after one, two and three hours, as far as the time of its job reaches, because a fault outside the product heals without a commit. Then it ends, everything stays written, and the next landing goes on. Reason: a repair always arrives on the main branch, so nobody has to press a button; a test run every few minutes would only cost machine time. When something goes live again, the line closes the issue.
- **What cannot be compared** (a command over 20 minutes, a main branch whose packages do not install, a check that does not start) is judged as before: red in two pull requests.
- **A group with stored tables may be large,** so its pull request gets the time that the job does not need for the build. When its tests do not end, the group is halved and nobody is blamed.
- **When the stored tables are built** (decided by Claude, 31 Dec 2026, issue 236; the owner chose to have the wait repaired). `stored.minutes` in the settings says how long copy, build and check take together. Up to 30 minutes the tables are built for whatever is ready, as often as the time of the job allows. With more, or without the number, builds are saved as before: once in a job, for 40 issues, or when the free limit is used up or no round is left. New for both: the line no longer waits when no other issue of the run that stores something can still be written, because then waiting saves nothing. Reasons: one product needs hours for a build and may start only a few a day, another needs minutes, and only the product knows which it is; without a word from it the careful way stays, so no product has to act.
- **How far a red group with stored tables stays halved** (decided by Claude, 31 Dec 2026, issue 236). One mark in git holds the limit over jobs and runs. It follows the rule for sizes below, and from 40 on it goes away. Before, it was never raised. Reason: the same rule as for groups that store nothing. The mark is not forgotten when the main branch changes, because the line changes it itself all the time, and a build at full size that fails can cost a day.
- **Browser tests in the joint test** (decided by Claude, 31 Dec 2026; the owner chose to find faults earlier). The joint test runs the product's `e2e` command too, so an issue that breaks a page is found beside all others, in one job, and not in a pull request of its own. When the browser tests are red before any answer is added, the round goes on without them: the landing asks the main branch, stops and tells the architect. Reason: else a broken browser test would keep every right answer from being saved. Cost: the command runs at least once for each portion of 40, and a few times more when one breaks it.
- **How large a group is after a fault** (`src/round/size.ts`; decided by Claude, 31 Dec 2026). One rule for groups with and without stored tables: a red group halves the size, a green group doubles it. While the fault is looked for, only the issues of the red group are taken, half of them each time, and a green half does not make the next one larger, because the fault is known to be in the rest. When it is found, the line goes on with half the size that was red. Reason: full size after every fault repeated the whole search for each bad issue, and size one after a fault would need many small groups for good ones. Counted for 16 issues: one bad at the end takes 6 pull requests instead of 9, one at the start 7 instead of 6, two bad ones 12 instead of 17.
- **Issues that only pass together** (`lands_with` in the backlog, `src/round/together.ts`; decided by Claude, 31 Dec 2026, issue 232; the owner chose to build it). The later issue names the earlier one, and the line reads it both ways. They are added, halved, blamed and brought live as one. While one has not passed, the other is kept without a counted try and tested again in the next round without a model. When one leaves the branch of the run, the other leaves it too. Reasons: only the later one names the earlier one, because the import then knows both numbers; at most five go together, because such a group cannot be halved; when it is red, all of them get the failed test and lose a try, because a script cannot see which one is wrong (a file nobody uses is named by the test, but the fault may lie with the one that should use it).
- **No model repairs a group.** An issue that passes alone and breaks the others counts one try and is written again in the next round, with the failed test.
- **Finished lists** (`given` in `src/stations.ts`). A `.csv` or `.json` file of an issue that waits in `.assembly/proof/` moves into the product as the checks do; the coder sees its first rows only. Reason: a list of 1,900 official names is a fact and not code, and a model would invent some of it.
- **One file, several issues.** A waiting file may carry the id of its issue behind its name (`waitingOf` in `src/review/proof.ts`), so two issues can each have a text for the same document. The text of a document is always the architect's; its patch goes away with the commit that uses it.
- **The check is tested too** (`src/breaks.ts`, `tools/breaks.py`). When an issue passed, a script makes up to 12 small faults in its new lines, one at a time, for at most 4 minutes, and runs its check on each. When the check misses more than half of at least 4 faults, the issue goes to the architect with the list. A few missed ones only stand in the log. Reason: a check can pass on wrong code, and no person reads the code; some faults change nothing that can be seen, so asking for all of them would stop good work. Tried on the real sign-in code of a product: 27 of 34 noticed.
- **Nobody is notified during the run.** The run ends with a list of what is open. It is red while an issue is open.
- **A key of the app lives one hour and a round is longer,** so the round makes its keys itself, for this one repository.
- **Workers:** at most 8 in a round. Reason: a run holds 256 jobs of a matrix, and only a few run at the same time.
- **Stored tables** (`stored` in the product's settings, `src/live/stored.ts`). What stores nothing goes live first. Then the issues that change stored tables go in one group: the product marks its tables, the group is merged, the tables are built, and the product names every loss. On a loss or a red build the code comes back by an undo, the tables by their marks, and the group is halved on the next day the tables can be built. When the tables cannot be marked, nothing is merged; when they do not come back, the line stops. The run never holds a key of the storage: it starts workflows of the product and waits for them. The owner is not asked for each such issue (27 Dec 2026). Without this setting such issues wait.
- **Weak points:** the check after the build sees tables, columns, types and rows that are gone, not a wrong value in a row that is still there; that is the work of the scenario checks. Loaders are proven in the temporary store and run again at the next normal load. A step that breaks because of GitHub or a download ends the round red, and the same run has to be started again.

## 4. Reviews by script (LFR-002, LFR-003)
**L-2. The approved design is also machine-readable.** Gate 2 of every product ends with `.assembly/design.json`: its modules (name, folders, which modules it may import), the tools and packages allowed, the names of keys, the tables and data formats. The architectural review compares the ticket with it. Reason: a script cannot compare a ticket with prose.

**L-3. The ticket format gains three sections:** `Module` (one name from `design.json`), `Uses` (tables, tools, packages, keys) and `Read` (existing files the coder needs to see). Every scenario also gets an `Example`: exact input and exact result. The formal review refuses a scenario without one, and the technical review looks for its result in the scenario's check. `Blocked by` now means merged, not released.

**L-4. Scenario checks are written before the ticket starts**, in `checks/<ticket id>/`, one test per scenario, named with the scenario id. They use the product only from outside (page, HTTP, command, produced file), never its inner code. The technical review runs them on the main branch. Each must run and fail on its assertion; a check that crashes, is skipped or passes already fails the review and goes to the architect at once, because a rework may not touch checks. Checks of tickets not yet merged run nowhere else. **Changed after trial 3:** a product may keep its checks in its own folders (zohelo-data: `ops/proof`, `portal/app/proof`, `portal/worker/proof`). A file directly in a subfolder there is a scenario check even when the ticket lists it as new: the architect writes it, the coder reads it and may not change it. The check starts with the exact promise of the ticket in words, every sentence of it has a case, and every rule has a second example that the ticket does not give. **Where a check waits (REV-102):** in `.assembly/proof/<its later path>`. Reason: a check that fails by design may not lie on the main branch in its own place, because the product's tests would fail for everybody. The publisher moves it, unchanged, in the pull request of the ticket; any other change to a check waits for the owner. A check prints one line per case (`ok` or `FAILED`, scenario, words) and then `<n> cases, <m> failed`; anything else counts as a crash.

**L-18. The reviews run twice, with the same scripts (LFR-017).** First over the whole backlog at the end of design, by one command; then on each ticket when it enters the line. Reason for the first: a fault found there is corrected once by the architect who still knows the design, and costs no rework and no coder tries. Reason for the second: merged tickets change the code. The second costs no tokens.
- **Scenario checks are written after the approval and before the run, for the whole backlog** (owner, 27 Dec 2026; before: per release). The owner may still change the backlog until the approval, and early checks would be written twice. So the backlog review looks at the examples, and the script that writes the workflow asks for the checks.
- **The rules** are written once, in `src/review/rules.ts`; `ISSUE_RULES.md` is printed from it and a test compares the two. A test breaks every scripted rule once. Reason: a list next to the code would drift from it.
- **`Started by`**, a new part of the ticket, says what starts a new program (F-14). Reason: in the first full backlog (zohelo-data, 286 tickets) two AI readings found programs that pass their own test and that nothing ever starts.
- **The AI reading** gets the specification, the backlog, the design and, for an existing product, its repository, not the conversation that made them. Every note names the ticket and quotes the words. Reason: the trial ticket passed every rule we had and could still be read in two ways (`trials/coder/RESULT.md`). On the first product it wrote 65 notes on 286 tickets in two readings, and every one led to a change or an answer.

**L-5. Size limit:** at most 5 changed or new files, 6 scenarios, and 60 KB of files for the coder to read. Starting values; the scoreboard shows whether to move them.

**L-6. Rework:** the lower model gets the ticket and the list of failures, and returns the ticket. A script refuses it if the requirement ids, the scenarios or the goal changed. The ticket then starts again at the formal review.

| Review | Existing code | New |
| :--- | :--- | :--- |
| Formal | `formalReview` in `src/review/formal.ts` | blockers count when merged; the new sections |
| Technical | none | L-4, L-5, `Uses` exists or is declared |
| Architectural | `matches` in `src/merge/classify.ts` | files inside the module; `Uses` inside `design.json` |

## 5. The coder (LFR-005, LFR-007)
**L-7. One contract for every coder:** in go the ticket, the files under `Files to change` and `Read`, the product's context page, the code rules, the scenario checks to satisfy, and after a failure the last answer and the failed checks; out come whole files, or "cannot be done" with a reason. The default environment is a GitHub Actions job. The coder writes files and does nothing else: installing, testing, committing and merging are scripts, which use no tokens.

**L-8. Three levels (LFR-016).** Since 28 Dec 2026 Haiku on the Claude platform is levels 1 and 2 (owner; LIFECYCLE.md, "The coder", and `src/claude.ts`). The table and the reasons below are the measurement of 26 Dec that chose the free Google models before it (`trials/coder/RESULT.md`); they hold only for a product without the setting `coder`.

| | 1. Our script | 2. Antigravity agent | 3. Claude |
| :--- | :--- | :--- | :--- |
| How | One Gemini request per try, whole files back | Agent `antigravity-preview-09-2026`; files go in inline, changed files are read back | A Claude session of the owner's subscription, on the ticket's branch |
| Model | Tries 1 and 2: `gemini-3.5-flash-lite`. Try 3: `gemini-3.8-flash`, thinking low | Default; naming `gemini-3.8-flash` stopped it from starting | Chosen by the architect |
| Runs the checks itself | No | Yes, in Google's sandbox | Yes |
| Tokens measured | about 1,500 a first try, 2,250 a repair | 47,448 and 140,950 | not measured |
| Free limits, from the owner's table | 500 requests a day (Flash-Lite), 20 (Flash) | 100 requests a day, 100,000 tokens a minute | the subscription |
| Locked down | Holds only the model key | Only the code tool, network off, token cap, time limit, no key of ours | May change only the ticket's files; same tests and merge gate |

- **Why try 3 changes the model:** the cheap model repeated its own mistake in 10 of 10 repairs when the ticket was unclear. The stronger one repaired it in 2 of 2.
- **Why every scenario needs an example:** with an example of the exact result in the ticket, the same cheap model repaired the same mistake in 9 of 10.
- **Why thinking is low:** in single runs the stronger model used 5,175 to 11,819 tokens at its default and about 1,550 at low, and passed. Its paid price doubles on 1 January 2027 ([prices](https://ai.google.dev/gemini-api/docs/pricing)).
- **Why no ticket starts at level 2:** all three tries of level 1 cost about 6,000 tokens, one Antigravity run at least 47,000. Guessing which ticket is hard saves nothing until the scoreboard shows otherwise.
- **A busy model** (error 503, seen in 4 of 22 requests of one run) is asked again after a wait. It uses no try and no tokens.
- **Level 3 [try]** starts by hand at first: the ticket is marked `for-architect` and Claude is started on it. No schedule looks for such tickets, because an empty look also uses the subscription. How to start it without a person is decided after the first real case.
- **Weak point:** at level 3 Claude wrote the checks and may write the code. So the checks may not change in that pull request; a wrong check goes back through the reviews with its ticket.

With the network off, the Antigravity agent cannot install packages, so it may only be able to run part of the tests; the line's own tests decide in any case.

**L-20. What the coder gets and gives back** (trial 3, `trials/by-hand/RESULT.md`). Nothing here depends on the product.
- The answer has one named place for every file of the ticket. So no file can be forgotten and none can be added.
- A file up to 8 KB comes back whole. A longer one comes back as edits, each with the old lines as they stand in the file and the new ones (`find`, `replace`); by line numbers a small model missed the place by a few lines and left broken code (third trial, 27 Dec 2026). Of a long document only the headings and the lines around the names of the ticket's files are sent.
- **The architect writes the text of a document**, together with the scenario checks. The coder does not get the document. Reason: of 7 answers that passed every test, 3 wrote something untrue there and none explained the change, and no script can see that.
- A script makes the form before the tests: order and place of imports, unused imports, layout, simplifications ruff knows. No try is spent on it.
- A failed test tells the coder the line, its text and what to do. A name of a rule alone was not repaired.
- The six tries of level 1: a first answer and two repairs, then a fresh start by the other model with two repairs. The two models, Flash-Lite 3.5 and 3.1, have a free limit of 500 requests a day each and take turns in who begins. Reason (27 Dec 2026): the fourth trial showed that repairs come closer with each try, the stronger Flash has 20 requests a day and often no time, and the agent has 100 tasks a day, too few for a backlog of 300. The agent gets only what both models could not do.
- **A used-up free limit** holds back only the issues of that level: what is finished is tested together and goes live, the last try of the others is kept, and `build-go-on.yml` starts the next run when the limit is free again (tried three times a day). A limit of the minute is waited for. Google's agent works on one issue at a time, because one task uses more than the limit of a minute. Reason: in the third trial (27 Dec 2026) one refused request stopped the round, and five finished issues did not land.
- **One start runs all tries of a level.** After each answer the quick tests run at once, in a job without a key: files, form, code rules, scenario checks. Only an answer that passes them is published. Reason: the product's own check takes about 9 minutes in zohelo-data and would run for every wrong answer. A failure of the pull request's tests counts as a failed try and starts the coder again.
- **Documents:** the architect's text of a document waits as a patch in `.assembly/proof/<path>.patch` and is applied by script. When it no longer fits, the ticket goes back to the architect.
- No separate type checker for Python: it refused right code and found nothing that ruff and the scenario checks had not found.

**L-9. Code rules** (absorbs the proposal in template pull request 11). Each product type gets a template with the rules already switched on:

| Rule | Checked by |
| :--- | :--- |
| Types, strict | TypeScript |
| Style | Prettier, ESLint |
| Function size, nesting and complexity | ESLint |
| Which module may import which | `src/rules/`: one own script for Python, TypeScript and dbt `ref()`, read from `design.json` |
| Python: complexity, size, types, blind exceptions, timeouts, passwords | ruff with `templates/data/ruff.toml`, next to the product's own rules |
| No unused code or packages | Knip |
| No new package outside `design.json` | the line |

Limits apply to new and changed files, and compare with the state before: a changed file may keep its old faults, but no rule may have more of them. Otherwise the first ticket in an old file would have to clean it first. The numbers live in the template, are changed only with the owner, and start from the tools' recommended settings. A rule no tool checks goes into `.assembly/not-checked.md`, and is shown in each pull request.

## 6. Tests of a pull request (LFR-004, LFR-006)
In this order; the first failure stops the run. Code written by a model runs only in jobs without secrets.
1. Only the named files changed; `checks/`, existing tests and rules untouched.
2. Style, types and the rules of L-9.
3. Unit tests.
4. Scenario checks of this ticket and of all merged tickets; Playwright for pages, against a copy started inside the job.
5. Accessibility of every page the ticket touches: axe-core inside Playwright. It finds only a part of accessibility faults, so the rest is on the "not checked" list.
6. Keys (Gitleaks), licences (allowed list), personal data (patterns).

The merge gate then proves that every test in the list ran on this exact version and none was skipped; a test that does not apply is listed as "not applicable" by product type. `LIFECYCLE.md` and `checks/` join the sensitive paths.

**L-22. The merge gate** (`src/merge/gate.ts`) gets facts and answers with one word; no AI. Each test is a step of one job, and the gate reads how GitHub says the step ended, not a file the tested code could have written. The product's own checks named in its settings count as well. The owner answers a waiting change with a review of the pull request; a review of an earlier version does not count.

**L-23. Library updates** (owner, 27 Dec 2026: what passes every automatic test merges by itself). The gate also looks at the pull requests of Dependabot: it starts the product's check, brings the branch up to date and merges when the check is green. It leaves those that change anything but lists of packages, such as workflows, to the owner. Reason: in zohelo-data six of them waited because the check starts only from a label.

**L-10. AI reading for the first twenty tickets** (owner, 26 Dec 2026). One request to a free Gemini model with the diff and the ticket, after the tests. It writes one comment. The merge does not wait for it, the coder never sees it, and the architect uses it to find missing script checks.

## 7. Live now, UAT later (LFR-008 to LFR-010, LFR-018)
**L-20. Development phase.** The line adds no environment. A merge starts the deploy workflow each repository already has. After it, a script opens every main page of the live product. If the deploy or a page fails, the app reverts the merge, the same deploy workflow brings the previous version back, and one try is counted. L-11, L-14 and L-15 below are the design for later, before the first official release; nothing of them is built now.

**L-21. The three repositories, in the order of the owner** (26 Dec 2026: zohelo-data first, "a foundation for all other two", and a standalone product, not specified from their needs; the facts were read on their main branches, 26 Dec 2026):

| | 2. zohelo-bi | 1. zohelo-data | 3. zohelo |
| :--- | :--- | :--- | :--- |
| Goes live today | every merge | portal: a merge that touches it. Data: nothing runs on the merge, the next scheduled run uses it | every merge, and a rebuild four times a day |
| Tests on a pull request | lint, format, types, unit, browser, accessibility | one `check` job in `dev.yml`, started by the label `merge:check`; no data tests before the merge | types, unit, accessibility |
| Draft tickets | 11, one waits for an answer | 29 | 21, all on hold |
| Needed before the first ticket | tests without secrets: today the pull request job runs the branch's code with read keys of the storage | tests before the merge with throwaway storage (DAT-002), the data loss comparison (DAT-003) | the owner ends the stop of its development (decision O39 of 12 Nov 2026) |

- *What zohelo-data first costs:* an undo of the code does not bring back stored data. So the first ticket by hand touches none, and DAT-002 and DAT-003 are built right after it, before any ticket that does. The design file lists the files whose change can lose data; a script marks the tickets.
- *Large files:* two of its code files (`ops/repo_check.py`, `warehouse/observations.py`) are larger than the 60 KB a coder may read. A ticket that splits them comes before tickets that change them.
- *Why zohelo last:* only because of O39. Its technical needs are the smallest.
- All three require that a pull request closes an open Task or Bug. So the line's issues must be of that type, and the daily backlog run of zohelo-data must leave them alone.

**L-11. UAT for web products** is a named Cloudflare environment: a separate Worker with its own storage and keys, which Cloudflare requires to be set per environment ([docs](https://developers.cloudflare.com/workers/wrangler/environments/)). It holds invented data and test users only, reset by a script. The deploy job opens every main page. If the deploy or a page fails, the app reverts the merge and redeploys the previous version; this is one fix try.

**L-12. Two ways in, both closed to the public.**
- *Owner:* Cloudflare Access, with a code sent by e-mail.
- *Testers* **[try]**: a small "door" Worker at its own address. Each tester's brief holds a personal entry link. The door checks it, sets a cookie and passes the tester through to UAT. A link can be cancelled one by one and expires after 90 days.

Reason: Access lets machines in only with special request headers, and no page I read says that Google's browser agent can send them; its documented sign-in is by hand. A link works in any browser. The risk is a leaked link, which shows invented data only.

**L-13. Testers report through a form on the door** **[try]**: what they tried, what happened, what they expected, the page. The hourly run fetches new reports and files each as an issue `finding` for the architect. Testers need no GitHub access, and no GitHub key sits in the door. Report text is from outside, so it never reaches the coder. Reason: a form is something the agent's browser is documented to fill in; creating issues through its GitHub plugin is not documented.

The architect closes a finding with a reason, sends it back to design, or writes a check that repeats it and a ticket. A repeated report of a closed finding is linked to it.

**L-14. UAT for data products:** a second Cloudflare account with its own storage, catalog and invented or openly licensed sample data. Reason: the key that writes the data catalog is not limited to one bucket (`../data-platform/02_ARCH.md`, P-D1), so only a separate account keeps UAT away from production. A second account means its own sign-up and possibly a bill, so nothing is created before the owner's yes. P-D1's throwaway storage stays for the tests before the merge. Documents and reports: UAT is a closed page that shows the finished file.

## 8. Release, undo, watch (LFR-011 to LFR-013)
**L-15.** The owner presses one button, `release`, which names the commit now on UAT. GitHub's `production` environment lists the owner as required approver, and only the job behind that approval holds the production key. The script deploys that same commit, never newer code.

**L-16. Undo** is one button that runs Cloudflare's rollback to the version before. It does not bring data back, and Cloudflare refuses it when storage the old version needs is gone ([docs](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/)). So a ticket may only add to a stored format; removing the old part is a separate later ticket that waits for the owner. The undo is tried on UAT before the first release.

**L-17. Watch:** an hourly run opens the main pages of production and files a finding after two failures in a row. The owner is notified and decides on the undo.

## 9. State, scoreboard and honesty (LFR-014, LFR-015)
- **States:** `inbox` (in review) > `ready` > `working` > `merged` > `live` (closed, counts as finished). Side states: `waiting-owner`, `waiting-quota`, `for-architect`, `ignored`. `hold-architect` joins `for-architect`; `released` becomes a label of the release, not of the ticket.
- **Counters** gain `reworks`, `level`, `tries at this level` and `tokens`; `rejections` now counts only the owner's declines.
- **Scoreboard:** part of the board, one issue in each product, rewritten by script (L-26). Each ticket's own comment links its starts, and each start names the version of the line, so numbers can be split by version when that is needed.
- **Planted faults,** kept in `trials/`: a change outside the named files; a weakened test; a feature that ignores one scenario; a package with a forbidden licence together with a planted fake key. Each must be stopped by the test that is meant to stop it.
- **Repeat run:** one button runs the planted faults and the kept tickets on a throwaway branch. It runs when a rule, the coder setting or the model changes. It never merges.

## 10. What is tried first
In this order, each by hand and thrown away. Nothing that depends on a trial is built before the trial passes.

**L-19. Only what the first product issue needs is built before trial 3:** ticket format, design file, the reviews that need no merged code, the code rules template, and the design file and settings of zohelo-data. Everything else (App, states, keys of the line, merge gate, workflow) waits until the trial has shown how each station works. By hand the architect starts the coder script, runs the tests, merges and deploys. The tests, the merge gate and the planted faults are built in any case: one ticket that went well without them proves nothing.

| Trial | Passes when | If it fails | Needs from the owner |
| :--- | :--- | :--- | :--- |
| 1. Coder (done 26 Dec) | One small ticket comes back as working files from each coder, within the free quota | Antigravity fails: own script. Both fail: the owner is asked about money | A Gemini API key |
| 2. Door and tester, on a live product | A scheduled tester enters with its computer off, does a task and sends the form | The scripted browser tests stay, a person tests UAT, and the design returns to the owner | One scheduled agent in his Google account |
| 3. One real zohelo-data ticket that touches no stored data, through every station by hand | It is live | The failing station is redesigned | Approval of the zohelo-data backlog, or of this one ticket |

## 11. What happens to the approved line tickets
- **Dropped:** RDY-002 (AI check), REV-001 (AI review), REL-002's automatic release, IN-003 (a finding becomes a ticket by model).
- **Rewritten:** RUN-002, RUN-003, CHK-001 to CHK-003, MRG-002, REL-001, REL-003, REL-004, REP-001, PIL-001 to PIL-005, DPL-004, DPL-006.
- **Built code that changes:** ticket format, ready check, states and counters, scheduler (merged instead of released), sensitive paths, config.
- **Kept:** everything else. Gate 3 lists every ticket.

## 12. Requirement to design
| Requirement | Where |
| :--- | :--- |
| LFR-001 | L-9, L-14, section 6 |
| LFR-002, LFR-003 | section 4 |
| LFR-004, LFR-006 | section 6 |
| LFR-005 | L-7, section 9 |
| LFR-016 | L-7, L-8, section 9 |
| LFR-017 | L-18 |
| LFR-018 | L-20, L-21 |
| LFR-019 | L-28 |
| LFR-020 | L-30 |
| LFR-007 | L-7, L-9 |
| LFR-008 | L-11, section 3 |
| LFR-009 | L-14 |
| LFR-010 | L-12, L-13 |
| LFR-011, LFR-012, LFR-013 | section 8 |
| LFR-014, LFR-015 | section 9 |
