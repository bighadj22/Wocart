---
name: wocart-setup
description: >-
  Setup runbook for a self-hosted Wocart store (formerly CodFlow). An AI agent
  following it creates the store's Cloudflare resources in the developer's
  account, fills the gitignored configuration with their real IDs, sets the
  secrets, migrates and seeds the database, deploys the API server to
  Cloudflare Workers and the dashboard and the storefront to Cloudflare or Vercel,
  puts them on the developer's domains, and verifies the result. Use when a
  developer wants to set up or deploy Wocart (or CodFlow) for the first time.
  For an install that already exists, use the wocart-update skill instead.
---

# Wocart setup — agent runbook

Wocart (formerly CodFlow) is a cash-on-delivery commerce platform for Algeria.
One store is three parts around one D1 database, which only the API server
binds:

| Part | Folder | Runs on |
| --- | --- | --- |
| API server | `cod-server/` | Cloudflare Workers |
| Merchant dashboard | `cod-client-astro/` | Cloudflare Workers or Vercel |
| Storefront: Theme-00, or a theme of your own | `cod-astro/theme-00/`, or that theme's folder | Cloudflare Workers or Vercel |

Folder names, package names, environment variables (`COD_*`) and some
template defaults still say CodFlow. That is expected; never rename them.

This runbook takes a fresh clone to a working, verified store. Follow it in
order and do not skip a check. The step-by-step guides in the checkout say the
same in more detail: `cod-docs/pages/self-hosting/` (`local.mdx`,
`configuration.mdx`, `deploy.mdx`, `media.mdx`).

## Rules for the agent

- **Tell the developer what you do, step by step,** in plain language. They
  may not be a developer. Ask before anything they must decide (names,
  domains, Vercel or Cloudflare, ImageKit or R2) and never guess a value only
  they have.
- **Create new resources for this store.** Never bind a D1 database, bucket,
  KV namespace or queue that already exists in the account: it may belong to
  another store, and migrating or seeding it would write into its data.
- **No placeholder may survive.** Every ID and URL comes from a command's
  output or from the developer.
- **Secrets never touch the shell history or a tracked file.** Pass them on
  standard input from a `chmod 600` file outside the repository, and delete
  the file afterwards.
- **Wrangler account.** If the shell exports a `CLOUDFLARE_ACCOUNT_ID` the
  login cannot access, every Wrangler command fails with
  `Authentication error [code: 10000]`. Run `unset CLOUDFLARE_ACCOUNT_ID` once
  per session, or prefix commands with `env -u CLOUDFLARE_ACCOUNT_ID`.

## Before starting — state this to the developer

> "I will create a D1 database, two KV namespaces and a queue (and an R2
> bucket only if you keep your images on R2) in your Cloudflare account, fill your configuration files with their IDs,
> migrate and seed the database, and deploy the API server, the dashboard and
> the storefront, to Cloudflare or Vercel as you choose. The API needs your
> own domain on Cloudflare. Nothing is left on example values."

## Prerequisites

- Node.js 22.12 or newer, and npm.
- A Cloudflare account. **R2** is needed only for images on R2 (step 2): it
  asks for a payment card on file, and the free tier is enough.
- A **domain on Cloudflare** for the API (for example `api.mystore.com`) and,
  for a storefront on Cloudflare, for the shop (`mystore.com`). See step 8.
- Wrangler signed in:

  ```bash
  npx wrangler whoami        # not signed in: npx wrangler login
  ```

  If it lists several accounts, ask which one to use.
- For a dashboard or storefront on Vercel: a Vercel account, and the CLI
  signed in (`npx vercel whoami`; not signed in: `npx vercel login`, which
  the developer completes in their browser).

## Step 1 — Install

```bash
npm ci                                   # repo root: API server, dashboard, shared code
(cd cod-astro/theme-00 && npm ci)        # the storefront has its own lockfile
```

Never create a lockfile inside `cod-server`, `cod-client-astro` or `cod-shared`.

## Step 2 — Decide, then name

Ask the developer these together, and write the answers down: every later
step reads them.

| Decision | Choices |
| --- | --- |
| Prefix `<p>` | short and unique, for example `mystore` |
| Domain `<domain>` | on Cloudflare; the API goes on `api.<domain>` |
| Images (step 5) | ImageKit (recommended), or R2 |
| Dashboard host | Cloudflare or Vercel; its one address, normally `dashboard.<domain>` |
| Storefront theme | Theme-00, or a theme of the developer's own (a folder made with `npm create wocart-theme`) |
| Storefront host | Cloudflare or Vercel; its address, normally `<domain>` |

