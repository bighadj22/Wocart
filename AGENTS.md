# Wocart — repository instructions for coding agents

Wocart (formerly CodFlow) is a cash-on-delivery e-commerce platform for
Algeria: TypeScript, deployed on Cloudflare (Workers, D1, R2, KV). Package,
folder, environment-variable and domain names still say CodFlow where
renaming would break existing stores; keep them.

## Before you change anything

Every contribution has a lane, defined in `CONTRIBUTING.md` ("The three
lanes"): **green** goes straight to a pull request, **yellow** (anything new)
needs an issue labelled `approved`, **red** (database, order and shipment
lifecycle, money, sign-in and permissions, public contracts, new dependencies,
the checks themselves) needs a discussion first. Unless you work for the
maintainer, follow `.agents/skills/wocart-contribute/SKILL.md`: in a yellow or
red lane without approval, you write the proposal, not the code. The
maintainer's own instructions are the approval for their work.

## Layout

- `cod-server/` — the API (Hono on Workers, D1 through Drizzle): merchant
  `/api/*`, public `/store/*`, `/webhooks`, `/media`, `/mcp`, and sign-in
  (Better Auth, `src/auth/`).
- `cod-client-astro/` — the merchant dashboard (Astro 7, Cloudflare or Vercel
  by `DEPLOY_TARGET`): prerendered pages, plus a forwarder that passes
  `/api/auth/*` and the MCP OAuth login to cod-server. It binds nothing. React
  islands call cod-server only through `src/lib/api.ts`.
- `cod-shared/` — the D1 schema, queries, permission scopes and error codes,
  imported by relative path (`../../cod-shared/...`). Not published.
- `cod-astro/theme-00/` — the reference storefront theme. It installs
  `@wocart/storefront` and `@wocart/theme` from npm like any outside theme and
  has its own lockfile. Read `cod-astro/theme-00/AGENTS.md` before editing it.
- `wocart-extension/` — `@wocart/extension`, the contract every extension
  builds on (Apache-2.0, 1.x: only added to), with its own lockfile. The
  platform imports its source by relative path, as it imports `cod-shared`.
  `examples/` holds whole extensions built on the package alone.
- `extensions/` — a store's own extensions, gitignored, with its own
  lockfile; managed only by `npm run extensions`.
- `cod-docs/` — the developer site (Zudoku), in English, French and Arabic, with
  its own lockfile. Read `cod-docs/README.md` before editing it.

The root `package.json` has three npm workspaces (`cod-shared`, `cod-server`,
`cod-client-astro`) and the one root `package-lock.json`. Theme-00 and
`cod-docs` are deliberately outside them. Never add a lockfile to a workspace.

## Commands

```sh
npm run setup                       # repo root: install, create a local store, start the API and dashboard, point every theme at it
npm ci                              # repo root: every workspace
npm run typecheck && npm test       # repo root: cod-server, then the dashboard
cd cod-server && npm run typecheck && npm test
cd cod-server && npm run dev        # wrangler dev on :8787
cd cod-server && npm run store:theme -- setup --state <dir>   # a theme's own local store (the starter's npm run store:setup calls it)
cd cod-client-astro && npm run typecheck && npm test
cd cod-client-astro && npm run dev  # astro dev on :4321

cd cod-astro/theme-00 && npm ci && npm test && npx astro check
cd cod-docs && npm ci && npm run typecheck && npm run check:i18n

npm run contribution:check          # repo root: the change's lane, and its migrations
npm run contribution:test           # after changing scripts/contribution

cd wocart-extension && npm ci && npm run typecheck && npm test
node wocart-extension/scripts/prove-examples.mjs   # the examples built into the real server and dashboard
npm run extensions -- add <package> | remove <key> | check | list
node scripts/prove-extensions.mjs               # the command on real files, with real builds
```

First local run: `cd cod-server && npm run db:setup:local`, then
`cd cod-client-astro && npm run seed:admin` (sign-up is disabled by design).
Signing in against an unmigrated local D1 is the usual cause of a dashboard
that "doesn't work" locally.

The root also has `dev:server`, `dev:dashboard`, `db:setup:local` and
`seed:admin`, which run the package's own script. They pass no extra flags
through, so `--port` goes on the package's command.

The dashboard and a storefront both default to port 4321; run one with
`--port 4322` when developing both.

A docs build fetches `/api/openapi.json` from a local cod-server, or from
`COD_OPENAPI_URL` when set.

## Verification

- After changing TypeScript, run `npm run typecheck` in the affected package.
- After changing behavior, run `npm test` in the affected package.
- `.github/workflows/contribution.yml` checks each pull request's lane, its
  approved issue and its migrations with `scripts/contribution/`. It holds a
  token, so it runs only the main branch's copy and reads the pull request
  through GitHub's API; never make it check out the pull request.
- CI (`.github/workflows/ci.yml`) runs typecheck and tests for cod-server and
  the dashboard, and Theme-00's tests, `astro check` and build against the
  published SDKs.

## Conventions

- **Claims are verified against the code.** Never write a feature into the
  README or the docs that the code does not do.
- **Never commit secrets.** No live keys, carrier tokens or credentials in
  source, tests or fixtures. Secrets go in `wrangler secret` or `.dev.vars`
  (gitignored). The real `wrangler.toml` files are gitignored; commit only the
  `.example` templates.
- No explanatory code comments unless asked.
- **Private folders are never committed.** `docs/`, `wocart-sdk/`,
  `.agents/internal-skills/` and every theme in `cod-astro/` other than
  `theme-00` are maintainers' local folders, gitignored; never force-add them
  and never link to them from tracked files. A theme becomes public only by an
  explicit `!/cod-astro/<name>/` line in `.gitignore`. Anything developers or
  users need goes in `cod-docs`.

## Boundaries

- `cod-shared` is the single source of truth for the schema, queries, scopes
  and error codes. Never duplicate them in an app.
- **A migration never loses a store's data.** Add a new migration; never
  rewrite one that is on the main branch: self-hosted stores update from it.
  Migrations run on live stores before the new server is deployed, so each
  keeps every row and keeps the running server working:
  add first, stop reading in the next release, drop in a later one. A
  statement that deletes or rewrites rows declares it with
  `-- data-safety: <table>[.<column>] — <reason>` (or
  `-- data-safety: rebuild <table> — <reason>`), and the migration gets its
  own `src/db/migration-<NNNN>-*.e2e.test.ts` proving it on data. Never
  rebuild (DROP + RENAME) a table other tables reference: on D1 the drop
  deletes their rows through `ON DELETE CASCADE`, whatever the pragmas.
  `cod-server/src/db/migration-safety.e2e.test.ts` enforces this.
- Ask before adding a production dependency or changing the D1 schema.
- Theme-00 holds no engine logic: platform rules belong in
  `@wocart/storefront`. It imports the SDKs only through their published
  entry points (`sdk-boundary-contracts.test.ts`), and no validator reaches
  shoppers' pages (`no-validator-in-browser.test.ts`).
- The dashboard reads data only through `src/lib/api.ts`; components never call
  `fetch`, and the dashboard never queries D1 for business data.
- **Extensions join a build, never a running store.**
  cod-server and the dashboard each import their list from `#extensions`,
  which is `src/extensions/none.ts` (empty) until `npm run extensions -- add`
  writes `extensions/server.ts` and `extensions/dashboard.ts`: the server
  reads its list through an `[alias]` table it adds to
  `cod-server/wrangler.toml` (`wrangler dev` ignores the `--alias` flag; the
  top-level alias also applies to `--env production`), the dashboard reads
  `extensions/dashboard.ts` when it exists, or `WOCART_EXTENSIONS`. A
  dashboard descriptor runs only in the build, in Node: the browser's
  `#extensions` is the data list the build writes (`browserList` in
  `src/extensions/pages.ts`), so client code never imports a descriptor.
  Every extension has a passport
  (`cod-shared/extensions/passport.ts`) checked against `PLATFORM_VERSION`
  (`cod-shared/platform/version.ts`, set by each platform release), and adds
  only routes under `/api/ext/<key>/`, MCP tools named `<key>_…`, permissions
  `<key>:<action>` and pages under `/ext/<key>/`, each gated by a permission, plus panels in
  the home, order, product and customer pages, event handlers, scheduled jobs
  and storefront blocks.
  A page is a React screen in the `dashboard` or `full` frame: the build makes
  the page around it (sign-in, permission, its own Tailwind classes, read from
  the screen's package or the extension's `sources`). A screen imports only
  `wocart:dashboard` (`src/extensions/runtime/index.ts`: the member, the API)
  and `wocart:dashboard/ui` (`runtime/ui.ts`: the kit, `notify`, `makeT`);
  messages show through `notify` and the one `ToastHost`, never a toast
  library of the extension's own. React and `lucide-react` are the
  dashboard's own copies (the build dedupes them).
  `extensions/` is gitignored, so this repository commits no extension.
  `npm run extensions -- defaults` adds what a new store starts with,
  Studio (`@wocart/studio`), once.
- Theme editing (text edits, page documents, theme settings) is written by
  Studio, `@wocart/studio`: an extension, free to use, published compiled,
  its source closed. This repository only reads them; never add
  theme-writing endpoints or UI here. The one writer is
  `cod-server/scripts/theme-store.mjs document`, into a local theme store's
  test data only.

## Extensions

- **The contract is written once**, in `wocart-extension/src`. `cod-shared`
  and the apps re-export it and add only the platform's facts (its scopes,
  the keys it keeps, its version); never copy a type or a check out of it.
