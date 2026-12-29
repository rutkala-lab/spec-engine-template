# Connecting a new organisation

What an organisation, or a personal account, needs once before its first product can use the assembly line. Written on 29 Dec 2026 from the code of the line and the documents linked below. **Nobody has followed it from start to end yet**; correct it when you do.

Steps 1 and 2 need the owner: they make keys and an account that can spend money.

## Before you start
The setup refuses a product that is private, or whose type is not `web` or `data` (`src/setup.ts`). Such a product can use everything up to the closed backlog, not the line.

## 1. The GitHub App
The line writes as an app, because what GitHub's own token does starts no workflow.

1. Register an app in the organisation: Settings, Developer settings, GitHub Apps. No webhook. A private app can be installed [only on the account that owns it](https://docs.github.com/en/enterprise-server@3.19/apps/creating-github-apps/registering-a-github-app/making-a-github-app-public-or-private), so each organisation has its own.
2. Repository permissions. The line asks for these and no others:

   | Permission | Access | For |
   | :--- | :--- | :--- |
   | Contents, Issues, Pull requests | read and write | the round (`src/apptoken.ts`) |
   | Checks | read | the round |
   | Actions | read and write | reading runs; writing only for the stop button (`.github/workflows/stop.yml`) |

3. Install it on the repositories that use the line. The stop button reaches every repository it is installed on.
4. Create a private key.

## 2. The sign-in to Claude
No key is stored: each job proves with GitHub's word which run it is. In the Claude Console: Workload identity, Connect workload, GitHub Actions ([Anthropic's guide](https://platform.claude.com/docs/en/manage-claude/wif-providers/github-actions)). It makes an issuer, a service account and a rule.

- **Audience:** `https://api.anthropic.com` (`src/claude.ts`).
- **Subject:** the product's repository on `main`, never only the organisation: Anthropic warns that a rule for `repo:<organisation>/*` lets in pull requests from forks. One rule for each product.
- **One rule for several products.** Two ways, by who can write in the repositories. Both use a condition ([Anthropic's reference](https://platform.claude.com/docs/en/manage-claude/wif-reference)), and both end with these lines. The third is optional and no real run has used it yet; the text below says what is missing without it:

  ```
  && claims.ref == "refs/heads/main"
  && claims.event_name == "workflow_dispatch"
  && claims.job_workflow_ref.startsWith("rutkala-lab/spec-engine-template/.github/workflows/round-try.yml@")
  ```

  - **Only the owner can write in the whole organisation:** `claims.repository_owner_id in ["<id>", "<id>"]`. The ids stand in quotes: GitHub sends them as text, and a number never matches. A new product needs no new rule. The id, not the name, because a name can be given up and taken by someone else.
  - **Others can write too:** `claims.repository_id in ["<id>", "<id>"]`, each repository by its own id. A new product is added by hand.

  **The third line closes the most in the first way.** Before you add it to a rule in use, stop no run, and start the smallest run afterwards: a wrong condition refuses every sign-in. Without it every workflow of every repository there that is started by hand on `main` and may ask for GitHub's word can sign in, also one with a harmful update of an outside action. With it only the job of the line that asks the coder can ([GitHub](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-with-reusable-workflows)). It does not stop somebody who can change `main` of such a repository: that person can start the line with other settings. So protect `main` (`safety/README.md`), and look at the rule again when another person or app gets write access.
- **A shared rule shares the money and the workspace.** `coder.dollars` counts for one product and knows nothing of the others. What holds for all together is the spend limit of the workspace, which counts [by the month](https://platform.claude.com/docs/en/manage-claude/workspaces): one product can use it up, and then the others stop too. The limit belongs on the workspace whose id stands in `ANTHROPIC_WORKSPACE_ID`: the line always signs in to that one, and the rule has to be enabled for it. On the default workspace a limit "might not count or stop some usage", such as the playground and Managed Agents ([the same page](https://platform.claude.com/docs/en/manage-claude/workspaces)). The line uses none of those named there, but the list is not said to be complete; the organization's own limit applies to all of that usage.
- **For later: a workspace only for the coder.** A sign-in reaches the files and batches of the whole workspace, so nothing else should be kept in it. It costs one more setup by hand.
- **The form of the subject depends on the age of the repository.** Up to 15 July 2026: `repo:<owner>/<repository>:ref:refs/heads/main`. Created later: `repo:<owner>@<owner id>/<repository>@<repository id>:ref:refs/heads/main` ([GitHub](https://docs.github.com/en/actions/reference/security/oidc)). The numbers are `owner.id` and `id` in `gh api repos/<owner>/<repository>`.
- **Claims:** `repository_owner` and `ref: refs/heads/main` as a second lock.
- A workspace of its own keeps the cost of the product apart. The line stops at `coder.dollars` in the product's settings (`docs/runbook.md`, "The money of the paid coder"); a limit in the Console holds even when the line is wrong.

When a sign-in is refused, the reason stands in the Console on the page Workload identity, tab History.

## 3. Variables and the secret
In the organisation: Settings, Secrets and variables, Actions. The access policy has to name the product's repository. A personal account has no such page; there they stand in each repository.

| Name | Kind | What |
| :--- | :--- | :--- |
| `ORG_BOT_CLIENT_ID` | variable | Client ID of the app (not the App ID) |
| `ORG_BOT_PRIVATE_KEY` | secret | The private key, the whole file |
| `ANTHROPIC_FEDERATION_RULE_ID` | variable | `fdrl_…` |
| `ANTHROPIC_ORGANIZATION_ID` | variable | From the Console, Organization |
| `ANTHROPIC_SERVICE_ACCOUNT_ID` | variable | `svac_…` |
| `ANTHROPIC_WORKSPACE_ID` | variable | `wrkspc_…` |

With a rule for each product, `ANTHROPIC_FEDERATION_RULE_ID` stands in the repository, not in the organisation. When one of the four is missing, the line says so before it asks for any code.

## 4. The product
1. `.assembly/config.json` (every field: `src/config.ts`), with `coder` for the model and its limit in dollars, and `.assembly/context.md`. Take into that page what `LESSONS.md` answers with "the page for coders" and fits the product, so that it does not learn it again.
2. Run the setup and the rehearsal: `docs/runbook.md`, "Versions". The commit: `VERSIONS.md`.
3. The import of the backlog: `templates/import-backlog.yml`. Start it by hand with the first 3 entries, look at the issues, then start it for all.
4. **A product that nobody has yet** says `"released": false` in its settings. Then the setup does not ask for `undoTried`, and changes of stored data go in on the tests alone, because there is no live product and no data of anyone. It is refused for a product with `live` or `stored`, for the type `data`, and as soon as GitHub shows a release or Pages. A deploy elsewhere is not seen by the script: whoever starts the first one takes the line out before it, and tries the undo once on the live product. Until then no new round starts.
5. Protect the main branch and switch on GitHub's scans: `safety/README.md`, "Settings on GitHub". The required checks are those in `pullRequest.checks` of the product's settings. Do it while no run is going.
6. One issue before the first full run (`LIFECYCLE.md`, "Keeping the line honest"): the run of the backlog with `first` = 1 (`docs/runbook.md`, "A small first run").

## Not checked
- A rule shared by several products signed in to Claude in a first real paid run (29 Dec 2026, reported by the product's project; which of the two ways it used was not said here). The `job_workflow_ref` line has not been used to sign in. A trial inside this repository showed that `job_workflow_ref` names the innermost of three workflows that call each other; a call from another organisation was not tried. The first condition was run in Google's CEL program with 15 cases that must fail and one, made by hand, that must pass.
- Whether a rule in the Console already in use covers a second organisation.
- That GitHub names the product and not the lab in the subject when the product calls the lab's workflow. GitHub's example shows it, its text does not say it.