Names must not collide with another store in the same account: Worker names
and **queue names are unique per account**, and deploying a duplicate
overwrites or breaks the other store. A store on ImageKit gets no bucket, and
its Cloudflare account never needs R2 turned on.

| What | Name |
| --- | --- |
| API server Worker | `<p>-server` (deployed as `<p>-server-production`, see step 7) |
| Dashboard | Worker `<p>-dashboard`, or Vercel project `<p>-dashboard` |
| Storefront | Worker `<p>-storefront`, or Vercel project `<p>-storefront` |
| D1 database | `<p>-db` |
| R2 bucket (R2 only) | `<p>-media` |
| Queue | `<p>-events` |

## Step 3 — Create the resources

```bash
npx wrangler d1 create <p>-db                              # note database_id
npx wrangler r2 bucket create <p>-media                    # only for images on R2
npx wrangler kv namespace create <p>-rate-limit            # API server: RATE_LIMIT
npx wrangler kv namespace create <p>-oauth                 # API server: OAUTH_KV (MCP sign-in)
npx wrangler queues create <p>-events
```

Record the D1 `database_id` (a UUID) and the two KV `id`s (32 hex
characters). If a name is taken, choose another; never reuse the existing
resource. If an ID cannot be read from the output, stop and show the output
to the developer.

## Step 4 — Fill the configuration

```bash
cp .env.example .env
cp cod-server/wrangler.toml.example cod-server/wrangler.toml
cp cod-client-astro/wrangler.toml.example cod-client-astro/wrangler.toml
cp cod-server/.dev.vars.example cod-server/.dev.vars
cp cod-client-astro/.dev.vars.example cod-client-astro/.dev.vars
cp cod-astro/theme-00/.dev.vars.example cod-astro/theme-00/.dev.vars
```

All of these are gitignored. Confirm it before writing any real value:

```bash
git status --short .env cod-server/wrangler.toml cod-client-astro/wrangler.toml
# must print nothing
```

**Root `.env`** — read by the database, seed, storage and storefront deploy
scripts:

```bash
COD_ACCOUNT_ID=<account id>
COD_DB_NAME=<p>-db
COD_R2_BUCKET_NAME=<p>-media                # R2 only; leave it out with ImageKit
COD_SERVER_URL=https://api.<domain>        # the API's public address (step 8)
```

**`cod-server/wrangler.toml`.** The top of the file is local development; the
`[env.production]` blocks are what the deployed API server uses. In **both**:

- `name = "<p>-server"` (top line only);
- `[[d1_databases]]`: `database_name = "<p>-db"` and its `database_id`
  (the top-level one is also what the migration scripts read);
- `[[r2_buckets]]`: `bucket_name = "<p>-media"` with R2; with ImageKit, delete
  the `[[env.production.r2_buckets]]` block (the top-level one serves local
  development only);
- `[[kv_namespaces]]`: `RATE_LIMIT` and `OAUTH_KV` with their IDs;
- the queue: `queue = "<p>-events"` in the producer **and** the consumer;
- `[[ratelimits]]`: a `namespace_id` no other store in the account uses
  (any positive integer).

`[env.production]` has one `vars = { … }` line, and it replaces the top-level
`[vars]` entirely: every production value goes on that line. Set the real
values (the domains of step 8):

```toml
ENVIRONMENT = "production"
WORKER_URL = "https://api.<domain>"
WORKER_SELF_URL = "https://api.<domain>/"
BETTER_AUTH_URL = "https://dashboard.<domain>/api/auth"
ALLOWED_ORIGINS = "https://dashboard.<domain>,https://<domain>"
STOREFRONT_URL = "https://<domain>"
```

Use the addresses decided in step 2, on either host.

- `BETTER_AUTH_URL` is the dashboard's one address followed by `/api/auth`:
  sign-in runs on the API server, but the browser reaches it at the
  dashboard's address, so cookies and tokens are issued for it.
- `ALLOWED_ORIGINS` lists the dashboard's address and the storefront's. Every
  call the browser makes to the API, after sign-in too, is accepted only
  from an address on it.
