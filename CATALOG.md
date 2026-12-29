# Catalog of reusable parts

One line for every part that more than one project can use. Look here before you build something: the feasibility study (`LIFECYCLE.md`, step 2, point 6) has the answer "reuse" for it.

States: **in the lab** (use it from here, at a fixed commit), **moving** (the owner approved the move on 29 Dec 2026, work goes in this order), **waits** (a reason stands beside it), **stays** (belongs to its project; link to it, do not copy it). "Used by" names only public projects.

| Part | State | Source | Used by | Note |
| :--- | :--- | :--- | :--- | :--- |
| Way of working from idea to production | in the lab | `LIFECYCLE.md` | zohelo, zohelo-bi, zohelo-data | With `AGENTS.md` and `ISSUE_RULES.md` |
| Assembly line | in the lab | `docs/runbook.md` | zohelo-data | Public web and data products only |
| Import of a backlog into GitHub issues | in the lab | `templates/import-backlog.yml` | zohelo, zohelo-bi, zohelo-data | |
| Standard elements by product type | in the lab | `elements/` | zohelo, zohelo-bi, zohelo-data | |
| Inventory of an existing repository | in the lab | `scripts/audit/` | | |
| Repository safety set | in the lab | `safety/README.md` | zohelo, zohelo-bi, zohelo-data, my-house, my-guitar, job-radar | |
| Accessibility check | in the lab | `accessibility/README.md` | zohelo, zohelo-bi, my-house | zohelo-data follows after its current run |
| Test users: a browser an agent drives, the brief of a first-time user, a report | in the lab | `testers/README.md` | my-house, zohelo, zohelo-bi | For step 4 of the lifecycle |
| Chart library: 48 chart types, maps, legend, table | in the lab | `charts/README.md` | | zohelo-bi, where it comes from, changes over in [a pull request](https://github.com/zohelo/zohelo-bi/pull/695) |
| Statistics: growth and trend, season, forecast, before and after, correlation, prices, parts, regions | in the lab | `stats/README.md` | | zohelo-bi, where it comes from, changes over in [a pull request](https://github.com/zohelo/zohelo-bi/pull/699) |
| Cloudflare setup: site, domain, sign-in | in the lab | `cloudflare/README.md` | zohelo, zohelo-bi | Also for a new site on a Worker. zohelo-data follows after its current run |
| Python helpers: robots.txt, run reports, workers, Excel cells | in the lab | `python/README.md` | | zohelo-data, where they come from, follows after its current run |
| Scenario checks from written steps: a browser, pages, functions and programs | in the lab | `steps/README.md` | | For applications built with Vite. my-house is the first |
| Review and design agents | moving | [zohelo-data](https://github.com/zohelo/zohelo-data/tree/main/.claude/agents) | zohelo-data, zohelo-bi | Without the zohelo rules at the top |
| Quality rules and role checklists | moving | [zohelo-data](https://github.com/zohelo/zohelo-data/tree/main/docs/standards) | zohelo-data | |
| Guard against private data in git | moving | [workbench](https://github.com/rutkala-company/workbench/tree/main/framework/git) | workbench, my-house | |
| Web page theme: colours, letters, layout, header, footer, basic parts, logo style | waits | [zohelo](https://github.com/zohelo/zohelo/blob/main/.spec-engine/changes/zohelo-com/02_ARCH.md) | zohelo | The owner picks the look on a picture first. Draft in `theme/README.md` |
| Design template of the portal: side bar, dashboards, tables | stays | [zohelo-bi](https://github.com/zohelo/zohelo-bi/tree/main/packages/design-template) | zohelo-bi | For tools with a side bar; until the owner wants one look for tools too |
| Storage on Cloudflare R2 | waits | [zohelo-data](https://github.com/zohelo/zohelo-data/blob/main/ingestion/common/r2.py) | zohelo-data, job-radar | Two versions; needs one design |
| Plugin kit: import borders and conformance tests | waits | [my-house](https://github.com/rutkala-personal/my-house/tree/main/app/src/sdk) | my-house | Until a second product has plugins |
| Dead-code and page-size checks | waits | [my-house](https://github.com/rutkala-personal/my-house/tree/main/docs/dev) | my-house | Paths and names of my-house come out first |
| Names of keys and variables | waits | [zohelo](https://github.com/zohelo/zohelo/blob/main/docs/credentials.md) | zohelo | Needs agreement with the project `rutkala` |
| Power BI and Fabric framework | stays | [workbench](https://github.com/rutkala-company/workbench) | workbench | Kept apart for client work |
| Sound engine | stays | [my-guitar](https://github.com/rutkala-personal/my-guitar) | my-guitar | GPL: its code must not come into the lab |
