/**
 * Where `npm run setup` keeps a checkout's local store: outside the checkout,
 * in ~/.wocart/stores/<checkout>-<id>/, the id taken from the checkout's path.
 * Its `extensions.env` holds the extensions' secrets (`EXT_…` lines) the local
 * API is started with.
 */
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { basename, join } from "node:path";

export const localStoreDir = (root) => join(homedir(), ".wocart", "stores", `${basename(root).toLowerCase().replace(/[^a-z0-9-]+/g, "-")}-${createHash("sha256").update(root).digest("hex").slice(0, 8)}`);

export const localSecretsFile = (root) => join(localStoreDir(root), "extensions.env");
