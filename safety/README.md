# Repository safety set

One shared version of the small protections every repository needs. A repository names a fixed commit of it and holds no copy of the code. Why it is built this way: `.spec-engine/changes/repository-safety/`.

| Part | What it does | Refuses |
| :--- | :--- | :--- |
| `check/files.mjs` | Reads the workflows and action files, `.github/dependabot.yml` and `.github/SECURITY.md` | An action without a full commit SHA and a version comment; Dependabot not looking after `github-actions`; a missing or different security policy |
| `check/secrets.sh` | Looks for keys with [gitleaks](https://github.com/gitleaks/gitleaks), at a fixed version with a fixed checksum | A key in the new commits of a pull request or push; on any other event, in the whole history |
| `branch-cleanup/` | Deletes the branch of a merged pull request, and once a week what was left behind | Nothing. Keeps the default branch, protected branches, branches an open pull request uses, and branches with newer commits |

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

## Versions

| Version | Commit | What changed |
| :--- | :--- | :--- |
| 1.0.0 | `5050aaae054d8d641d4d9f0838452f0ff20f7e17` | First shared version |

A new version gets a line here and a pull request in every repository that uses it. The lab sets no tags: the assembly line is used from this repository too, and a tag would make Dependabot move it to a commit nobody chose.
