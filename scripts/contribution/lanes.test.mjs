import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { MIGRATIONS, RED_AREAS, addedDependencies, isDescribed, laneOf, linkedIssues, migrationProblems } from "./lanes.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const change = (path, status = "modified", added = "", removed = "") => ({ path, status, added, removed });
const template = readFileSync(join(ROOT, ".github/PULL_REQUEST_TEMPLATE.md"), "utf8");

test("every red path exists, and every area is named in CONTRIBUTING.md", () => {
  const guide = readFileSync(join(ROOT, "CONTRIBUTING.md"), "utf8");
  for (const { name, paths } of RED_AREAS) {
    assert.ok(guide.includes(`**${name}**`), `${name} is not in CONTRIBUTING.md`);
    for (const path of paths) assert.ok(existsSync(join(ROOT, path)), `${path} is gone: ${name} no longer guards it`);
  }
});

test("a fix, a translation, a test and a document are green", () => {
  const { lane } = laneOf([
    change("cod-server/src/endpoints/customers/handlers.ts"),
    change("cod-client-astro/locales/ar/orders.json"),
    change("cod-shared/orders/lifecycle.test.ts"),
    change("cod-docs/pages/mcp.mdx", "added"),
  ]);
  assert.equal(lane, "green");
});

test("every red area makes a change red, whatever else it holds", () => {
  for (const { name, paths } of RED_AREAS) {
    for (const path of paths) {
      const { lane, reasons } = laneOf([change("README.md"), change(path.endsWith("/") ? `${path}x.ts` : path)]);
      assert.equal(lane, "red", path);
      assert.match(reasons[0], new RegExp(`^${name}: `));
    }
  }
});

test("a new dependency is red, a new version is not one", () => {
  assert.equal(laneOf([change("cod-server/package.json")], { newDependencies: ["zod (cod-server/package.json)"] }).lane, "red");
  assert.deepEqual(addedDependencies({ dependencies: { hono: "1" } }, { dependencies: { hono: "2", zod: "4" }, devDependencies: { tsx: "1" } }), ["zod"]);
  assert.deepEqual(addedDependencies(null, { dependencies: { hono: "1" } }), ["hono"]);
});

test("a new feature is yellow", () => {
  const existsOnBase = (path) => path.endsWith("/orders");
  const lane = (...changes) => laneOf(changes, { existsOnBase }).lane;
  assert.equal(lane(change("cod-server/src/endpoints/upsells/handlers.ts", "added")), "yellow");
  assert.equal(lane(change("cod-server/src/carriers/maystro/adapter.ts", "added")), "yellow");
  assert.equal(lane(change("cod-client-astro/src/features/upsells/api.ts", "added")), "yellow");
  assert.equal(lane(change("cod-client-astro/src/pages/upsells/index.astro", "added")), "yellow");
  assert.equal(lane(change("cod-server/src/endpoints/orders/ai-tools.ts", "added")), "yellow");
  assert.equal(lane(change("cod-server/src/endpoints/orders/routes.ts", "modified", "const a = defineRoute({")), "yellow");
  assert.equal(lane(change("cod-server/src/endpoints/orders/helper.ts", "added")), "green");
  assert.equal(lane(change("cod-server/src/endpoints/orders/routes.ts", "modified", "const b = defineRoute({", "const a = defineRoute({")), "green");
});

test("a migration on the main branch never changes, and a new one takes the next number", () => {
  const base = ["0098_storefront_tags.sql", "0099_offer_paused_reason.sql"];
  const problems = (file, status) => migrationProblems([change(MIGRATIONS + file, status)], base);
  assert.deepEqual(problems("0100_gift_wraps.sql", "added"), []);
  assert.match(problems("0099_offer_paused_reason.sql", "modified")[0], /write a new migration/);
  assert.match(problems("0099_offer_paused_reason.sql", "removed")[0], /write a new migration/);
  assert.match(problems("0092_free_shipping.sql", "added")[0], /must come after 0099/);
  assert.match(problems("gift.sql", "added")[0], /is not named/);
  assert.match(migrationProblems([change(`${MIGRATIONS}0100_a.sql`, "added"), change(`${MIGRATIONS}0100_b.sql`, "added")], base)[0], /same number/);
});

test("the template left as it is describes nothing and links nothing", () => {
  assert.equal(isDescribed(template), false);
  assert.equal(isDescribed(null), false);
  assert.deepEqual(linkedIssues(template, "bighadj22/Wocart"), []);
  assert.equal(isDescribed(`${template}\nThe order page showed the wrong commune after an edit.`), true);
});

test("an issue is linked by a word and a number, in this repository", () => {
  const body = "Closes #12, part of #7.\nFixes https://github.com/bighadj22/Wocart/issues/31\nFixes https://github.com/other/repo/issues/5\nSee #99 <!-- Closes #1 -->";
  assert.deepEqual(linkedIssues(body, "bighadj22/wocart"), [12, 7, 31]);
});