- The dashboard is opened only at that one address. If the developer wants a
  second one (its `workers.dev` or `*.vercel.app` address), it goes in both
  `AUTH_TRUSTED_ORIGINS` (sign-in) and `ALLOWED_ORIGINS` (every other call).
- `ENVIRONMENT = "production"` turns on the `ALLOWED_ORIGINS` check; without
  it the API answers any website.

The media values come in step 5.

**`cod-client-astro/wrangler.toml`:**

- `name = "<p>-dashboard"`;
- `[vars]`: `PUBLIC_API_URL = "https://api.<domain>"` and
  `COD_SERVER_URL = "https://api.<domain>"`.

The dashboard binds no database and no KV namespace: its one server route
forwards sign-in to the API server. Fill this file for a dashboard on Vercel
too: `npm run deploy -- --vercel` falls back to its `PUBLIC_API_URL`.

`PUBLIC_API_URL` is written into the dashboard's code when it is built: set it
in `wrangler.toml` (production) and in `cod-client-astro/.dev.vars` (local,
`http://localhost:8787`), never in `cod-client-astro/.env`, which the build
ignores.

**The storefront's `wrangler.jsonc`** (`cod-astro/theme-00/wrangler.jsonc`, or the theme of your own's): `"name": "<p>-storefront"`.

**Check that no example value is left:**

```bash
grep -n "= \"codflow-server\"\|= \"codflow-dashboard\"\|00000000\|<your-\|your_\|your-store\|example\.com\|codflow-images\|codflow-os-db\|codflow-db\|codflow-events\|\"lp-image\|\"review-media" \
  cod-server/wrangler.toml cod-client-astro/wrangler.toml
```

Only comment lines may match. Fix every other hit before going on.

## Step 5 — Choose where images live

Ask the developer. A store keeps its images where they start, so decide now.

- **ImageKit (recommended: fast in Algeria).** They need the URL endpoint
  (`https://ik.imagekit.io/<id>`), the public key and the private key
  (ImageKit → Developer options). In `[env.production]` `vars`:

  ```toml
  MEDIA_HOST = "imagekit"
  MEDIA_DELIVERY = "imagekit"
  MEDIA_ORIGIN = "https://ik.imagekit.io/<id>/stores/<p>"
  IMAGEKIT_PUBLIC_KEY = "public_…"
  IMAGEKIT_FOLDER = "/stores/<p>"
  ```

  The private key is a secret (step 7). With R2 instead, remove the two
  `IMAGEKIT_*` keys from the line.
- **Cloudflare R2 on their domain.** Connect a custom domain to the bucket
  (`media.<domain>`, R2 → bucket → Settings) and turn on **Images →
  Transformations** for that zone, or resized pictures do not load:

  ```toml
  MEDIA_HOST = "r2"
  MEDIA_DELIVERY = "cloudflare"
  MEDIA_ORIGIN = "https://media.<domain>"
  ```

With ImageKit the deployed store has no bucket: every file, review photos
included, is prepared as it arrives and kept on ImageKit. Local development
needs nothing: the top-level values serve the
local bucket through the local server. The storefront takes no media setting;
the API tells it. Details: `cod-docs/pages/self-hosting/media.mdx`.

## Step 6 — Generate the keys

Generate each once and keep it for the credentials file (step 10):

```bash
openssl rand -hex 32      # STORE_API_KEY           the storefront's key to the API
openssl rand -hex 32      # BETTER_AUTH_SECRET      the API server's sign-in secret
openssl rand -hex 32      # AUTH_FORWARD_SECRET     the same on the API server and the dashboard
openssl rand -hex 32      # MCP_LOGIN_TICKET_SECRET the API server's AI-agent sign-in
openssl rand -hex 32      # REVIEW_UPLOAD_SECRET    the API server's review uploads
(cd cod-astro/theme-00 && npx astro create-key)   # ASTRO_KEY the storefront build's key
```

Put the local values in the `.dev.vars` files if the developer will also run
the store locally (`cod-docs/pages/self-hosting/local.mdx`).

Studio's preview keys are made by its own command: see **Studio, added by
default** below, and run it now.

## Step 7 — Database, then the three parts

**The database.** Migrate the local copy too: the admin seeder writes both.

```bash
cd cod-server
npm run db:migrate:local
npm run db:migrate:remote
STORE_API_KEY=<STORE_API_KEY> npm run db:seed:remote
```

