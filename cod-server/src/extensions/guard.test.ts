/**
 * The build guard on real files: an extension package written to a temporary
 * folder, its imports followed by esbuild as the store's build follows them.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { guardExtension as guard, type GuardSide as Side } from "../../../scripts/extension-guard.mjs";

const made: string[] = [];
afterAll(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

const MANIFEST = { name: "wocart-notes", type: "module", dependencies: { "@wocart/extension": "0.1.0", nanoid: "5.0.0" }, peerDependencies: { react: ">=19" }, devDependencies: { zod: "4.0.0" } };

/** A workspace holding the store's code (`cod-server/…`) and an extension package beside it. */
function workspace(files: Record<string, string>, manifest: object = MANIFEST) {
  const top = mkdtempSync(join(tmpdir(), "wocart-guard-"));
  made.push(top);
  const all = { "cod-server/src/lib/api.ts": "export const secret = 1;\n", "notes/package.json": JSON.stringify(manifest), ...files };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(top, path)), { recursive: true });
    writeFileSync(join(top, path), text);
  }
  return { top, at: (path: string) => join(top, path) };
}

const check = async (files: Record<string, string>, side: Side = "server", entry = "notes/src/server.ts", manifest?: object) => {
  const w = workspace(files, manifest);
  return guard({ entry: w.at(entry), side });
};

