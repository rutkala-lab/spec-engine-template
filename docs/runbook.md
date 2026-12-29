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

To stop the line: Actions, `line stop`, Run workflow, `stop`. It works for every repository of the organisation at once, from any product. `restart` lets them go on. If one could not be stopped, the run is red and names it.

**This button does not stop the full run of a backlog** (`build the backlog`): it knows only `line.yml` and runs started by a push (`src/control/stop.ts`). To let a full run end by itself, put the label `stops the line` on any issue of the product: no new round opens and no further group goes live, but coding that has begun ends first. To end it at once, cancel the run on its page. Take the label away before the next start.

An undo brings back the code only. Stored data stays as the change left it. The issue then waits with the label `line:waiting-owner`; to build it again, change that label to `line:ready`.

## When a run was cut off
Start the run again; nothing is repaired by hand. The next landing finishes the group that was on its way or takes it back, and the first round takes over the saved answers of the round that was cut off. Saved answers are kept by GitHub for a limited time; after that the issues are written again.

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