- **A change to the package's public surface is reviewed:** its test fails
  until `npm run api:accept` (in `wocart-extension`) records the new
  `api/*.d.ts`.
- **An extension imports only** `@wocart/extension`, the dashboard's
  `wocart:dashboard` and `wocart:dashboard/ui` (screens only), its own files
  and the packages its package.json depends on. `scripts/extension-guard.mjs`
  enforces it in the dashboard build and in `npm run extensions -- check`,
  which both deploys run first. React, react-dom and lucide-react are peers:
  one copy, the dashboard's.
- **An extension reaches only what its passport declares** (scopes, hosts,
  secrets, storage), and only the scopes in `EXTENSION_SCOPES`
  (`cod-shared/extensions/access.ts`); `GET /api/extensions` and the Apps page
  show all of it. Secrets are typed in the dashboard, kept encrypted, or set
  as `EXT_<KEY>__<NAME>`, which wins; never print their values, and never hand
  an extension what signs a member in.
- **One gate** (`openExtension`, `cod-server/src/extensions/gate.ts`) stands
  before every way into an extension's code: routes, tools, events, jobs,
  storefront blocks. It is off until an admin agrees to its grants
  (`extension_states`); one installed from npm under `@wocart/` is on. A new
  way in opens the gate first, and a new kind of access is a new grant.
