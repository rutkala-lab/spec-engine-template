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

## 5. Research
| Id | Finding | Source | Read |
| :--- | :--- | :--- | :--- |
| R-1 | "Pin references to actions to a commit SHA in your workflow files." Dependabot "will not create alerts for actions pinned to SHA values." | [Secure use reference](https://docs.github.com/en/actions/reference/security/secure-use) | 29 Dec 2026, copy of 29 Nov |
| R-2 | "A lockfile pins every action your workflows depend on to a verified commit"; it "doesn't pin calls to reusable workflows" | [Workflow dependency lockfiles](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles) | 29 Dec 2026, copy of 28 Nov |
| R-3 | Private reporting is for "public repositories" and an owner has to switch it on | [Configuring private vulnerability reporting](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository) | 29 Dec 2026, copy of 3 Dec |

Quotes were read through a search tool, not on the page itself, because this environment cannot open docs.github.com. No second session tried to disprove them.
