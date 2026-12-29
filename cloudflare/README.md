# Cloudflare setup

One shared program that makes the Cloudflare side of a website match a settings file: the site, its variables and keys, the sign-in, the domains and their DNS records. A repository names a fixed commit of it and holds only its settings. It needs Node 22.18 or newer and no packages. Why it is built this way: `.spec-engine/changes/cloudflare-setup/`.

It reads first, writes only what differs, and can run before every deploy. It never deletes a DNS record, a project, a rule or an application.

## Which host

- **A new site: a Worker** with static files. Cloudflare says so itself: ["For new static sites and full-stack applications, start with Cloudflare Workers"](https://developers.cloudflare.com/pages/get-started/). wrangler sets up the code, the bindings and the domains from `wrangler.jsonc`; this program does what wrangler does not: the sign-in, before the first release.
- **A site that already runs on Pages** stays there. This program sets up everything but the upload.

## One way to go live

A site goes live only through the deploy of its own workflow. Cloudflare can also be connected to the repository on GitHub or GitLab. Then [every push is published by Cloudflare as well](https://developers.cloudflare.com/pages/configuration/git-integration/), and a Pages project without a build command shows the files of the repository in place of the site. That stays until the next own deploy: for a minute when each push has one, for hours when the workflow starts only for some files. It happened to a live site in December 2026.

**For a new site:** make the project with this program or with wrangler, never with "Connect to Git" in the dashboard. **For every site**, once and after any change by hand:

1. Look at a commit on the main branch on GitHub. A check named `Cloudflare Pages` that starts within seconds of the push, before the own deploy, comes from such a connection. A comment of `cloudflare-workers-and-pages` in a pull request is the same sign.
2. Run this program with `check: 'true'`. It names the connection and the place.
3. Switch it off in the Cloudflare dashboard, under Workers & Pages and the name of the site. **Pages:** Settings, Build, Branch control: turn off "Enable automatic production branch deployments" and set "Preview branch" to None. **Worker:** Settings, Builds, Disconnect.
4. Start the own deploy once, because the last publication of Cloudflare stays online until then.

Before the deploy the program only warns, because the deploy that follows is what puts the right site back. After it (`after: 'true'`) the run turns red. This program never switches the connection off by itself. [Deploy hooks](https://developers.cloudflare.com/pages/configuration/deploy-hooks/) are not looked for.

## Use it

Put the commit from the table of versions in place of `<commit>`, before and after the step that uploads the site:

```yaml
- uses: rutkala-lab/spec-engine-template/cloudflare@<commit> # v1.0.0 of the Cloudflare setup
  with:
    config: ops/cloudflare.config.mjs
    live: ${{ github.ref == 'refs/heads/main' }}
  env: # every name the settings use, and these two
    CLOUDFLARE_API_TOKEN: ${{ secrets.PLATFORM_DEPLOY_TOKEN }}
    CLOUDFLARE_ACCOUNT_ID: ${{ vars.PLATFORM_ACCOUNT_ID }}
    SIGN_IN_EMAILS: ${{ secrets.SIGN_IN_EMAILS }}
- run: npx wrangler pages deploy dist --project-name portal --branch "$GITHUB_REF_NAME" # a Worker: npx wrangler deploy
- uses: rutkala-lab/spec-engine-template/cloudflare@<commit> # v1.0.0 of the Cloudflare setup
  with: {config: ops/cloudflare.config.mjs, live: "${{ github.ref == 'refs/heads/main' }}", after: 'true'}
  env: # the same two
```

| Input | What it does |
| :--- | :--- |
| `live: true` | Sets up everything. Without it only the settings of previews are written, and a site with sign-in is refused until the main branch is online, because a preview without sign-in must not exist |
| `check: true` | Writes nothing and names every change it would make. Use it before the first run on an account that already holds something |
| `after: true` | Asks every address until it leads to the sign-in, or, on a public site, answers or leads to another of its addresses. Gives a new address about four minutes, then fails. Fails too when Cloudflare publishes the same branch from Git |

By hand: `node <lab>/cloudflare/run.mjs --config <file> --live --check`, with the same names in the environment.

## Settings

One default export, `.mjs` or `.ts`. A name that is not in this table is refused.

```js
export default {
  pages: {
    project: 'portal',
    compatibilityDate: '2026-12-01',
    vars: { MODE: 'live', BUCKET: { env: 'BUCKET' }, AUDIENCE: { from: 'audience' } },
    secrets: { STORAGE_KEY: { env: 'STORAGE_KEY' }, SIGNING_KEY: { random: 32 }, OLD_KEY: null },
    bindings: { r2_buckets: { FILES: { name: { env: 'BUCKET' } } } },
  },
  zone: 'example.com',
  domains: ['portal.example.com'],
  access: {
    app: 'portal',
    people: { rule: 'portal sign-in', emails: { env: 'SIGN_IN_EMAILS' } },
  },
};
```

A Worker needs only `worker: 'its-name'` and `access`.

| Setting | Meaning |
| :--- | :--- |
| `pages.project`, `pages.branch` | Name of the project; the branch that goes online (`main`), used when the project is made |
| `pages.compatibilityDate`, `pages.compatibilityFlags` | How the server part behaves |
| `pages.vars` | Open values: a text, `{ env: 'NAME' }` from the environment, or `{ from: … }`: `account` (number of the account), `team` (address of the sign-in), `audience` (number of the application; a server part needs both to check who asks) |
| `pages.secrets` | Keys: `{ env: 'NAME' }`, or `{ random: 32 }` for a new one with every run, another one for previews. A key written into the file is refused |
| `pages.bindings` | [Bindings](https://developers.cloudflare.com/pages/functions/bindings/) by the names of the API: `r2_buckets`, `kv_namespaces`, `d1_databases`, `analytics_engine_datasets` and so on |
| `pages.preview` | `vars`, `secrets` and `bindings` that are different in previews |
| `null` as a value | Deletes the name. A name that only Cloudflare holds stays, with a warning |
| `zone`, `domains` | The zone and the addresses in it |
| `worker` | Name of the Worker, in place of `pages`. Its domains stand in `wrangler.jsonc` |
| `access.app` | Name of the application. It covers every domain, the `pages.dev` address and all previews; for a Worker, the Worker itself |
| `access.people` | `rule`, a name, and the variable with the allowed addresses, a comma between. They sign in with a code sent by e-mail |
| `access.tokens` | `rule` and `clientIds: { env }`: service tokens of programs, made by hand in Cloudflare. No value, no rule |
| `access.session` | How long a sign-in lasts (`24h`) |
| `access.open` | Paths without sign-in, such as `/embed/*`. `/embed` and `/embed/*` are two |
| `access.endSessions` | `false` leaves open sessions of a removed person until they end by themselves. Otherwise a removal signs everybody out of every application with this rule |

**Two sites with the same rule share one list of people.** Give both the same variable, or each deploy undoes the other.

DNS: a missing record is made and a `CNAME` that points elsewhere is moved, with the old value printed. When an address has an `A` or `AAAA` record, the run stops: something else may answer there, and a person decides. Mail records are never read into the comparison.

## Once for every account, by the owner

1. Zero Trust switched on, for a site with sign-in.
2. A key: Manage account, Account API tokens. Only what the site uses:

   | Permission | For |
   | :--- | :--- |
   | Pages: write, or Workers Scripts: write | the site |
   | Access: Apps and Policies: write | the sign-in |
   | Access: Organizations, Identity Providers, and Groups: read | the sign-in; write only when the code by e-mail is not switched on yet |
   | Access: Service Tokens: read | `access.tokens` |
   | Zone: read, DNS: write, for the one zone | `domains` |
   | Workers Builds Configuration: read | a Worker: whether Git deploys it too. [Cloudflare takes only a key of a user](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/) for this; with another key the program says that it could not look |

   The names come from Cloudflare's description of its API; a key with exactly these was not tried.

## What it can't promise

- The check after the deploy asks the first page of each address. It does not walk through all paths.
- A server part should check the pass of each request itself as well (`Cf-Access-Jwt-Assertion`), as [Cloudflare advises](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/).
- **Not tried on a real account yet:** a Worker made before its code, `access.open`, and the look for a Git connection of a Worker (for Pages it works in two live products). All follow Cloudflare's documentation. Watch the first run.

## Change it

`npm test` in this folder. The tests use a stand-in for Cloudflare (`tests/fake.mjs`), so no key is needed.

## Versions

| Version | Commit | What changed |
| :--- | :--- | :--- |
| 1.1.0 | `b78384246f05331b50f22514b549c8722bc357d3` | Names a Git connection that publishes the site beside its own deploy. After the deploy a public address may lead to another one of the site |
| 1.0.0 | `b31267dfd479afc20192a08017d564eafbd944e9` | First shared version |

A new version gets a line here and a pull request in every repository that uses it. No tags: the reason stands in `safety/README.md`.