`db:seed:remote` creates the store, its API key (it keeps only a hash), the
menus, the default collections, the four legal pages and a shipping profile.
Running it again changes nothing the store has. The starter catalog with
photos is not part of a self-hosted setup: its pictures are not in this
repository.

**The API server.** It deploys with its production settings, as
`<p>-server-production`:

```bash
npm run deploy -- --env production
```

Then its secrets, on the same Worker. Each one goes through a file, one
value at a time:

```bash
printf '%s' '<value>' > ~/.wocart-secret && chmod 600 ~/.wocart-secret
npx wrangler secret put BETTER_AUTH_SECRET --env production < ~/.wocart-secret
rm ~/.wocart-secret
# the same three lines for AUTH_FORWARD_SECRET, MCP_LOGIN_TICKET_SECRET,
# REVIEW_UPLOAD_SECRET, and IMAGEKIT_PRIVATE_KEY with ImageKit
```

**The dashboard**, on the host decided in step 2. It holds no data either
way: it serves its pages and forwards sign-in to the API server. Its
`AUTH_FORWARD_SECRET` is the **same value** the API server got: write it to
`~/.wocart-secret` again first (`chmod 600`), and remove the file after.

- **Cloudflare:**

  ```bash
  cd ../cod-client-astro
  npm run deploy
  npx wrangler secret put AUTH_FORWARD_SECRET < ~/.wocart-secret
  ```

- **Vercel:** create and link the project, set the two values the dashboard
  reads when it runs, then deploy. The build runs on this machine and the
  finished build is uploaded:

  ```bash
  cd ../cod-client-astro
  npx vercel project add <p>-dashboard
  npx vercel link --yes --project <p>-dashboard
  printf '%s' 'https://api.<domain>' | npx vercel env add COD_SERVER_URL production
  npx vercel env add AUTH_FORWARD_SECRET production --sensitive < ~/.wocart-secret
  PUBLIC_API_URL=https://api.<domain> npm run deploy -- --vercel
  ```

  Then add the dashboard's address to the project (step 8). Vercel also
  gives the project `*.vercel.app` addresses: they are not the dashboard's
  address and sign-in refuses them (step 4).

Then, for either host, create the admin:

```bash
ADMIN_EMAIL=<email> ADMIN_NAME=<name> npm run seed:admin:remote
```

`npm run deploy` builds first, keeps local values out of the build, and stops
if the result would call `localhost`. `seed:admin:remote` prints the admin's
password and a merchant API key once: copy them into the credentials file.

**The storefront**, on the host decided in step 2. Write each secret it
needs to `~/.wocart-secret` (`chmod 600`) just before the command that reads
it.

- **Cloudflare:**

  ```bash
  cd ../cod-astro/theme-00
  ASTRO_KEY=<ASTRO_KEY> npm run deploy
  npx wrangler secret put STORE_API_KEY < ~/.wocart-secret   # STORE_API_KEY's value
  ```

  The deploy takes `COD_SERVER_URL` from the root `.env` and refuses a
  `localhost` value. Passing `ASTRO_KEY` keeps it the same across deploys, so
  pages already cached keep working. This Worker has no `workers.dev`
  address: it is reached only through the domain added in step 8.
- **Vercel:** from `cod-astro/theme-00`, create and link the project, set
  its environment, then deploy (Vercel builds it):

  ```bash
  cd ../cod-astro/theme-00
  npx vercel project add <p>-storefront
  npx vercel link --yes --project <p>-storefront
  printf 'vercel' | npx vercel env add DEPLOY_TARGET production
  printf '%s' 'https://api.<domain>' | npx vercel env add COD_SERVER_URL production
  npx vercel env add STORE_API_KEY production < ~/.wocart-secret   # STORE_API_KEY's value
  npx vercel env add ASTRO_KEY production < ~/.wocart-secret       # ASTRO_KEY's value
  npx vercel --prod
  ```

  `DEPLOY_TARGET=vercel` is what makes the build produce a Vercel site.

**A theme of your own** (made with `npm create wocart-theme`), instead of
Theme-00, from its own folder. It reads `COD_SERVER_URL` and `STORE_API_KEY`
when it runs, so they are the host's secrets, never part of the build:

