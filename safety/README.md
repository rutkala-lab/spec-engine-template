# Repository safety set

One shared version of the small protections every repository needs. A repository names a fixed commit of it and holds no copy of the code. Why it is built this way: `.spec-engine/changes/repository-safety/`.

| Part | What it does | Refuses |
| :--- | :--- | :--- |
| `check/files.mjs` | Reads the workflows and action files, `.github/dependabot.yml` and `.github/SECURITY.md` | An action without a full commit SHA and a version comment; Dependabot not looking after `github-actions`; a missing or different security policy |
| `check/secrets.sh` | Looks for keys with [gitleaks](https://github.com/gitleaks/gitleaks), at a fixed version with a fixed checksum | A key in the new commits of a pull request or push; on any other event, in the whole history |
| `branch-cleanup/` | Deletes the branch of a merged pull request, and once a week what was left behind | Nothing. Keeps the default branch, protected branches, branches an open pull request uses, and branches with newer commits |
| `settings/settings.mjs` | Compares a repository's settings on GitHub with the next section; run by hand, it only reads | Says what is missing; stops when it cannot read something |

## Use it

Put the commit from the table of versions in place of `<commit>`.

`.github/workflows/safety.yml`, or its last two steps inside a check the repository already has:

```yaml
name: safety
on:
  pull_request:
  push:
    branches: [main]
  schedule:
    - cron: '47 5 * * 1' # Mondays, over the whole history
  workflow_dispatch:
permissions:
  contents: read
jobs:
  safety:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: rutkala-lab/spec-engine-template/safety/check@<commit> # v1.0.0 of the safety set
```

A private repository adds `with: {policy: 'false'}`: nobody outside can see it, so nobody can report a weakness.

`.github/workflows/branch-cleanup.yml`:

```yaml
name: Branch cleanup
on:
  pull_request:
    types: [closed]
  schedule:
    - cron: '23 4 * * 1' # Mondays: every merged branch that was left behind
  workflow_dispatch:
permissions:
  contents: write
  pull-requests: read
jobs:
  cleanup:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - uses: rutkala-lab/spec-engine-template/safety/branch-cleanup@<commit> # v1.0.0 of the safety set
```

`.github/dependabot.yml`. GitHub has no way to share this file, so each repository has its own, and the check looks at it. Package kinds are added only where a pull request is tested:

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule: {interval: weekly}
    ignore: # versions of the lab are raised on purpose
      - {dependency-name: "rutkala-lab/spec-engine-template*"}
    groups:
      actions: {patterns: ["*"]}
```

`.github/SECURITY.md` is a copy of `check/SECURITY.md`; the check compares them. It sends people to GitHub's private reporting, which has to be switched on once in each public repository: Settings, Advanced Security, "Private vulnerability reporting".

A finding that is no key gets an exception in `.gitleaks.toml` of the repository, with the reason beside it.

## Settings on GitHub

Files cannot switch these on. An administrator does it once for each repository. `node safety/settings/settings.mjs <owner/repository> <required check>...` (needs `gh`, signed in as an administrator) says what is missing.

**Scans**, in Settings, Advanced Security; free for public repositories: secret scanning, push protection (GitHub refuses a push that holds a known kind of key), Dependabot alerts, Dependabot security updates, private vulnerability reporting. The key scan of the check stays: it runs before the merge and also in private repositories.

**The main branch** changes only through a pull request with green checks, cannot be deleted and keeps its history. Nobody can go around it, administrators included. This makes the rule:

```sh
node safety/settings/settings.mjs --rule <required check>... > rule.json
gh api -X POST repos/<owner>/<repository>/rulesets --input rule.json
```

- **No approval is asked.** One person cannot approve an own pull request, and the assembly line has nobody who approves.
- **The branch need not be up to date.** The line looks at that itself, and lets texts pass that touch no test (`src/round/land.ts`). GitHub's strict form would send such a group round again.
- **Require a check only when it runs on every pull request.** When a filter on paths or `[skip ci]` in the newest commit keeps it from running, the pull request waits for ever; when an `if` skips the job, it counts as passed. A job that runs only on a label needs another name while it is skipped (example: `check` in `dev.yml` of zohelo-data).
- **Before a required job gets a new name**, change the rule, or no pull request can be merged.
- **The assembly line fits**: it pushes only to its own branches and merges through pull requests. A product's required checks are those in `pullRequest.checks` of `.assembly/config.json`.
- **A workflow that pushes to `main` itself** stops working under the full rule. Give that repository the two basic rules (`--pushes-to-main` in place of the checks) until its program writes elsewhere. Look for `git push` in the workflows first.
- **If it blocks something that cannot wait:** Settings, Rules, Rulesets, `main`, Enforcement status, Disabled.
- A private repository on GitHub's free plan has no branch rules.

## Versions

| Version | Commit | What changed |
| :--- | :--- | :--- |
| 1.0.0 | `5050aaae054d8d641d4d9f0838452f0ff20f7e17` | First shared version |

The settings are no part of a version: nothing of them runs in the repositories.

A new version gets a line here and a pull request in every repository that uses it. The lab sets no tags: the assembly line is used from this repository too, and a tag would make Dependabot move it to a commit nobody chose.
