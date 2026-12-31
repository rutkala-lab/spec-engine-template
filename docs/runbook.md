# Running the assembly line

## What starts it
With `oneRun` in the product's settings only the run of the backlog starts issues (`LIFECYCLE.md`, step 2, point 12). Without it nothing is started by hand: every hour, and as soon as a ticket is live, the line takes the next issue whose scenario check is on the main branch. Each issue has one comment with its state, its tries, its tokens and a link to every start.

## Buttons
In the product's repository: Actions, `line`, Run workflow.

| What | `do` | `ticket` |
| :--- | :--- | :--- |
| Start one issue now | `start` | its number |
| Bring back the version before a change | `undo` | its number |
| An issue or its check was corrected by the architect | `corrected` | its number, or several with a space between them. In the run of a backlog this is not needed: the next round sees that the words of the issue or its check changed |

To stop the line: Actions, `line stop`, Run workflow, `stop`. It works for every repository of the organisation at once, from any product. `restart` lets only the product go on in which it is pressed, so that a run nobody had in mind does not ask a paid coder again; press it in every product that shall go on. It goes on within the money limit it had. If one could not be stopped, the run is red and names it.

The button also ends the full run of a backlog (`build the backlog`). If that run is bringing a group to the live product, it finishes this group first and then ends itself; the page of the button says so. `restart` starts the full run again, and it goes on with the answers it had. In a product on a version older than this text the button does not reach the full run: there, cancel it on its page.

An undo brings back the code only. Stored data stays as the change left it. The issue then waits with the label `line:waiting-owner`; to build it again, change that label to `line:ready`.

## A small first run
Actions, `build the backlog`, Run workflow, `first`: a number, such as 3. The run takes at most that many issues, those that wait for nothing and hold up most others first, writes them in one round, brings them to the live product and ends. Nothing more is asked, and `restart` does not make a full run of it. A later run without a number goes on with the rest. It costs from the same money: for a first try set `coder.dollars` low, and raise it afterwards.

## A large backlog in parts
`workflow <backlog>:<issue or module>,<issue or module>` writes a `build.yml` for one part (`LIFECYCLE.md`, step 2, point 12). Example: `workflow .spec-engine/changes/<product>/03_BACKLOG.json:core,CART-004`. The script adds every open issue that these wait for, at any depth. It refuses while a test of the part is missing; tests of other parts may be missing.

What is left out stands in `.assembly/plan.md`, in the name of the run and in its last report. For the next part, close the issue "Learn from the runs of the assembly line" with its answers, write its tests and run `workflow` again. Only one part runs at a time. `coder.dollars` holds for all parts together.

## When a run was cut off
Start the run again; nothing is repaired by hand. The next landing finishes the group that was on its way or takes it back, and the first round takes over the saved answers of the round that was cut off. Saved answers are kept by GitHub for a limited time; after that the issues are written again.

## When the joint test did not end
The answers that passed together are saved, the others are tested again in the next round without asking the coder. Answers that a version before 29 December 2026 saved without a joint test are found by the run itself: they do not go live, the first round takes them off the branch, tests them again and saves them.

To test only these and pay for nothing new, start the run with `first` = their number. They are taken before every other issue. One that fails now is a normal failed try, and the coder may be asked about it in the same round. The run says for each issue that waits why it does.

The joint test runs the browser tests of the product (`e2e`) too. When they are red before any answer is added, the log of "Test together" warns and the round goes on without them; the landing then stops at them, as below. Make sure that they are green on `main` before a run starts.

## When the landing waits for a test
An open issue "The landing waits: a test is red without a change" names tests that are red on the main branch too. No issue is blamed and nothing goes live. Repair the test or the product with a pull request to `main`. The landing sees the merge within three minutes, tests its group again and closes the issue; a text that only waits in `.assembly/` does not wake it. Without a repair it tries again after one, two and three hours, and after that the next landing of the run goes on.

- **The repair is itself an issue of the backlog:** it cannot go live while other red tests of the main branch hold the landing. Bring it to `main` by hand.
- **"Tests that change their result without a change"** is another issue. It stops nothing: these tests were red and then green, so the group went on. Repair them, then close it.
- **Machine time:** a red command of the product runs up to three times. The product's own checks run once more, and once on the main branch, for a whole group and for an issue that stands alone, not for the halves between.