- **Cloudflare:**

  ```bash
  cd <the theme's folder>
  npm ci
  npm run build
  npx wrangler deploy
  printf '%s' 'https://api.<domain>' | npx wrangler secret put COD_SERVER_URL
  npx wrangler secret put STORE_API_KEY < ~/.wocart-secret   # STORE_API_KEY's value
  ```

  Like Theme-00, the Worker has no `workers.dev` address: add its domain in
  step 8.
- **Vercel:** the build runs on this machine and the finished build is uploaded:

  ```bash
  cd <the theme's folder>
  npm ci
  npx vercel project add <p>-storefront
  npx vercel link --yes --project <p>-storefront
  printf '%s' 'https://api.<domain>' | npx vercel env add COD_SERVER_URL production
  npx vercel env add STORE_API_KEY production --sensitive < ~/.wocart-secret
  npm run build:vercel
  npx vercel deploy --prebuilt --prod
  ```

Remove `~/.wocart-secret` once the last secret is set.

## Step 8 — Domains

Cloudflare blocks one `*.workers.dev` Worker from calling another (error
1042), so **the API must be on the developer's domain**. In the Cloudflare
dashboard, open each Worker → **Settings → Domains & Routes → Add → Custom
domain**:

| Worker | Domain |
| --- | --- |
| `<p>-server-production` | `api.<domain>` |
| `<p>-dashboard` | `dashboard.<domain>`, the address `BETTER_AUTH_URL` names |
| `<p>-storefront` | `<domain>` (required on Cloudflare) |

A dashboard or storefront on Vercel gets its domain in its Vercel project
instead: **Settings → Domains → Add**, then the DNS record Vercel shows, in
the domain's Cloudflare DNS.

If an address changed from what step 4 assumed, update it everywhere and
redeploy what changed:

| File | Values | Redeploy |
| --- | --- | --- |
| `cod-server/wrangler.toml` `[env.production]` | `WORKER_URL`, `WORKER_SELF_URL`, `BETTER_AUTH_URL`, `ALLOWED_ORIGINS`, `STOREFRONT_URL` | `npm run deploy -- --env production` |
| `cod-client-astro/wrangler.toml` | `PUBLIC_API_URL`, `COD_SERVER_URL` | `npm run deploy` (rebuilds) |
| the dashboard's Vercel project | `COD_SERVER_URL` (`npx vercel env add COD_SERVER_URL production --force`) | `PUBLIC_API_URL=… npm run deploy -- --vercel` |
| root `.env` | `COD_SERVER_URL` | the storefront's deploy |

## Step 9 — Verify

Do not go on past a failing check.

| Check | Expected |
| --- | --- |
| `curl -s -o /dev/null -w "%{http_code}\n" https://api.<domain>/api/docs` | `200` |
| `curl -s -X POST https://dashboard.<domain>/api/auth/sign-in/email -H "Content-Type: application/json" -H "Origin: https://dashboard.<domain>" -d '{"email":"<admin>","password":"<password>"}'` | `200` and the user |
| The CORS check below | the dashboard's address |
| The developer signs in to the dashboard | the orders screen loads |
| The developer opens the storefront | the home page shows the store |
| The developer places a test order on the storefront | it appears in the dashboard's orders |

The CORS check: the API must answer the dashboard's address back. Any other
value means that address is missing from `ALLOWED_ORIGINS`.

```bash
curl -s -D - -o /dev/null -X OPTIONS https://api.<domain>/api/orders \
  -H "Origin: https://dashboard.<domain>" | grep -i access-control-allow-origin
```

Always send the `Origin` header: without it the check passes while real
browsers are refused. While a check fails, read the Worker's errors:
`npx wrangler tail <worker-name> --format pretty`.

## Step 10 — Hand over

Write a credentials file **outside the repository**, readable only by the
developer (`chmod 600`, for example `~/wocart-<p>-credentials.md`), with every
value in its own code block: the admin email and password, the merchant API
key, `STORE_API_KEY`, `BETTER_AUTH_SECRET`, `AUTH_FORWARD_SECRET`, `MCP_LOGIN_TICKET_SECRET`,
`REVIEW_UPLOAD_SECRET`, `ASTRO_KEY`, and the three addresses. Read values from
the files and command output, never retype them. Show secrets in the chat at
most once, and tell the developer to move them to a password manager.

Then print what was created:

