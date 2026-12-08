import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ExtensionError,
  checkPassport,
  checkRoutes,
  defineExtension,
  defineServerExtension,
  hostAllowed,
  isExtensionError,
  permissionsOf,
  satisfies,
  secretBinding,
} from "@wocart/extension";
import { checkDashboard, defineDashboardExtension } from "@wocart/extension/dashboard";

const words = (text) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const passport = defineExtension({
  key: "notes",
  name: "Notes",
  version: "0.1.0",
  publisher: "Wocart",
  platform: ">=10.3.0",
  about: words("Notes on orders"),
  permissions: { view: words("See notes"), write: words("Write notes") },
  storage: { notes: { indexes: ["orderId"] } },
  scopes: ["orders:read"],
  hosts: ["api.example.com"],
  secrets: { TOKEN: words("The partner's token") },
});
const handle = () => ({ body: null });
const platform = { version: "10.3.1", takenKeys: new Set(["orders", "api"]), scopeProblem: (scope) => (scope === "team:manage" ? `its scope "${scope}" is never given to an extension: it manages members` : null) };

test("is imported by its name, as an extension's code imports it", () => {
  assert.equal(defineExtension(passport), passport);
  assert.deepEqual(permissionsOf(passport), ["notes:view", "notes:write"]);
  const server = { passport, routes: [{ method: "GET", path: "/", permission: "notes:view", handle }] };
  assert.equal(defineServerExtension(server), server);
  assert.equal(defineDashboardExtension({ passport }).passport, passport);
});

test("knows an ExtensionError from any copy of the package, and nothing that only looks like one", async () => {
  const other = await import(`${new URL("../dist/routes.js", import.meta.url).href}?another-copy`);
  assert.notEqual(other.ExtensionError, ExtensionError);
  const error = new other.ExtensionError(409, "NOTE_TAKEN", "Another note has this name");
  assert.equal(isExtensionError(error), true);
  assert.equal(isExtensionError(new ExtensionError(404, "NOTE_GONE", "gone")), true);
  assert.deepEqual([error.status, error.code, error.message, error.name], [409, "NOTE_TAKEN", "Another note has this name", "ExtensionError"]);
  assert.equal(isExtensionError(Object.assign(new Error("x"), { name: "ExtensionError", status: 404, code: "NOTE_GONE" })), false);
  assert.equal(isExtensionError({ status: 404, code: "NOTE_GONE", message: "x", [Symbol.for("wocart.extension-error")]: true }), false);
  const forged = Object.defineProperty(Object.assign(new Error("x"), { status: 500, code: "X" }), Symbol.for("wocart.extension-error"), { value: true });
  assert.equal(isExtensionError(forged), false);
  assert.equal(isExtensionError(null), false);
  for (const status of [200, 401, 500, "409"]) assert.equal(isExtensionError(new ExtensionError(status, "X_Y", "x")), false, String(status));
  const noCode = new ExtensionError(409, "X_Y", "x");
  Object.defineProperty(noCode, "code", { value: 5 });
  assert.equal(isExtensionError(noCode), false);
  assert.equal(Object.getOwnPropertyDescriptor(error, Symbol.for("wocart.extension-error"))?.enumerable, false);
});

test("checks a passport without a platform, as an author's own test does", () => {
  assert.deepEqual(checkPassport(passport), []);
  assert.deepEqual(checkPassport({ ...passport, key: "N" }), ['Extension "N": its key must be 2–32 lowercase letters, digits and single hyphens, starting with a letter']);
  assert.deepEqual(checkPassport({ ...passport, key: undefined }), ['Extension "undefined": its key must be 2–32 lowercase letters, digits and single hyphens, starting with a letter']);
  for (const key of [5, "a", "a".repeat(33), "a--b", "-a", "a_b"]) assert.match(checkPassport({ ...passport, key }).join(), /its key must be/, String(key));
  assert.deepEqual(checkPassport({ ...passport, storefront: {} }), ['Extension "notes": its passport declares "storefront", which is not a passport field']);
  assert.deepEqual(checkPassport({ ...passport, name: 7, publisher: " " }), ['Extension "notes": it has no name', 'Extension "notes": it has no publisher']);
  assert.deepEqual(checkPassport({ ...passport, scopes: ["*", "orders:read", "orders:read", 3] }), [
    'Extension "notes": its scope "*" is not one of the platform\'s',
    'Extension "notes": its scope "orders:read" is listed twice',
    'Extension "notes": its scope "3" is not one of the platform\'s',
  ]);
  assert.deepEqual(checkPassport({ ...passport, platform: ">=99.0.0" }), []);
  assert.deepEqual(checkPassport({ ...passport, about: { ar: "x", en: "x" }, secrets: { token: words("x") } }), [
    'Extension "notes": its description has no fr text',
    'Extension "notes": its secret "token" must be 1–48 uppercase letters and digits, single underscores between them',
  ]);
  assert.deepEqual(checkPassport({ ...passport, storage: { "Bad name": {} } }), ['Extension "notes": its collection "Bad name" must be lowercase letters, digits and underscores, starting with a letter, at most 64']);
});