- **Nothing waits for an extension.** Handlers, jobs and blocks run through
  `inBackground` with a time limit and a budget of database trips and outside
  calls; a failure is that extension's alone. Events go through the store's
  own delivery queue as the Consumer `ext_<key>`.
- **A storefront block is described, never HTML or script.**
  `descriptionProblem` checks it on the server and the theme draws it; on a
  shopper's call `ctx` only reads the store, and anything about one customer
  needs `proof: "order"`.
- **A change to the contract is proved by the examples:** they run on the real
  store in `cod-server/src/extensions/examples.e2e.test.ts`, and
  `prove-examples.mjs` builds them.
- `npm run extensions -- check` runs in both `predeploy` scripts; never
  bypass it in a deploy. A link's icon is one of `lucide-react`'s (the
  browser list imports it by name).
- `@wocart/extension` is on npm; the platform imports its source from
  `wocart-extension/`. A change to the contract is published as a new
  version before an extension can use it.
- Removing an extension keeps its data; an admin deletes it once it is off.

## Domain rules

- **Delivery belongs to the shipment.** An order's status is its processing
  only (`cod-shared/orders/lifecycle.ts`); carrier, driver, tracking and
  delivery milestones live in `shipments` and `shipment_events`, driver
  settlement in `driver_payment_lines`. `orders.driver_id`,
  `orders.company_id` and `webhook_events.order_id` still exist in D1 but not
  in the Drizzle schema; never read or write them.
