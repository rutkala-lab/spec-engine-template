# Test users

An AI agent plays a person who sees a website for the first time: a role, a few tasks, a browser, nothing else. It says where it got stuck. A repository names a fixed commit of this folder and holds only its roles and tasks. Why it is built this way: `.spec-engine/changes/test-users/`.

**It does not replace people.** An AI finds its way more easily than a person, so a finished task proves little. Where it gets stuck is worth a look. Every finding goes to the architect first (`LIFECYCLE.md`, step 4).

It costs no money of its own and needs no key; each tester uses tokens of the subscription it runs on.

## Run a round

Once, beside the product, with the commit that its settings name:

```sh
git clone https://github.com/rutkala-lab/spec-engine-template ../lab && git -C ../lab checkout <commit>
npm ci --prefix ../lab/testers && (cd ../lab/testers && npx playwright install --only-shell chromium)
```

Then, from the folder of the product, after its build:

```sh
node ../lab/testers/tester.mjs start --config testers.config.mjs --role <id>   # prints one sentence
# start a FRESH agent (first-time-user) with that sentence and nothing else: no hints, no earlier findings
node ../lab/testers/tester.mjs report --out <file>
node ../lab/testers/tester.mjs stop --clean
```

Several testers work side by side: start each role, or one role again with another `--id`. `report` without `--id` takes all and begins with a table that shows which task stopped how many. `--origin <address>` tests a running site in place of the build. Everything lies in `/tmp/testers/<id>/`; `stop --clean` removes it, pictures too, so keep the report and the pictures you need.

## Settings

`testers.config.mjs` has one default export. A name that is not in this table is refused.

| Setting | Meaning |
| :--- | :--- |
| `lab` | the commit of this repository; another one is refused (`--any-version` to try one) |
| `about` | one sentence a friend said about the product. The tester knows nothing else |
| `sample` | one sentence on what is invented in the build, such as its figures. Without it testers report sample data as a fault. A round on the live site needs none and says more |
| `root` or `origin` | folder of the build (copied at the start), or address of a running site |
| `spa`, `api`, `fixtures` | how the build is served, as in `accessibility/` |
| `start` | first address, `/` when not named; also for one role |
| `origins` | other addresses that belong to the product |
| `writes` | starts of addresses that may get data. Without it a live site gets none, and neither does any other host |
| `files` | folder with files the tester may upload |
| `init`, `setup({ page, context, origin })`, `context` | stored values, sign-in or data made before the tester starts, options of the browser |
| `steps` | end of a round, 300 when not named; an open start has none |
| `roles` | list of `{ id, who, knows, device, language, timezone, start, tasks }`. `device` is `computer`, `tablet` or `phone` |

A task is a sentence, or `{ text, proof }`. `proof` is a function of the page that says whether it was done; the report puts it beside what the tester says. Write a goal in the words of the person ("Find out how much prices rose last month"), never where something is or what a button is called.

## Agent file

Copy `first-time-user.md` to `.claude/agents/` of the product. Its hook lets the tester use only its browser and its pictures. Claude Code runs the hook only in a folder that you have marked as trusted, and a cloud session does not count one: there only the brief holds the tester. The report says whether the guard was seen. Another AI can be a tester too: give it the same sentence; then only the brief holds it.

An expert with a brief of its own, or a developer, starts without a role: `start --config ... --open --id <name>`. Then `{"a":"click","selector":"#x"}`, `{"a":"eval","js":"..."}` `{"a":"errors"}` and `"path"` of any file in `upload` work too. All actions are in `brief.md`.

## Versions

| Version | Commit | What changed |
| :--- | :--- | :--- |
| 1.0.0 | `a4147d752ae2c8e8e4259f893ba8566bdcad033d` | First shared version |

A new version gets a line here and a pull request in every repository that uses it. No tags: the reason stands in `safety/README.md`.