describe("an extension's imports", () => {
  it("are accepted when they are the contract, its own files and its own dependencies", async () => {
    expect(
      await check({
        "notes/src/server.ts": 'import { defineServerExtension } from "@wocart/extension";\nimport { nanoid } from "nanoid/non-secure";\nimport { passport } from "./passport";\nimport data from "./data.json";\nconst more = () => import("./more");\nexport default defineServerExtension({ passport, routes: [] });\nexport { nanoid, data, more };\n',
        "notes/src/passport.ts": 'import { defineExtension } from "@wocart/extension";\nexport const passport = defineExtension({} as never);\n',
        "notes/src/more.ts": "export const more = 1;\n",
        "notes/src/data.json": "{}",
      }),
    ).toEqual([]);
  });

  it("are refused when they reach the store's own code, by a relative path, an absolute one or its alias", async () => {
    const w = workspace({});
    const refusals = await check({
      "notes/src/server.ts": `import { secret } from "../../cod-server/src/lib/api";\nimport { x } from "${w.at("cod-server/src/lib/api.ts")}";\nimport { api } from "@/lib/api";\nexport { secret, x, api };\n`,
    });
    expect(refusals).toEqual([
      'wocart-notes: src/server.ts imports "../../cod-server/src/lib/api": it is outside the extension\'s own files',
      `wocart-notes: src/server.ts imports "${w.at("cod-server/src/lib/api.ts")}": it is outside the extension's own files`,
      'wocart-notes: src/server.ts imports "@/lib/api": it is the store\'s own code, by the store\'s alias',
    ]);
  });

  it("are refused when one of its own files, however deep, reaches out", async () => {
    expect(
      await check({
        "notes/src/server.ts": 'export * from "./a";\n',
        "notes/src/a.ts": 'export * from "./deep/b";\n',
        "notes/src/deep/b.ts": 'export { secret } from "../../../cod-server/src/lib/api";\n',
      }),
    ).toEqual(['wocart-notes: src/deep/b.ts imports "../../../cod-server/src/lib/api": it is outside the extension\'s own files']);
  });

  it("are refused when a package is not one it declares to install, a dev dependency included", async () => {
    expect(await check({ "notes/src/server.ts": 'import { z } from "zod";\nimport { k } from "kysely";\nexport { z, k };\n' })).toEqual([
      'wocart-notes: src/server.ts imports "zod": "zod" is not one of its dependencies or peer dependencies',
      'wocart-notes: src/server.ts imports "kysely": "kysely" is not one of its dependencies or peer dependencies',
    ]);
    const { dependencies: _dropped, ...withoutContract } = MANIFEST;
    expect(await check({ "notes/src/server.ts": 'export { defineExtension } from "@wocart/extension";\n' }, "server", "notes/src/server.ts", withoutContract)).toEqual([
      'wocart-notes: src/server.ts imports "@wocart/extension": add @wocart/extension to its dependencies',
    ]);
  });

  it("are refused when they go into its own installed packages by path", async () => {
    expect(await check({ "notes/src/server.ts": 'export * from "../node_modules/nanoid/index.js";\n', "notes/node_modules/nanoid/index.js": "export const n = 1;\n" })).toEqual([
      'wocart-notes: src/server.ts imports "../node_modules/nanoid/index.js": it is outside the extension\'s own files',
    ]);
  });

  it("give the dashboard's modules only to a screen, and Node's only to the descriptor", async () => {
    const screen = 'import { useExtension } from "wocart:dashboard";\nimport { Button } from "wocart:dashboard/ui";\nexport { useExtension, Button };\n';
    expect(await check({ "notes/src/Screen.tsx": screen }, "screen", "notes/src/Screen.tsx")).toEqual([]);
    expect(await check({ "notes/src/server.ts": screen }, "server")).toEqual([
      'wocart-notes: src/server.ts imports "wocart:dashboard": only a dashboard screen imports the dashboard\'s modules',
      'wocart-notes: src/server.ts imports "wocart:dashboard/ui": only a dashboard screen imports the dashboard\'s modules',
    ]);
    expect(await check({ "notes/src/Screen.tsx": 'export * from "wocart:dashboard/internal";\n' }, "screen", "notes/src/Screen.tsx")).toEqual([
      'wocart-notes: src/Screen.tsx imports "wocart:dashboard/internal": the dashboard gives screens only wocart:dashboard and wocart:dashboard/ui',
    ]);
    const node = 'import { fileURLToPath } from "node:url";\nexport const page = fileURLToPath(new URL("./Screen.tsx", import.meta.url));\n';
    expect(await check({ "notes/src/dashboard.ts": node }, "descriptor", "notes/src/dashboard.ts")).toEqual([]);
    expect(await check({ "notes/src/Screen.tsx": node }, "screen", "notes/src/Screen.tsx")).toEqual([
      'wocart-notes: src/Screen.tsx imports "node:url": only the dashboard descriptor, which the build reads in Node, imports Node\'s modules',
    ]);
    expect(await check({ "notes/src/server.ts": 'export { env } from "cloudflare:workers";\n' })).toEqual([
      'wocart-notes: src/server.ts imports "cloudflare:workers": a module of a runtime is not part of the extension contract',
    ]);
  });

  it("must name each module plainly: no computed import, no require", async () => {
    expect(await check({ "notes/src/server.ts": 'const name = "x";\nexport const load = () => import(name);\nexport const old = require("nanoid");\n' })).toEqual([
      'wocart-notes: src/server.ts imports "import(…)": a dynamic import names its module as a plain string, so it can be checked',
      'wocart-notes: src/server.ts imports "require(…)": an extension is ES modules: import, not require',
    ]);
  });

  it("use package imports only when its package.json declares them", async () => {
    expect(await check({ "notes/src/server.ts": 'export * from "#lib";\n' })).toEqual(['wocart-notes: src/server.ts imports "#lib": its package.json declares no imports']);
    expect(await check({ "notes/src/server.ts": 'export * from "#lib";\n', "notes/src/lib.ts": "export const a = 1;\n" }, "server", "notes/src/server.ts", { ...MANIFEST, imports: { "#lib": "./src/lib.ts" } })).toEqual([]);
  });

  it("are checked through a symlink, as an extension installed from a folder is reached", async () => {
    const w = workspace({ "notes/src/server.ts": 'export * from "../../cod-server/src/lib/api";\n' });
    symlinkSync(w.at("notes"), w.at("linked"));
    expect(await guard({ entry: w.at("linked/src/server.ts"), side: "server" })).toEqual(['wocart-notes: src/server.ts imports "../../cod-server/src/lib/api": it is outside the extension\'s own files']);
  });

  it("are refused, saying so, when the file they name does not exist", async () => {
    expect(await check({ "notes/src/server.ts": 'export * from "./missing";\n' })).toEqual(['wocart-notes: src/server.ts imports "./missing": Could not resolve "./missing"']);
  });

  it("refuse code the build cannot read, rather than pass it", async () => {
    const refusals = await check({ "notes/src/server.ts": "export const = ;\n" });
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toMatch(/^wocart-notes: could not be read: .*server\.ts: /);
  });
});