- **Business events are written with the change.** A `cod-shared` writer of
  orders or shipments records its event with `recordEvent` in the same batch.
  Never dispatch a side effect from a handler. A deployed cod-server needs the
  `EVENTS_QUEUE` producer and consumer, and both crons
  (`"0 * * * *"`, `"*/5 * * * *"`), as `wrangler.toml.example` declares.
- **Carriers.** Yalidine and ZR Express send webhooks, and E-com Delivery once
  the merchant turns its one webhook per account on; they land in the
  `webhook_events` inbox and are processed after the answer
  (`cod-server/src/inbound`). NOEST, EcoTrack-platform companies, Guepex and
  E-com Delivery (webhook or not) are synced by the five-minute cron and on
  demand. Tell carriers apart by
  `provider` and `capabilities`, never by company code.
- **The dashboard never re-implements delivery rules.** It reads the lifecycle,
  the stages and each shipment action's permission from cod-shared
  (`shipments/actions.ts`), and offers only the actions a shipment's `actions`
  list opens.
- **Removal is real deletion.** A deleted product goes for good; order lines
  keep what was sold. An order with a shipment can never be deleted (a trigger
  raises `ORDER_HAS_SHIPMENT`); a finished one is archived. There is no soft
  delete. A script that wipes orders deletes `shipments` first.
- **Orders and the basket.** An order is a basket (`items[]`) or a single
  product; `normalizeOrderLines` (`cod-shared/queries/cart.ts`) is the one
  place the shapes meet. The basket lives in the shopper's browser, never in
  D1, and every line is re-priced server-side: never trust a total from the
  wire. The cart is off by default per store (`stores.cart_enabled`).
- **Languages and translations.** `stores.lang` is the primary language;
  `store_locales` lists the others, and only published ones reach
  `/store/config`. The supported list lives once, in
  `cod-shared/i18n/locales.ts`. Merchant data is translated in the
  `translations` table; the resource's own columns hold the primary language.
  A new translatable resource needs its own delete trigger. Order lines always
  take the catalog's primary-language names.
- **Theme text edits are keyed by theme** (`store_content_overrides`,
  `defineTheme({ key })`); renaming a theme's key orphans its merchants' edits.
- **Reviews.** A shopper proves a purchase with the order number and its
  phone, for a delivered order, one review per product. Photos are kept only
  as WebP from the Images binding, which drops EXIF and GPS. Every file is
  prepared as it arrives and kept on the store's media host; a review lands
  with its files in one write. Review files are deleted after their rows
  (`cod-server/src/lib/reviews/removal.ts`).
- **A store needs nothing beyond its media host.** An ImageKit store has no
  R2 bucket and its account never needs R2: never add Staging, a bucket
  binding or a Workflow that every store must have. `MEDIA_BUCKET` exists
  only for `MEDIA_HOST = "r2"`.
- **Seed data has one source, `cod-shared/starter/`.** `storeDefaultsSql`
  gives a store its default menus, collections, legal pages and, if it has
  never taken an order, a shipping profile; `demoCatalogSql` adds the starter
  catalog only to a store with no catalog of its own. Both are idempotent;
  `cod-server/scripts/seed-store.ts` (`npm run db:setup:local` / `:remote`)
  runs them. Never add seed data anywhere else.

## Known traps

