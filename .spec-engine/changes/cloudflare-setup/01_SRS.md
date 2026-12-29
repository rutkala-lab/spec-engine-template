# Cloudflare setup: requirements

What and why. A change to the framework itself (`LIFECYCLE.md`, Exception); `src/gates/` was not run. Sources: **Owner** = decision card "Approve moving the ten ready candidates into the lab?", answer "All ten, in the listed order", 29 Dec 2026. **Z**, **ZB**, **ZD** = the programs of [zohelo](https://github.com/zohelo/zohelo/blob/52d84c1/scripts/cloudflare-setup.ts), [zohelo-bi](https://github.com/zohelo/zohelo-bi/blob/f3bcddc/ops/ensure-platform.ts) and [zohelo-data](https://github.com/zohelo/zohelo-data/blob/1598d48/portal/cloudflare_setup.py). **B** = the approved backlogs of zohelo-bi and zohelo-data. **R-n** = research below. **P** = proposed by the architect.

## 1. Purpose
Every website needs a place, an address and often a sign-in. Three repositories do this with three programs in two languages, and their backlogs plan the same additions twice. One shared version does it from a settings file, for a new website too.

## 2. As it was, read on 29 Dec 2026
| | zohelo | zohelo-bi | zohelo-data |
| :--- | :--- | :--- | :--- |
| Project and variables | yes, no variables | yes, 7 variables | yes, 4 variables, 2 buckets |
| Sign-in | no | people | people |
| Domain and DNS | on `main` | every run | on `main` |
| A record of another kind at the address | **replaced, others deleted** | refused | refused |
| A run for a preview changes the live site's settings | yes | **yes, sign-in too** | **yes, sign-in and signing key too** |
| Address of the project when its name is taken | the real one | **guessed** | **guessed**, so the sign-in would cover a stranger's address |
| Tests | none | none | in the assembly line's proofs |

## 3. Requirements
- **CF-01** The Cloudflare side is described in one file of the product and made so before each deploy (Z, ZB, ZD).
- **CF-02** A second run changes nothing. Keys are the exception: their values can't be read back (Z, ZB, ZD, P).
- **CF-03** The sign-in stands before anything can be seen, on every address of the site and its previews (ZB, ZD).
- **CF-04** A preview changes nothing of the live site, and is refused while no sign-in covers it (B: zohelo-data ACCESS-013, ACCESS-026).
- **CF-05** Programs come in with a key of their own; without a key there is no rule for them (B: zohelo-bi ACCESS-003, zohelo-data ACCESS-023).
- **CF-06** A removed person is signed out at once, in every site with the same rule; when that fails, the next run sees the removal again (B: zohelo-bi ACCESS-013, zohelo-data ACCESS-011, ACCESS-024). It can be switched off.
- **CF-07** Named paths can be opened, never everything (B: zohelo-bi ACCESS-011).
- **CF-08** An old variable is deleted when the settings say so, and one nobody named is reported (B: zohelo-bi ACCESS-001, P).
- **CF-09** Nothing that may belong to someone else is overwritten or deleted. A moved record leaves its old value in the log (ZB, ZD).
- **CF-10** No key, account number or e-mail address appears in a log or an error (B, P).
- **CF-11** Unknown settings, missing values and a key written into the file are refused before the first change (P).
- **CF-12** The changes can be read before they are made (P).
- **CF-13** After the deploy every address is asked whether it demands the sign-in (ZB, ZD).
- **CF-14** A new site on a Worker gets its sign-in before its first release (R-1, R-2, R-3).
- **CF-15** Swap without loss: for the three products the end state is the same as with their own program (P).
- **CF-16** A second way to go live, a Git connection at Cloudflare, is named with the place where it is switched off (a fault zohelo found on 29 Dec 2026).

## 4. Research, read on 29 Dec 2026 through Cloudflare's documentation search
| Id | Finding | Source |
| :--- | :--- | :--- |
| R-1 | "For new static sites and full-stack applications, start with Cloudflare Workers" | [Pages](https://developers.cloudflare.com/pages/get-started/) |
| R-2 | A Worker can be created before its code | [Changelog, 3 Sep 2025](https://developers.cloudflare.com/changelog/post/2025-09-03-new-workers-api/) |
| R-3 | The sign-in can be tied to the Worker, "so every associated domain and preview URL stays protected even when its routes or domains change" | [Changelog, 14 Aug 2026](https://developers.cloudflare.com/changelog/post/2026-08-14-workers-access/) |
| R-4 | A record that points to Pages before the domain is attached answers with error 522; the API makes no record by itself | [Custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) |
| R-5 | Public paths belong to the application; "You do not need a separate application with a Bypass policy" | [Application paths](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/) |
| R-6 | `null` deletes a variable of a Pages project | Description of the API, `PATCH /pages/projects` |
| R-7 | `*.example.com` covers one level only and not `example.com`, so both are named | [Application paths](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/) |
| R-8 | A Pages project shows its connection as `source`; `production_deployments_enabled` and `preview_deployment_setting` say what it publishes. `deployments_enabled` is deprecated, but `false` still stops all | Description of the API, `GET /pages/projects/{project_name}` |
| R-9 | A Worker shows it at `GET /builds/workers/{tag}`: `git_repository`, `production_settings`, `previews_enabled`. The API answers only keys of a user | [Builds API](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/) and description of the API |

Terraform and Cloudflare's own `cf` program were not tried (`02_ARCH.md`, F-2).