| Resource | Name | ID | Where it is bound |
| --- | --- | --- | --- |
| D1 | `<p>-db` | `<uuid>` | `cod-server/wrangler.toml` |
| R2 (R2 only) | `<p>-media` | — | `cod-server/wrangler.toml` |
| KV | `<p>-rate-limit`, `<p>-oauth` | `<ids>` | `cod-server/wrangler.toml` |
| Queue | `<p>-events` | — | `cod-server/wrangler.toml` |
| Workers | `<p>-server-production`, and `<p>-dashboard`, `<p>-storefront` on Cloudflare | — | their domains |
| Vercel projects | `<p>-dashboard`, `<p>-storefront` on Vercel | — | their domains |

And tell them how updates work: "When Wocart publishes an update, ask your AI
agent to *update Wocart*. It follows the `wocart-update` skill in this
repository: it keeps your resources, secrets and data, applies what is new,
and redeploys. You never run this setup again."

## Optional features

All are off until the merchant turns them on in the dashboard (**Apps**):
Meta Pixel and Conversions API, Meta ads reporting (a Meta token pasted in
**Apps → Meta → Ads reporting**), WhatsApp phone verification (DZVerify), bot
protection (Turnstile), email (Sendili), the WhatsApp button, Telegram
notifications, reviews, and Microsoft Clarity and PostHog on the storefront
(the merchant pastes the id or key from their own account). Carriers are
added under delivery companies; Yalidine and ZR Express each need their
webhook secret, and E-com Delivery's optional webhook is turned on from its
credentials page. Offer them after
step 9, never set them up unasked. Guides: `cod-docs/pages/features/`.

## Studio, added by default

Studio (`@wocart/studio`), the theme editor, is built into every new store:
it adds **Design** to the dashboard, where the merchant edits the
storefront's pages, settings and text, previews them, then publishes. It is
free to use under its own licence; it is compiled, not open source. Tell the
developer, and add it before step 7's deploys:

```bash
npm run extensions -- defaults
npx @wocart/studio keys --out .wocart-studio-keys \
  --server-vars cod-server/.dev.vars --storefront-vars cod-astro/theme-00/.dev.vars
```

- `defaults` adds Studio once and records it: if the developer removes it
  (`npm run extensions -- remove design`), it stays removed.
- `keys` makes the preview key pair into `.wocart-studio-keys/` (ignored by
  git), the private half readable only by its owner. It never prints the
  private key; never show it either.
- The API server gets the private key (step 7, after its deploy):
  `npx wrangler secret put EXT_DESIGN__PREVIEW_SIGNING_KEY --env production < ../.wocart-studio-keys/preview-signing-key.json`
  from `cod-server`.
- The storefront gets the public key as `WOCART_PREVIEW_KEY`, from
  `cod-astro/theme-00`: `npx wrangler secret put WOCART_PREVIEW_KEY < ../../.wocart-studio-keys/preview-key.json`
  on Cloudflare, `npx vercel env add WOCART_PREVIEW_KEY production < ../../.wocart-studio-keys/preview-key.json`
  on Vercel.
- Studio reads the theme from the storefront: after step 8, set
  **Settings → General → Storefront domain** to the storefront's domain.
- Verify: **Design** opens the storefront, an edit shows in the preview, and
  **Publish** changes the live storefront.
- Add `.wocart-studio-keys/` to the hand-over backup (step 10).

## Other extensions (only when the developer asks)

An extension is code the developer chooses to build into their store: API
routes, dashboard pages, permissions for the **Team** page. Add one only
when they name it; never one they did not choose. Guide:
`cod-docs/pages/extensions.mdx`.

```bash
npm run extensions -- add <package, tarball or folder>
npm run extensions -- check
```

- `add` refuses an extension this platform does not accept and then changes
  nothing. Read its message to the developer.
- `check` names each secret an extension needs as `EXT_<KEY>__<NAME>`. Ask the
  developer for each value, and set it on the API server the way step 7 sets
  secrets: `npx wrangler secret put EXT_<KEY>__<NAME> --env production < ~/.wocart-secret`.
