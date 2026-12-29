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
| Accessibility check | moving | [zohelo](https://github.com/zohelo/zohelo/blob/main/scripts/a11y.mjs) | zohelo, zohelo-bi, zohelo-data | The same file three times |
| Test users: a browser an agent drives, and the brief of a first-time user | moving | [my-house](https://github.com/rutkala-personal/my-house/blob/main/docs/dev/agents/browser.mjs) | my-house | Step 4 of the lifecycle needs it |
| Chart library | moving | [zohelo-bi](https://github.com/zohelo/zohelo-bi/tree/main/packages/visuals) | zohelo-bi | zohelo names and the map of Poland come out first |
| Statistics: trend, season, forecast, correlation, convergence | moving | [zohelo-bi](https://github.com/zohelo/zohelo-bi/tree/main/packages/stats) | zohelo-bi | |
| Cloudflare setup: site, domain, sign-in | moving | [zohelo](https://github.com/zohelo/zohelo/blob/main/scripts/cloudflare-setup.ts) | zohelo, zohelo-bi, zohelo-data | Written three times |
| Python helpers: robots.txt, run reports, workers, Excel cells | moving | [zohelo-data](https://github.com/zohelo/zohelo-data/tree/main/ingestion/common) | zohelo-data | |
| Review and design agents | moving | [zohelo-data](https://github.com/zohelo/zohelo-data/tree/main/.claude/agents) | zohelo-data, zohelo-bi | Without the zohelo rules at the top |
| Quality rules and role checklists | moving | [zohelo-data](https://github.com/zohelo/zohelo-data/tree/main/docs/standards) | zohelo-data | |
| Guard against private data in git | moving | [workbench](https://github.com/rutkala-company/workbench/tree/main/framework/git) | workbench, my-house | |
| Design tokens and basic interface parts | waits | [zohelo-bi](https://github.com/zohelo/zohelo-bi/tree/main/packages/design-template) | zohelo-bi | The owner decides whether all products share one look |
| Storage on Cloudflare R2 | waits | [zohelo-data](https://github.com/zohelo/zohelo-data/blob/main/ingestion/common/r2.py) | zohelo-data, job-radar | Two versions; needs one design |
| Plugin kit: import borders and conformance tests | waits | [my-house](https://github.com/rutkala-personal/my-house/tree/main/app/src/sdk) | my-house | Until a second product has plugins |
| Dead-code and page-size checks | waits | [my-house](https://github.com/rutkala-personal/my-house/tree/main/docs/dev) | my-house | Paths and names of my-house come out first |
| Names of keys and variables | waits | [zohelo](https://github.com/zohelo/zohelo/blob/main/docs/credentials.md) | zohelo | Needs agreement with the project `rutkala` |
| Power BI and Fabric framework | stays | [workbench](https://github.com/rutkala-company/workbench) | workbench | Kept apart for client work |
| Sound engine | stays | [my-guitar](https://github.com/rutkala-personal/my-guitar) | my-guitar | GPL: its code must not come into the lab |
