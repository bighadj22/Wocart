/**
 * The package's public surface, as a consumer's TypeScript sees it: every
 * declaration file it ships. Any change fails here until it is reviewed and
 * accepted with `npm run api:accept`, which rewrites `api/`.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const shipped = () => [
  ...readdirSync(join(root, "dist"))
    .filter((name) => name.endsWith(".d.ts"))
    .sort()
    .map((name) => [name, readFileSync(join(root, "dist", name), "utf8")]),
  ["client.d.ts", readFileSync(join(root, "client.d.ts"), "utf8")],
];

if (process.argv.includes("--accept")) {
  rmSync(join(root, "api"), { recursive: true, force: true });
  mkdirSync(join(root, "api"));
  for (const [name, text] of shipped()) writeFileSync(join(root, "api", name), text);
  console.log(`api/ now holds the surface of ${shipped().length} declaration files`);
} else {
  test("the public surface is the one reviewed in api/", () => {
    const reviewed = readdirSync(join(root, "api")).sort();
    assert.deepEqual(shipped().map(([name]) => name).sort(), reviewed, "a declaration file was added or removed: review it, then npm run api:accept");
    for (const [name, text] of shipped()) assert.equal(text, readFileSync(join(root, "api", name), "utf8"), `${name} changed: review it, then npm run api:accept`);
  });
}
