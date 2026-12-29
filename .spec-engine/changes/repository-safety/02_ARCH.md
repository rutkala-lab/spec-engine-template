# Repository safety set: design

Requirements: `01_SRS.md`. How to use it: `safety/README.md`. All decisions are the architect's.

```mermaid
flowchart LR
  subgraph lab[spec-engine-template]
    C[safety/check]
    B[safety/branch-cleanup]
  end
  C -->|fixed commit| Z[check of zohelo, zohelo-bi, zohelo-data]
  C -->|fixed commit| N[safety.yml of my-house, my-guitar, job-radar, task-catcher]
  B -->|fixed commit| A[branch-cleanup.yml of all seven]
```

- **S-1 It lives in this repository.** Products already use the assembly line from here at a fixed commit, so there is one place and one way. None of the empty lab repositories fits, and an own repository for five small files brings more upkeep than it saves. Price: a product made from this template also gets the folder.
- **S-2 Composite actions, not shared workflows.** An action brings its scripts along at the same commit; a shared workflow would need its own commit named a second time to find them. It also fits as one step into a check that exists: zohelo-data allows no new workflow without a decision.
- **S-3 Pinned commits, not the new lock file.** zohelo and the lab pin already, and shared workflows, which the line uses, need a commit in any case (R-2). The page does not say whether the lock file is a preview. Look again with the next version.
- **S-4 The same major version when pinning.** An unpinned `@v4` becomes the commit `v4` names today, so nothing changes on the day of the change. Dependabot then proposes newer ones.
- **S-5 gitleaks as a program, not its action.** Version and checksum stand in our script; a changed download is refused. The version of zohelo-data took the checksum from the same place as the file. The action adds nothing we need.
- **S-6 No tags.** See `safety/README.md`, Versions.
- **S-7 Node and bash only**, both on GitHub's machines, no packages. Tests stand in for `gh` and `gitleaks`.

- **S-8 A ruleset, not the older branch protection.** zohelo-data uses one already. It names GitHub Actions as the source of the checks, so another app cannot report one of the same name.
- **S-9 No exception for a workflow that pushes to `main`.** An exception for GitHub Actions would hold for every workflow of the repository, and we found no proof that GitHub accepts it. The better way is that the program writes elsewhere; until then the repository has the basic part.
- **S-10 A script that reads and prints.** It names what is missing and prints the rule; a person switches it on (SAF-11).

Not covered, on purpose: exceptions of the key scan (each repository knows its own).
