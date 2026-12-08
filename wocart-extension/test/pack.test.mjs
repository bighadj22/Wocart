/** What `npm pack` ships: the built contract and its declarations, and nothing of the platform's. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

test("ships the built contract, its declarations, its licence and nothing else", () => {
  const [pack] = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: root, encoding: "utf8" }));
  const files = pack.files.map((file) => file.path).sort();
  assert.deepEqual(files.filter((file) => !file.startsWith("dist/")), ["LICENSE", "README.md", "client.d.ts", "package.json"]);
  assert.ok(files.includes("dist/index.js") && files.includes("dist/index.d.ts") && files.includes("dist/dashboard.js"));
  for (const file of files.filter((file) => file.startsWith("dist/"))) {
    const text = readFileSync(`${root}/${file}`, "utf8");
    assert.doesNotMatch(text, /cod-(shared|server|client)|\.\.\/\.\.\//, `${file} reaches outside the package`);
  }
});

test("has no dependency: what a store installs with it is only its peers, which the store already has", () => {
  const manifest = JSON.parse(readFileSync(`${root}/package.json`, "utf8"));
  assert.equal(manifest.dependencies, undefined);
  assert.deepEqual(Object.keys(manifest.peerDependencies).sort(), ["@types/react", "lucide-react", "react"]);
  for (const peer of Object.keys(manifest.peerDependencies)) assert.equal(manifest.peerDependenciesMeta[peer].optional, true);
});