- Then redeploy the API server, then the dashboard (step 7's commands). Both
  deploys run `check` first.
- Verify: **Apps → Built into this store** lists it, with what it reaches.
  Tell the developer what it can see (an extension that sees customers'
  personal data is marked there).
- `extensions/` is not in git. Tell the developer that this folder must stay
  with the checkout they deploy from, and add it to the hand-over backup.

## Running locally

```bash
cd cod-server && npm run db:setup:local && npm run dev        # http://localhost:8787
cd cod-client-astro && npm run seed:admin && npm run dev      # http://localhost:4321
cd cod-astro/theme-00 && npm run dev -- --port 4322           # http://localhost:4322
```

Studio locally: the two commands of **Studio, added by default** (they write
the local keys), then **Settings → General → Storefront domain** set to
`localhost:4322`.

Local data lives in `.wrangler-shared/` at the repository root, shared by the
API server and the dashboard. Signing in against an unmigrated local database
is the usual reason the local dashboard "does not work".

## Troubleshooting

| Problem | Cause | Fix |
| --- | --- | --- |
| Every Wrangler command: `Authentication error [code: 10000]` | A stale `CLOUDFLARE_ACCOUNT_ID` in the shell | `unset CLOUDFLARE_ACCOUNT_ID` |
| `wrangler r2 bucket create` fails | R2 is not enabled (it asks for a payment card) | Enable R2 in the dashboard and retry, or keep images on ImageKit, which needs no bucket |
| `npm run deploy -- --vercel`: "not linked to a Vercel project" | `cod-client-astro` was not linked | `npx vercel link --yes --project <p>-dashboard`, set its two values (step 7), deploy again |
| Deploy fails on a binding | An example value is left | Re-run the step 4 check |
| Deploy fails: a queue already exists | The name belongs to another store in the account | Use this store's prefix (step 2) |
| Sign-in answers 500 | The deployed database is not migrated | `npm run db:migrate:remote` in `cod-server` |
| Sign-in answers `403 INVALID_ORIGIN` | The dashboard is opened on an address the API server does not know | `BETTER_AUTH_URL` names the dashboard's address; any other goes in `AUTH_TRUSTED_ORIGINS` and `ALLOWED_ORIGINS`; redeploy the API |
| Sign-in answers `503 SIGN_IN_NOT_CONFIGURED` | A sign-in secret is missing or short | `BETTER_AUTH_SECRET` and `AUTH_FORWARD_SECRET` on the API server, `AUTH_FORWARD_SECRET` and `COD_SERVER_URL` on the dashboard |
| Sign-in answers `502 SIGN_IN_UNREACHABLE` | The dashboard cannot reach the API's sign-in | `COD_SERVER_URL` must be the API's own domain (not `workers.dev`); deploy the API before the dashboard |
| Sign-in answers `403 SIGN_IN_NOT_FORWARDED` | The two `AUTH_FORWARD_SECRET` values differ | Set the same value on both |
| Signed in, but every screen fails to load, and the browser console names CORS | The dashboard's address is not in `ALLOWED_ORIGINS` | Add it in `[env.production]`'s `vars`; redeploy the API |
| Sign-in or screens fail on a `*.vercel.app` or `workers.dev` address | It is not the dashboard's address | Open the address `BETTER_AUTH_URL` names, or list the other in `AUTH_TRUSTED_ORIGINS` and `ALLOWED_ORIGINS` |
| Signed in, but every screen fails with 401 | The API server cannot check the dashboard's sign-in | `BETTER_AUTH_URL` must be the dashboard's `/api/auth` address and `WORKER_SELF_URL` the API's own, in `[env.production]`; redeploy the API |
| The dashboard calls `localhost` | It was built with the local `PUBLIC_API_URL` | `npm run deploy` in `cod-client-astro` (it rebuilds) |
| The storefront shows an unavailable store | It cannot reach the API | `COD_SERVER_URL` must be the API's domain (not `workers.dev`, not `localhost`), and `STORE_API_KEY` the key given to `db:seed:remote` |
| The storefront has no address | Theme-00 does not use `workers.dev` | Add its custom domain (step 8) |
| Storefront deploy refuses `COD_SERVER_URL` | The root `.env` still says `localhost` | Set the API's domain, deploy again |
| Image uploads fail with `MEDIA_NOT_CONFIGURED` | A media value or the ImageKit secret is missing | Step 5 and step 7, then redeploy the API |
| Resized pictures do not load on R2 | Images Transformations are off for the zone | Turn them on for the media domain's zone |
| The local storefront crashes with `Missing field 'moduleType'` | Two Vite versions installed | `rm -rf node_modules && npm ci` (repo root, and in `cod-astro/theme-00`) |
| `Address already in use` on 8787 or 4321 | Another dev server is running | Stop it, or run the storefront with `--port 4322` |