test("checks a passport against a platform's facts, as a store's build does", () => {
  assert.deepEqual(checkPassport(passport, platform), []);
  assert.deepEqual(checkPassport({ ...passport, key: "orders" }, platform), ['Extension "orders": its key is already the platform\'s (a route, a permission or an App); choose another']);
  assert.deepEqual(checkPassport({ ...passport, platform: ">=99.0.0" }, platform), ['Extension "notes": it works with platform >=99.0.0, and this is platform 10.3.1; update the extension or the store']);
  assert.deepEqual(checkPassport({ ...passport, scopes: ["team:manage"] }, platform), ['Extension "notes": its scope "team:manage" is never given to an extension: it manages members']);
  assert.deepEqual(checkPassport({ ...passport, storefront: {} }, platform), ['Extension "notes": its passport declares "storefront", which platform 10.3.1 does not know; it needs a newer platform']);
});

test("checks routes: its own permissions, and the platform's when it knows them", () => {
  const route = (change) => ({ method: "GET", path: "/notes/:id", permission: "notes:view", handle, ...change });
  assert.deepEqual(checkRoutes(passport, [route({}), route({ method: "POST", body: "json", permission: "orders:update" })]), []);
  assert.deepEqual(checkRoutes(passport, [route({ permission: "notes:delete" })]), ['Extension "notes", GET /notes/:id: "notes:delete" is neither the platform\'s nor one this extension declares']);
  assert.deepEqual(checkRoutes(passport, [route({ permission: "orders:update" })], ["orders:read"]), ['Extension "notes", GET /notes/:id: "orders:update" is neither the platform\'s nor one this extension declares']);
  assert.deepEqual(checkRoutes(passport, [route({ permission: "anything" })]), ['Extension "notes", GET /notes/:id: "anything" is neither the platform\'s nor one this extension declares']);
  assert.deepEqual(checkRoutes(passport, [route({ body: "json" })]), ['Extension "notes", GET /notes/:id: a GET takes no body']);
});

test("checks dashboard pages and links the same way", () => {
  const page = { path: "/ext/notes", component: "/abs/Notes.tsx", frame: "dashboard", permission: "notes:view" };
  const link = { href: "/ext/notes", label: words("Notes"), icon: () => null, permission: "notes:view" };
  assert.deepEqual(checkDashboard({ passport, pages: [page], links: [link] }), []);
  assert.deepEqual(checkDashboard({ passport, pages: [{ ...page, path: "/ext/other", permission: "notes:delete" }], links: [{ ...link, label: { ar: "x", en: "x", fr: " " } }] }), [
    'Extension "notes", page /ext/other: it must be /ext/notes or under it',
    'Extension "notes", page /ext/other: "notes:delete" is neither the platform\'s nor one this extension declares',
    'Extension "notes", link /ext/notes: it must point to one of this extension\'s pages',
    'Extension "notes", link /ext/notes: it has no fr label',
  ]);
  assert.deepEqual(checkDashboard({ passport, pages: [{ ...page, permission: "orders:update" }] }, ["orders:read"]), ['Extension "notes", page /ext/notes: "orders:update" is neither the platform\'s nor one this extension declares']);
});

test("names where each secret is set, and which hosts a call may reach", () => {
  assert.equal(secretBinding("notes", "TOKEN"), "EXT_NOTES__TOKEN");
  assert.equal(secretBinding("sales-reports", "API_KEY"), "EXT_SALES_REPORTS__API_KEY");
  assert.equal(hostAllowed(["*.example.com"], "api.example.com"), true);
  assert.equal(hostAllowed(["*.example.com"], "example.com"), false);
  assert.equal(satisfies("10.3.1", ">=10.3.0 <11.0.0"), true);
  assert.equal(satisfies("11.0.0", "^10.3.0"), false);
});
