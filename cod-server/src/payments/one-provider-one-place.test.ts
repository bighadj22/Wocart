/**
 * A payment provider is its adapter, its App, and the few lists it is named
 * in. Anywhere else the platform reads `capabilities` or the provider's name:
 * the next one is added here, not hunted for through the code.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PAYMENT_PROVIDERS } from "../../../cod-shared/payments/model";

const root = resolve(__dirname, "../../..");

const NAMED_IN = {
  chargily: [
    "cod-shared/payments/model.ts",
    "cod-shared/payments/providers/chargily.ts",
    "cod-shared/queries/chargily-config.ts",
    "cod-shared/queries/apps.ts",
    "cod-shared/queries/cash-on-delivery.ts",
    "cod-shared/apps/catalog.ts",
    "cod-shared/db/schema.ts",
    "cod-shared/rbac/scopes.ts",
    "cod-server/src/payments/registry.ts",
    "cod-server/src/endpoints/apps/chargily.ts",
    "cod-server/src/endpoints/apps/routes.ts",
    "cod-server/src/events/examples.ts",
    "cod-server/src/mcp/authorize.ts",
  ],
} satisfies Record<(typeof PAYMENT_PROVIDERS)[number], string[]>;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return ["node_modules", "testing", "migrations", "test-utils"].includes(entry.name) ? [] : sources(path);
    return entry.name.endsWith(".ts") && !entry.name.includes(".test.") ? [path] : [];
  });
}

/** Comments and the examples of the API's documentation may name one. */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/example: "[^"]*"/g, "")
    .replace(/description:\s*(?:"[^"\n]*"|`(?:\\`|[^`])*`)/g, "");

describe("payment providers", () => {
  it.each(PAYMENT_PROVIDERS)("%s is named only where a provider is added", (provider) => {
    const found = ["cod-server/src", "cod-shared"].flatMap((dir) => sources(join(root, dir))).filter((path) => new RegExp(provider, "i").test(code(path)));
    expect(found.map((path) => relative(root, path)).sort()).toEqual([...NAMED_IN[provider]].sort());
  });
});