- **Dashboard i18n.** UI strings come from `locales/{ar,en,fr}` through
  `useT(namespace)`, and the i18n guard test enforces parity. Placeholders and
  counts go through `t(key, values)`: a count is a plural message with one key
  per CLDR form its language has (Arabic has six); never `.replace("{n}")`.
  Relative times use `@/lib/relative-time`.
- **`PUBLIC_API_URL` is baked in at build time.** It does not go in
  `cod-client-astro/.env`, which the build ignores
  (`.dev.vars` > `wrangler.toml [vars]` > `process.env` > `.env`). Set it in
  `.dev.vars` locally and in `wrangler.toml [vars]` for production (on
  Vercel, in the shell of `npm run deploy -- --vercel`); `npm run deploy`
  refuses a bundle that contains a loopback URL.
- **Sign-in runs in cod-server, reached at the dashboard's address**
  (ADR 0027). The browser never calls sign-in on another domain: cookies stay
  first-party, including on `vercel.app` and `workers.dev`. The forwarder's
  target is `COD_SERVER_URL`, never the request's host, and each forwarded
  request is signed with `AUTH_FORWARD_SECRET` (the same value on both); a
  sign-in request without that proof is refused with 403.
- **`BETTER_AUTH_SECRET` encrypts the store's JWT signing keys** (`jwkss`).
  Changing it on a live store signs everyone out and stops tokens being
  issued; `npm run auth:check-secret` (cod-server) proves a value first.
  `BETTER_AUTH_URL` is the dashboard's address: a 401 on every call means it
  or `WORKER_SELF_URL` is wrong.
- Sign-in rate limits live in D1 (`rateLimits`, pruned hourly), counted per
  client address across every Worker instance. There is no cookie cache:
  signing out or turning a member off ends their session at once.
- The `oauthClients`/`oauthAccessTokens`/`oauthConsents` tables are legacy and
  no longer written; MCP OAuth state lives in `OAUTH_KV`
  (`@cloudflare/workers-oauth-provider`).
- **Cloud configuration** comes from the root `.env` through
  `cod-server/scripts/cloud-env.mjs` (`process.env` > `.env` > default). A new
  key goes in its `DEFAULTS` and in `.env.example` together.
  `COD_SERVER_URL` defaults to `http://localhost:8787`; Theme-00's deploy
  refuses a loopback value unless `--force-local` is passed.
- Local D1 state is shared through `.wrangler-shared/`: cod-server writes it,
  and the dashboard's dev server reads it.
- **Vite pins.** The root `overrides` pin Vite (`^8.2.2`) so astro and vitest
  share one major; removing it brings back the `Missing field 'moduleType'`
  crash. Theme-00 carries its own copy, plus `@cloudflare/vite-plugin` 1.53.1
  (newer ones break vitest there), and uses TypeScript 6 because
  `@astrojs/check` 0.9 accepts no newer.
- cod-server's unit-test mock db maps a full-table `select()` by schema column
  order: a new column breaks that table's fixtures until it is added at the
  same position. Its tests need no network or credentials.

## Skills

Five agent skills ship in `.agents/skills/`; read the `SKILL.md` that fits:

- `wocart-contribute`: change this repository and prepare the pull request.
- `wocart-propose`: write a feature request or a discussion for approval.
- `wocart-review`: review a change against this file, before or after it is
  sent.
- `wocart-setup`: set up a self-hosted store on Cloudflare, with an optional
  Vercel storefront.
- `wocart-update`: update a store to the latest code.

Nothing else belongs there.

## Endpoints

Every endpoint is declared with `defineRoute()`:

```typescript
import { defineRoute } from "@/lib/route-builder";
import { SCOPES } from "../../../../cod-shared/rbac/scopes";

const listRoute = defineRoute({
  method: "get",
  path: "/",
  auth: { scope: SCOPES.PRODUCTS_READ },
  handler: handlers.list,
});

router.openapi(listRoute.route, listRoute.handler);
```

Always take scopes from `SCOPES`, and reuse the shared response schemas in
`cod-server/src/openapi/schemas.ts`.