## Issues that only pass together
Example: a test of the product refuses a file that nobody uses, and the issue that uses it comes later. In the backlog the later issue gets `"lands_with": ["CORE-007"]` (rule B-17). It usually waits for that one too (`depends_on`). Both are tested and go live as one, however small the groups are. Each must still pass its own check and the product's rules (`lint`) alone. When the group is red because of them, both are written again.

The issues on GitHub get the new part "Lands with" at the start of the next run, from the backlog. In a backlog that is closed already, this is a change of it like any other. A single issue started by hand (`start`) does not look at it.

## When issues that change stored data wait
The page of the run says for each one why it waits. By default the line saves builds of the stored tables, because they can take hours: it builds once in a round, when 40 issues need it, when no other issue of the run can join them, when the free limit of the day is used up, or in the last three rounds.

- **Your build is quick and may run any number of times a day:** write the minutes that copy, build and check take together at most into `.assembly/config.json`, `"stored": { ..., "minutes": 20 }`. Up to 30 the tables are built for whatever is ready, several times in a job if need be. A build that is quick but limited per day gets no number.
- **After a red group** the next ones are smaller, and each one that goes live doubles the limit. It stands in git as `refs/line/stored-limit/<number>`; nothing has to be deleted by hand.

## Adding checks after the import
The checks are written after the backlog is closed and imported (`LIFECYCLE.md`, step 2, point 11). In one pull request, for as many tasks as you like:

1. The check goes to `.assembly/proof/<its path>`, and `<its path>` into `target_files` and `new_files` of the task in `03_BACKLOG.json`.
2. Close the backlog step again, because its seal covers the file. The link to the report for the owner stays as it is, as long as no requirement and no scenario changes. The script cannot see that difference, so the pull request says it.
3. The issues on GitHub need nothing: the first round of a run writes every open issue again as the backlog says, before it costs anything.
4. Write `build.yml` with `workflow` when the last check is there. It refuses while an issue with scenarios names no check, or a named one is missing.

## The money of the paid coder
`coder.dollars` in the product's settings holds for the whole backlog: over all rounds, runs, restarts and lost jobs. Before a question goes out, the most it can cost is set aside; what it did not use comes back with its whole answer. An answer that broke off, and a question that was out when the job was cancelled, count with the most they can have cost.

- **A cancelled or failed job** still says what it used. The next round counts it (`src/round/spent.ts`).
- **The limit can change during a run.** Every round reads it from the main branch when it begins, so a higher or lower number counts from the next round on, also in the run that is going.
- **The list of what was paid** stands in the product's repository under `refs/line/spent`. No branch shows it, and only the line should write it. When it is gone although something was paid, the line asks nothing more. Bring it back with the real cost from the Claude Console, here $3.20, in a clone of the product: `git push origin $(echo '{"before": 3.20}' | git hash-object -w --stdin):refs/line/spent`.
- **A machine that GitHub took away** says nothing, so all it was allowed counts, which is the whole rest of the limit. Then the line asks no more. Look in the Claude Console what the run really cost, and raise `coder.dollars` by the difference. That is the owner's decision.
- **Before that version** (`VERSIONS.md`) a cancelled job and a broken-off answer were not counted. There, look in the Console before every new start.

The prices stand in `src/claude.ts`. When Anthropic raises them, the limit holds only after they are changed there. A limit for the workspace in the Console is the second lock.

## When it needs the owner
Only where a mention says so: an approval on a pull request, or the label `stops the line`. That label means the live product may be broken and could not be repaired by script. Take it away when it is repaired, and the line goes on.

## Where to look
One issue named "Assembly line: board and numbers" shows what is at work, what waits and for whom, and the numbers. On the first twenty issues a free model also writes notes on the pull request; they decide nothing.

## Versions
A product names the exact version of the line it runs: the commit in its `.github/workflows/line.yml`. A change in this repository changes nothing in a product until that commit is raised:

`node dist/src/setup.js <folder of the product> <owner/name> <commit of the line>`

It tries the product's install command first, the way the line does: only ready-built packages, so that no package runs code of its own while it installs. Run it in an empty Python environment, or a package that is already there hides the fault. A package that exists only as source is named in the install command with `--no-binary <package>`; its hash in the requirements file fixes what is built.

Before a first start, and after a change of the stations, rehearse one issue whose texts all wait: `tools/rehearse.sh <folder of the product> <owner/name> <issue> <empty Python environment>`. It runs every command with the folders as GitHub lays them out and sends nothing.

It checks that nothing is missing in the product and writes `line.yml` and `line-stop.yml`. The change is a pull request in the product, and because it is a workflow, the owner merges it.
