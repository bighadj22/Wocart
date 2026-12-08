# @wocart/extension

The contract between a [Wocart](https://github.com/wocart) store and the
extensions built into it. **Experimental (0.x):** it may change in any minor
version until it is declared stable.

An extension is code a store's owner chooses to build into their store. It
adds routes to the store's server, pages to its dashboard, and permissions
given on the Team page. It reaches only what its passport declares: its own
data, the store's data through the platform's scopes, the outside hosts it
names, and the secrets it needs.

```ts
import { defineExtension, defineServerExtension, ExtensionError } from "@wocart/extension";

export const passport = defineExtension({
  key: "notes",
  name: "Notes",
  version: "0.1.0",
  publisher: "You",
  platform: ">=10.3.0 <11.0.0",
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
- `@wocart/extension/client`: the types of `wocart:dashboard` and
  `wocart:dashboard/ui`, the two modules a screen imports from the dashboard.

The store's build checks every extension against its platform and refuses
to build with one that fails. It also guards what an extension imports: the
contract, the dashboard's two modules (screens only), its own files and the
packages in its `dependencies` or `peerDependencies`. Never the store's own
code.

A whole extension, its storage, routes and a dashboard page, is in the
repository's `wocart-extension/examples/notes`.

Licensed under Apache-2.0.
