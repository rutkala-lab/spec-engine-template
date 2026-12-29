# Cloudflare setup: design

Requirements: `01_SRS.md`. How to use it: `cloudflare/README.md`. All decisions are the architect's.

```mermaid
flowchart LR
  subgraph product
    S[settings file] & V[keys of the workflow]
  end
  subgraph lab[spec-engine-template, cloudflare/]
    A[action.yml] --> R[run.mjs] --> M[setup.mjs] --> C[settings.mjs: refuse, read values]
    M --> P[pages.mjs: project, variables, domains] & I[access.mjs: sign-in] & N[answers.mjs: after the deploy]
    P & I & N --> W[api.mjs]
  end
  S & V -->|fixed commit| A
  W --> CF[(Cloudflare)]
```

- **F-1 A folder and an action at a fixed commit**, like the accessibility check. JavaScript without packages or a build step, so Python and bun products use it alike, and nothing but this code sees the key.
- **F-2 No Terraform.** It needs a stored state, one more key to that store and a tool of its own, for about ten calls. Cloudflare's account is itself the state: the program reads it and compares.
- **F-3 The settings file holds names, never keys.** It can keep the path of the program it replaces, so issues that name this path stay true.
- **F-4 Order:** the project (empty, shows nothing), sign-in, variables, domain, DNS record. The number of the application is known when the variables need it, and no address opens before its sign-in.
- **F-5 The address of a project is read, not guessed.** When a name is taken, Cloudflare gives another one.
- **F-6 Without `live` only previews.** The safe way is the one that happens when somebody forgets the input.
- **F-7 Workers: only the sign-in.** wrangler does the rest from its own file; two programs for one thing would fight. The application is tied to the Worker, not to a list of addresses (R-3).
- **F-8 A write is never repeated by itself**, a question up to four times. A write whose answer got lost may have been done; the next run sees it.
- **F-9 After a change of variables** the answer of Cloudflare is compared with what was expected, for both environments, so a preview that touched the live site would be noticed.
- **F-10 A second way to go live is a warning before the deploy and an error after it.** The connection publishes within seconds of a push; the own deploy comes later and puts the right site back. Stopping before it would leave the wrong files online. Switching the connection off is a change in the account and stays with its owner.

## Differences for the three products
1. zohelo no longer replaces or deletes an `A` record at its addresses; it stops. Today both addresses are right already, so nothing changes.
2. A preview run of zohelo-bi and zohelo-data leaves the sign-in, the domain and the live variables alone.
3. The preview of zohelo-data gets a signing key of its own.

## Proof of CF-15
On 29 Dec 2026 each of the three old programs, unchanged but for the address of Cloudflare, and the shared one with the product's settings ran against the same stand-in (`tests/fake.mjs`), starting from nothing. Projects, variables, bindings, sign-in, domains and records were the same in all three. Run over the result of the old program, the shared one wrote nothing for zohelo, and only the keys again for the other two. **Not compared with the real account:** a first run there should be made with `check: true`.

## Next versions
- The check of the pass inside a server part (`Cf-Access-Jwt-Assertion`): zohelo-data has one, zohelo-bi ACCESS-004 plans one, a Worker with a server part needs one. A candidate for the lab when zohelo-bi builds its own.
- A shared deploy workflow around the action, when a second product uses a Worker.
