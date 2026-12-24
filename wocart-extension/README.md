# @wocart/extension

The contract between a [Wocart](https://github.com/bighadj22/Wocart) store
and the extensions built into it. From 1.0, a minor version only adds to it;
a change that breaks an extension is a new major version.

An extension is code a store's owner chooses to build into their store. It
adds routes to the store's server, pages and boxes to its dashboard, blocks to
its storefront, and permissions given on the Team page; it can act when
something happens in the store, or at a set time. It reaches only what its
passport declares: its own data, the store's data through the platform's
scopes, the outside hosts it names, and the secrets it needs. It does nothing
until the store's owner has read what it asks for and turned it on.

```ts
import { defineExtension, defineServerExtension, ExtensionError } from "@wocart/extension";

export const passport = defineExtension({
  key: "notes",
  name: "Notes",
  version: "0.1.0",
  publisher: "You",
  platform: ">=10.12.0 <11.0.0",
  about: { ar: "…", en: "Notes on orders", fr: "…" },
  permissions: { view: { ar: "…", en: "See notes", fr: "…" } },
  storage: { notes: { indexes: ["orderId"] } },
});

export default defineServerExtension({
  passport,
  routes: [
    {
      method: "GET",
      path: "/notes/:id",
      permission: "notes:view",
      async handle(request, ctx) {
        const note = await ctx.storage!.collection("notes").get(request.params.id!);
        if (!note) throw new ExtensionError(404, "NOTE_NOT_FOUND", "No such note");
        return { body: note };
      },
    },
  ],
});
```

- `@wocart/extension`: the passport, server routes, `ctx` and its data,
  `ExtensionError`, and `checkPassport` / `checkRoutes` for your own tests.
- `@wocart/extension/dashboard`: pages and sidebar links, and `checkDashboard`.
  A dashboard descriptor runs only in the build, in Node; the browser gets its
  links and permissions as data, and a link's icon is one of `lucide-react`'s.
- `@wocart/extension/client`: the types of `wocart:dashboard` and
  `wocart:dashboard/ui`, the two modules a screen imports from the dashboard.

The store's build checks every extension against its platform and refuses
to build with one that fails. It also guards what an extension imports: the
contract, the dashboard's two modules (screens only), its own files and the
packages in its `dependencies` or `peerDependencies`. Never the store's own
code.

Whole extensions, written with this package alone and tested on the real
store, are in the repository's `wocart-extension/examples`: `notes`,
`loyalty`, `sheets-orders` and `size-guide`. The guides are at
[docs.wocart.store/extensions](https://docs.wocart.store/extensions).

## Settings, events, schedules and storefront blocks

```ts
export const passport = defineExtension({
  key: "thanks",
  // …
  scopes: ["orders:read"],
  settings: { words: { type: "text", label: { ar: "…", en: "What to say", fr: "…" } } },
  storage: { delivered: {} },
});

export default defineServerExtension({
  passport,
  events: {
    "shipment.delivered": (event, ctx) => ctx.storage!.collection("delivered").put(event.data.order.id, {}),
  },
  schedules: {
    tidy: { every: "day", at: "03:00", run: async (_job, ctx) => { /* … */ } },
  },
  storefront: {
    thanks: {
      label: { ar: "…", en: "Thanks", fr: "…" },
      render: (_request, ctx) => [{ type: "text", text: settingsOf(passport, ctx).words }],
    },
  },
});
```

- **Settings**: the dashboard makes the form, the store checks each value, and
  `ctx.settings` always holds every one. `settingsOf(passport, ctx)` types them.
- **Events** come at least once and in any order, after the order is saved and
  never on the shopper's request. The same event has the same `id`.
- **Schedules** run every 5 minutes to every week, in Algeria's time. A job
  with more to do returns `{ next }` and is called again.
- **Storefront blocks** are described, never HTML or script: the store checks
  the description and the theme draws it. A form's action with
  `proof: "order"` runs only for a shopper who gives an order's number and
  phone.
- **Panels** (`defineDashboardExtension`'s `panels`) are boxes in the store's
  own home, order, product and customer pages.

## Tools for AI agents

A tool lets an agent connected to the store's MCP server (Claude, ChatGPT and
others) run one of your routes. It names a route that takes a JSON body (POST,
PUT or PATCH, no `:params`); the agent's input is that body, so a tool never
does more than the route lets the member do, with the route's permission.

```ts
import { defineServerExtension, defineTool } from "@wocart/extension";

export default defineServerExtension({
  passport,
  routes: [
    { method: "POST", path: "/notes/search", permission: "notes:view", body: "json", async handle(request, ctx) { /* … */ } },
  ],
  tools: [
    defineTool({
      name: "search",
      title: "Search notes",
      description: "Finds the notes on an order. Use it before writing a new one.",
      route: "POST /notes/search",
      risk: "read",
      input: {
        type: "object",
        properties: { orderId: { type: "string", maxLength: 64, description: "The order's id" } },
        required: ["orderId"],
        additionalProperties: false,
      },
    }),
  ],
});
```

- The agent sees it as `<key>_<name>` (here `notes_search`).
- `risk` is `read`, `write` or `destructive`; `idempotent` and `openWorld`
  are optional. They become the hints a client uses to ask before a change.
- `input` and `output` are plain JSON Schema: an object at the top with
  `additionalProperties: false`, and strings, numbers, integers, booleans,
  arrays and nested objects, without `$ref`, `oneOf` or `anyOf`. Input that
  does not match, or is larger than the route takes, never reaches the route.
- The agent gets `{ success: true, result }` with your route's JSON, or
  `{ success: false, error, code }` with your `ExtensionError`'s message and
  code. Any other failure is "The extension failed", its secrets hidden.

An agent sees a tool only while the store's admin has the extension's tools
on, and only when its connection holds the route's permission. An admin
turns an extension's tools on for the exact list they were shown: when a new
version changes any tool, its tools are off until an admin turns them on
again. `checkTools` and `toolsFingerprint` are exported for your own tests.

## Building an extension into a store

An extension is an npm package whose package.json exports `./server` (a
`defineServerExtension`), `./dashboard` (a `defineDashboardExtension`), or
both. A store keeps its extensions in its `extensions/` folder, which only
this command changes:

```sh
npm run extensions -- add <package, tarball or folder>
npm run extensions -- check
npm run extensions -- list
npm run extensions -- remove <key or package>
```

`add` installs the package, runs the store's own checks on it, and leaves the
folder as it was if any refuses it. `check` reports the platform version, the
contract version, React and Lucide against the dashboard's, the build guard,
and each declared secret that is not set (its name, never a value). The
store's server and dashboard deploys run `check` first. A secret is set as
`EXT_<KEY>__<NAME>`: `wrangler secret put` for the live store; locally, in
`extensions.env` in the folder of a store made by `npm run setup`
(`npm run store:status` prints it), or `cod-server/.dev.vars` when the API
server runs by hand.

Nothing changes in a live store until it is built and deployed again.
Removing an extension keeps its data.

Licensed under Apache-2.0.
