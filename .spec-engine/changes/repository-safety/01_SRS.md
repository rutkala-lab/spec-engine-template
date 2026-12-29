# Repository safety set: requirements

What and why. A change to the framework itself (`LIFECYCLE.md`, Exception), so the owner approves it with the pull request that holds these files; `src/gates/` was not run. Sources: **Owner** = decision card "Approve moving the ten ready candidates into the lab?", answer "All ten, in the listed order", 29 Dec 2026. **Zohelo** = built and used in the three zohelo repositories since October. **R-n** = research below. **P** = proposed by the architect.

## 1. Purpose
Seven repositories need the same small protections. Three have hand-kept copies, four have none. One version in the lab, used at a fixed commit, replaces the copies. It replaces decision O9 of zohelo-data ("No .github or other shared repo").

## 2. Weak points
- A repository that names an old commit keeps the old rules until somebody raises it.
- The key scan knows patterns. A password in plain words passes, and so does a key inside a merge commit's own changes.
- GitHub now offers a lock file for actions that goes further than pinning (R-2). It is not used yet; see design, S-3.
- my-guitar, job-radar and task-catcher test nothing in a pull request, so an update of an action is only proven after the merge.

## 3. As it was, counted on 29 Dec 2026
| Repository | Action references | Pinned | Cleanup | Policy | Dependabot | Key scan |
| :--- | ---: | ---: | :--- | :--- | :--- | :--- |
| spec-engine-template | 91 | 52 | no | no | no | no |
| zohelo | 12 | 12 | copy | copy | yes | no |
| zohelo-bi | 16 | 16 | copy | copy | yes | no |
| zohelo-data | 90 | 90 | copy | copy | yes | pull requests |
| my-house | 18 | 0 | no | no | no | no |
| my-guitar | 11 | 0 | no | no | no | no |
| job-radar | 4 | 0 | no | no | no | no |
| task-catcher (private) | 4 | 0 | no | no | no | no |

The copies had already drifted: the cleanup file of zohelo differs from the other two. Private reporting, the only way the policy names, is switched off in all seven public repositories.

## 4. Requirements
- **SAF-01 Pinned actions** (Owner, Zohelo, R-1). Every action or shared workflow of another repository is named by its full commit and a comment with its version, in workflows and in action files. A file of the same repository needs none.
- **SAF-02 Updates** (Owner, Zohelo, R-1). Dependabot looks after the actions, because GitHub sends no alert for a pinned one.
- **SAF-03 Security policy** (Owner, Zohelo, R-3). Every public repository has the same policy. A private one needs none.
- **SAF-04 No key in the commits** (Owner, Zohelo). New commits are searched before the merge. A repository with its own safety workflow also searches the whole history once a week, because scheduled programs such as the radar push to `main` without a pull request. The zohelo repositories run the search as a step of their pull request check only.
- **SAF-05 Merged branches go** (Owner, Zohelo). A branch is deleted when its pull request is merged. Never deleted: the default branch, a protected one, one an open pull request starts from or goes into (P, the old version missed the last case), one with newer commits.
- **SAF-06 Fails closed** (P). When GitHub or the download does not answer, nothing is deleted and nothing passes.
- **SAF-07 Fixed version** (Owner). A repository chooses the commit; a change in the lab reaches it only through its own pull request.
- **SAF-08 The lab uses it too** (P), at the same commit.
- **SAF-09 The main branch is protected** (audit by the rutkala project, 29 Dec 2026; R-4 to R-6). In every public repository `main` changes only through a pull request with green checks. The assembly line must be able to merge. A repository whose own workflow pushes to `main` gets the basic part only: no deletion, no rewritten history.
- **SAF-10 GitHub's own scans are on** (same audit, R-7). Secret scanning, push protection, alerts and security updates of Dependabot, private reporting.
- **SAF-11 Nothing is switched on by a script** (P). Settings of security and access are the owner's; the script reads and prints.

## 5. Research
| Id | Finding | Source | Read |
| :--- | :--- | :--- | :--- |
| R-1 | "Pin references to actions to a commit SHA in your workflow files." Dependabot "will not create alerts for actions pinned to SHA values." | [Secure use reference](https://docs.github.com/en/actions/reference/security/secure-use) | 29 Dec 2026, copy of 29 Nov |
| R-2 | "A lockfile pins every action your workflows depend on to a verified commit"; it "doesn't pin calls to reusable workflows" | [Workflow dependency lockfiles](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles) | 29 Dec 2026, copy of 28 Nov |
| R-3 | Private reporting is for "public repositories" and an owner has to switch it on | [Configuring private vulnerability reporting](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository) | 29 Dec 2026, copy of 3 Dec |
| R-4 | Rulesets are free in public repositories; private ones need a paid plan | [Available rules](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets), and the refusal of GitHub for a private repository | 29 Dec 2026, copy of 30 Oct |
| R-5 | A workflow skipped by a filter or a commit message leaves its checks "Pending" and blocks the merge; a job skipped by a condition "reports Success" | [Troubleshooting required status checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks) | 29 Dec 2026, copy of 29 Oct |
| R-6 | The line merges under such a rule: zohelo-data has had it since 13 Oct 2026 with no way around it, and 20 of the last 100 changes of its `main` were merges by the line's app, all let through | GitHub's record of rule results (`rulesets/rule-suites`), and `src/round/land.ts`, `src/round/branch.ts` | 29 Dec 2026 |
| R-7 | "Dependency graph, Dependabot alerts, and push protection aren't enabled by default, even for public repositories" | [Security settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-security-and-analysis-settings-for-your-repository) | 29 Dec 2026, copy of 3 Nov |

Quotes were read through a search tool, not on the page itself, because this environment cannot open docs.github.com. No second session tried to disprove them.
