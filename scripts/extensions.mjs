/**
 * The store's extensions: `npm run extensions -- add <package> | remove <key or package> | trust <package> | check | list | defaults`.
 *
 * They live in `extensions/` at the repository's root, ignored by git, with
 * their own package.json and lockfile. An extension is an npm package whose
 * package.json exports `./server`, `./dashboard`, or both. This keeps two
 * lists the store's builds read: `extensions/server.ts` (the server's
 * `#extensions`, through the alias in cod-server/wrangler.toml) and
 * `extensions/dashboard.ts` (the dashboard's, found by its config).
 *
 * `defaults` adds what a new store starts with (Studio, `@wocart/studio`),
 * once: the folder records it, so an extension the owner removes stays
 * removed.
 *
 * An extension that asks for the whole store database (`storeDb`) is refused
 * unless it is verified, or named here: `trust` records it in the folder's
 * package.json, for an extension you wrote or whose code you read.
 *
 * Nothing changes in a live store until it is built and deployed again.
 * Removing an extension keeps its data; deleting that is a separate step.
 *
 * `check` runs the same checks as the store's builds, with this platform:
 * passports, routes, pages and links; the contract version and the versions
 * of React and Lucide the dashboard gives; the secrets each declares (names
 * only, never values); and the build guard on every file it builds from.
 *
 * Folders, for tests: WOCART_EXTENSIONS_DIR, WOCART_SERVER_CONFIG, WOCART_DEV_VARS, WOCART_LOCAL_SECRETS;
 * and WOCART_DEFAULT_EXTENSIONS, the defaults as specs (comma-separated).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { guardExtension } from "./extension-guard.mjs";
import { localSecretsFile } from "./local-store.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FOLDER = resolve(process.env.WOCART_EXTENSIONS_DIR ?? join(REPO, "extensions"));
const SERVER_CONFIG = resolve(process.env.WOCART_SERVER_CONFIG ?? join(REPO, "cod-server", "wrangler.toml"));
const DEV_VARS = resolve(process.env.WOCART_DEV_VARS ?? join(REPO, "cod-server", ".dev.vars"));
const LOCAL_SECRETS = resolve(process.env.WOCART_LOCAL_SECRETS ?? localSecretsFile(REPO));
const CONTRACT = join(REPO, "wocart-extension", "package.json");
const SERVER_LIST = join(FOLDER, "server.ts");
const DASHBOARD_LIST = join(FOLDER, "dashboard.ts");
/** What a new store starts with. */
const DEFAULTS = process.env.WOCART_DEFAULT_EXTENSIONS?.split(",").filter(Boolean) ?? ["@wocart/studio"];
/** Packages the dashboard gives every screen: one copy, the dashboard's. */
const SHARED_PEERS = ["react", "react-dom", "lucide-react"];

class Refused extends Error {}
/** A path as the developer reads it: from the repository's root when inside it. */
const shown = (path) => {
  const from = relative(REPO, path);
  return from.startsWith("..") || isAbsolute(from) ? path : from;
};
/** The list as Wrangler's alias names it: a path, so `./` or `../` first, never a bare name it would take for a package. */
const aliasValue = () => {
  const path = relative(dirname(SERVER_CONFIG), SERVER_LIST).split(sep).join("/");
  return path.startsWith("../") ? path : `./${path}`;
};
const say = (line = "") => console.log(line);
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const npm = (args) => execFileSync("npm", [...args, "--no-audit", "--no-fund"], { cwd: FOLDER, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });

function ensureFolder() {
  mkdirSync(FOLDER, { recursive: true });
  const manifest = join(FOLDER, "package.json");
  if (!existsSync(manifest)) {
    writeFileSync(manifest, `${JSON.stringify({ name: "wocart-store-extensions", private: true, type: "module", description: "The extensions built into this store. Managed by npm run extensions.", dependencies: {} }, null, 2)}\n`);
  }
}

const dependencies = () => (existsSync(join(FOLDER, "package.json")) ? Object.keys(readJson(join(FOLDER, "package.json")).dependencies ?? {}).sort() : []);

/** The file an export of a package points at, for an import. */
function exported(target) {
  if (typeof target === "string") return target;
  if (target && typeof target === "object") return exported(target.import ?? target.default ?? target.node ?? null);
  return null;
}

/** An installed package's extension entries, or null when it is not an extension. */
function entriesOf(name) {
  const root = join(FOLDER, "node_modules", ...name.split("/"));
  const manifest = readJson(join(root, "package.json"));
  const exports = manifest.exports && typeof manifest.exports === "object" ? manifest.exports : {};
  const server = exported(exports["./server"]);
  const dashboard = exported(exports["./dashboard"]);
  if (!server && !dashboard) return null;
  return { name, version: manifest.version, root, manifest, server: server ? join(root, server) : null, dashboard: dashboard ? join(root, dashboard) : null };
}

/** The folder's dependencies that are extensions, or claim to be; the contract itself may be pinned beside them. */
function installed() {
  const contract = readJson(CONTRACT).name;
  return dependencies()
    .filter((name) => name !== contract)
    .map((name) => entriesOf(name) ?? { name, notExtension: true });
}

const REGISTRY = "https://registry.npmjs.org/";

/** Where npm installed a package from, as the folder's lockfile records it: the npm registry (with its checksum), a local folder, or anything else. */
function sourceOf(name) {
  const lock = join(FOLDER, "package-lock.json");
  const entry = existsSync(lock) ? readJson(lock).packages?.[`node_modules/${name}`] : undefined;
  if (!entry) return "other";
  if (entry.link) return "folder";
  return typeof entry.resolved === "string" && entry.resolved.startsWith(`${REGISTRY}${name}/-/`) && typeof entry.integrity === "string" ? "registry" : "other";
}

const trusted = () => {
  const names = existsSync(join(FOLDER, "package.json")) ? readJson(join(FOLDER, "package.json")).wocart?.trusted : null;
  return Array.isArray(names) ? names : [];
};

function writeTrusted(names) {
  const manifest = join(FOLDER, "package.json");
  const { wocart: { trusted: _, ...wocart } = {}, ...rest } = readJson(manifest);
  const kept = [...new Set(names)].sort();
  const own = { ...wocart, ...(kept.length > 0 ? { trusted: kept } : {}) };
  writeFileSync(manifest, `${JSON.stringify({ ...rest, ...(Object.keys(own).length > 0 ? { wocart: own } : {}) }, null, 2)}\n`);
}

function writeLists(extensions) {
  const list = (side) => {
    const own = extensions.filter((extension) => extension[side]);
    const imports = own.map((extension, index) => `import extension${index} from ${JSON.stringify(`${extension.name}/${side}`)};`);
    const packages = side === "server" ? `\nexport const packages = [${own.map((extension) => JSON.stringify({ name: extension.name, version: extension.version, source: sourceOf(extension.name), ...(trusted().includes(extension.name) ? { trusted: true } : {}) })).join(", ")}];\n` : "";
    return `// Written by npm run extensions; edit the list with add and remove.\n${imports.join("\n")}${imports.length ? "\n" : ""}\nexport default [${own.map((_, index) => `extension${index}`).join(", ")}];\n${packages}`;
  };
  writeFileSync(SERVER_LIST, list("server"));
  writeFileSync(DASHBOARD_LIST, list("dashboard"));
}

/** The server config's `#extensions` alias: what it points at, or null when it has none. */
function serverAlias() {
  if (!existsSync(SERVER_CONFIG)) return { config: false, target: null };
  const text = readFileSync(SERVER_CONFIG, "utf8");
  const section = /^\[alias\]\s*$([\s\S]*?)(?=^\[|$(?![\s\S]))/m.exec(text);
  const line = section && /^\s*"#extensions"\s*=\s*"([^"]+)"\s*$/m.exec(section[1]);
  const value = line?.[1] ?? null;
  return { config: true, text, hasSection: !!section, target: value === null ? null : /^(?:\.{1,2}\/|\/)/.test(value) ? resolve(dirname(SERVER_CONFIG), value) : `the package "${value}"` };
}

function ensureAlias() {
  const alias = serverAlias();
  if (!alias.config) return `cod-server has no ${shown(SERVER_CONFIG)} yet; once it does, run npm run extensions -- check`;
  if (alias.target === SERVER_LIST) return null;
  if (alias.target) throw new Refused(`${shown(SERVER_CONFIG)} points "#extensions" at ${alias.target.startsWith("the package") ? alias.target : shown(alias.target)}, not at ${shown(SERVER_LIST)}; change it by hand if this store's extensions are the folder's`);
  if (alias.hasSection) throw new Refused(`${shown(SERVER_CONFIG)} has an [alias] table; add "#extensions" = "${aliasValue()}" to it`);
  writeFileSync(SERVER_CONFIG, `${alias.text.replace(/\n*$/, "\n")}\n[alias]\n"#extensions" = "${aliasValue()}"\n`);
  return null;
}

/** Versions of the contract from before 1.0 that 1.x still speaks: it only added to them. */
const SPOKEN_BEFORE_1 = ["0.2"];

/** Whether a platform speaking contract `ours` runs an extension built with `theirs`: the same major, no newer than ours. */
const speaks = (ours, theirs) => {
  const [major, minor] = ours.split(".").map(Number);
  const [theirMajor, theirMinor] = theirs.split(".").map(Number);
  if (theirMajor === 0) return major === 1 ? SPOKEN_BEFORE_1.includes(`0.${theirMinor}`) : major === 0 && theirMinor === minor;
  return theirMajor === major && theirMinor <= minor;
};

function versionProblems(extension, platform) {
  const problems = [];
  const contract = readJson(CONTRACT).version;
  const req = createRequire(join(extension.root, "package.json"));
  let used = null;
  try {
    used = readJson(req.resolve("@wocart/extension/package.json")).version;
  } catch {
    problems.push(`${extension.name}: @wocart/extension is not installed with it; add it to its dependencies`);
  }
  if (used && !speaks(contract, used)) problems.push(`${extension.name}: built with @wocart/extension ${used}; this store's platform speaks ${contract}`);
  for (const peer of SHARED_PEERS.filter((peer) => extension.manifest.peerDependencies?.[peer])) {
    const range = extension.manifest.peerDependencies[peer];
    const given = platform.dashboardVersion(peer);
    if (given && !platform.satisfiesLoose(given, range)) problems.push(`${extension.name}: wants ${peer} ${range}; the dashboard gives ${given}`);
  }
  for (const peer of SHARED_PEERS.filter((peer) => extension.manifest.dependencies?.[peer])) {
    problems.push(`${extension.name}: has ${peer} as a dependency; it must be a peer dependency, so its screens use the dashboard's one copy`);
  }
  return problems;
}

/** Each bundled file keeps its own `import.meta`, as when Node loads it, so a descriptor finds its screens beside it. */
const ownLocation = {
  name: "own-location",
  setup(build) {
    build.onLoad({ filter: /\.(?:[cm]?[jt]s|[jt]sx)$/ }, (args) => {
      const text = readFileSync(args.path, "utf8");
      if (!text.includes("import.meta")) return undefined;
      const url = pathToFileURL(args.path).href;
      return {
        contents: text
          .replaceAll("import.meta.url", JSON.stringify(url))
          .replaceAll("import.meta.filename", JSON.stringify(args.path))
          .replaceAll("import.meta.dirname", JSON.stringify(dirname(args.path))),
        loader: args.path.split(".").pop().replace(/^[cm]/, ""),
        resolveDir: dirname(args.path),
      };
    });
  },
};

/** The store's own checks, run on the folder's lists with this platform's code, bundled for Node. */
async function platformCheck() {
  const esbuild = createRequire(import.meta.url)("esbuild");
  const work = join(FOLDER, ".check");
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const entry = join(work, "entry.ts");
  const at = (path) => JSON.stringify(path);
  writeFileSync(
    entry,
    `import server, { packages } from ${at(SERVER_LIST)};
import dashboard from ${at(DASHBOARD_LIST)};
import { checkServerExtensions, checkTrust } from ${at(join(REPO, "cod-server", "src", "extensions", "slots.ts"))};
import { checkDashboardExtensions } from ${at(join(REPO, "cod-client-astro", "src", "extensions", "slots.ts"))};
import { secretBinding } from ${at(join(REPO, "wocart-extension", "src", "passport.ts"))};
import { PLATFORM_VERSION } from ${at(join(REPO, "cod-shared", "platform", "version.ts"))};
const passports = new Map([...server, ...dashboard].map((extension) => [extension.passport.key, extension.passport]));
export default {
  platform: PLATFORM_VERSION,
  refusals: [...new Set([...checkServerExtensions(server), ...checkTrust(server, new Map(server.map((extension, index) => [extension.passport.key, packages[index]]))), ...checkDashboardExtensions(dashboard)])],
  extensions: [...passports.values()].map((passport) => ({ key: passport.key, name: passport.name, version: passport.version, secrets: Object.keys(passport.secrets ?? {}).map((name) => secretBinding(passport.key, name)) })),
  screens: dashboard.flatMap((extension) => (extension.pages ?? []).map((page) => ({ key: extension.passport.key, component: page.component }))),
  keys: { server: server.map((extension) => extension.passport.key), dashboard: dashboard.map((extension) => extension.passport.key) },
};
`,
  );
  const outfile = join(work, "check.mjs");
  try {
    await esbuild.build({ entryPoints: [entry], bundle: true, platform: "node", format: "esm", outfile, logLevel: "silent", external: ["cloudflare:*"], plugins: [ownLocation], banner: { js: 'import { createRequire as __wocartRequire } from "node:module"; const require = __wocartRequire(import.meta.url);' } });
    return (await import(`${pathToFileURL(outfile).href}?at=${Date.now()}`)).default;
  } catch (error) {
    const detail = error?.errors?.map((message) => `${message.location?.file ?? ""}: ${message.text}`).join("\n  ") ?? String(error?.stack ?? error);
    const store = realpathSync(FOLDER);
    const linked = [...new Set((error?.errors ?? []).filter((message) => message.text?.startsWith("Could not resolve") && message.location?.file).map((message) => dirname(resolve(message.location.file))))].filter((folder) => !`${folder}${sep}`.startsWith(`${store}${sep}`));
    const hint = linked.map((folder) => `\n  ${shown(folder)} is a folder npm linked into the store, so its imports resolve from that folder: run npm install there, or add the tarball npm pack makes of it`).join("");
    throw new Refused(`the extensions could not be loaded:\n  ${detail}${hint}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** The names set in a file of `NAME=value` lines; none when it is missing. */
function namesIn(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((line) => /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*\S/.exec(line)?.[1])
    .filter(Boolean);
}

function platformFacts() {
  const dashboard = createRequire(join(REPO, "cod-client-astro", "package.json"));
  const dashboardVersion = (name) => {
    try {
      return readJson(dashboard.resolve(`${name}/package.json`)).version;
    } catch {
      return null;
    }
  };
  const triple = (text) => text.split("-")[0].split(".").concat(["0", "0"]).slice(0, 3).map(Number);
  const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  /** npm's common range forms: ^, ~, comparators, x.y, *, and || between them. */
  const satisfiesLoose = (version, range) =>
    range.split("||").some((part) => {
      const v = triple(version);
      return part
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .every((token) => {
          if (token === "*" || token === "x") return true;
          const match = /^(\^|~|>=|<=|>|<|=)?v?(\d+(?:\.\d+){0,2})/.exec(token);
          if (!match) return false;
          const base = triple(match[2]);
          const parts = match[2].split(".").length;
          switch (match[1]) {
            case "^": return cmp(v, base) >= 0 && (base[0] > 0 ? v[0] === base[0] : base[1] > 0 ? v[0] === 0 && v[1] === base[1] : v[0] === 0 && v[1] === 0 && v[2] === base[2]);
            case "~": return cmp(v, base) >= 0 && v[0] === base[0] && v[1] === base[1];
            case ">=": return cmp(v, base) >= 0;
            case "<=": return cmp(v, base) <= 0;
            case ">": return cmp(v, base) > 0;
            case "<": return cmp(v, base) < 0;
            default: return parts === 3 ? cmp(v, base) === 0 : v[0] === base[0] && (parts === 1 || v[1] === base[1]);
          }
        });
    });
  return { dashboardVersion, satisfiesLoose };
}

/** Every refusal, and what is worth knowing, for the folder as it is. */
async function check({ quiet = false } = {}) {
  const refusals = [];
  const notes = [];
  const all = installed();
  for (const package_ of all.filter((extension) => extension.notExtension)) refusals.push(`${package_.name}: it is not a Wocart extension (its package.json exports neither ./server nor ./dashboard)`);
  const extensions = all.filter((extension) => !extension.notExtension);
  if (extensions.length === 0 && !existsSync(SERVER_LIST)) {
    if (!quiet) say("No extensions are installed.");
    return { refusals, notes };
  }
  writeLists(extensions);
  const alias = serverAlias();
  if (extensions.some((extension) => extension.server)) {
    if (!alias.config) notes.push(`cod-server has no ${shown(SERVER_CONFIG)}: the server's extensions are checked, not yet built in`);
    else if (alias.target !== SERVER_LIST) refusals.push(`${shown(SERVER_CONFIG)} does not point "#extensions" at ${shown(SERVER_LIST)}: the server would build without its extensions while the dashboard shows them; give it [alias] "#extensions" = "${aliasValue()}"`);
  }
  const platform = platformFacts();
  for (const extension of extensions) refusals.push(...versionProblems(extension, platform));
  const loaded = await platformCheck();
  refusals.push(...loaded.refusals);
  for (const extension of extensions) {
    if (extension.server) refusals.push(...(await guardExtension({ entry: extension.server, side: "server" })));
    if (extension.dashboard) refusals.push(...(await guardExtension({ entry: extension.dashboard, side: "descriptor" })));
  }
  for (const screen of [...new Set(loaded.screens.map((screen) => screen.component))]) refusals.push(...(await guardExtension({ entry: screen, side: "screen" })));
  const localStore = existsSync(join(dirname(LOCAL_SECRETS), "store.json"));
  const secrets = localStore ? LOCAL_SECRETS : DEV_VARS;
  const set = new Set(namesIn(secrets));
  const where = localStore ? `${shown(LOCAL_SECRETS)}, which npm run store:start reads` : shown(DEV_VARS);
  for (const extension of loaded.extensions) {
    const missing = extension.secrets.filter((binding) => !set.has(binding));
    if (missing.length > 0) notes.push(`${extension.key}: not set in ${where}: ${missing.join(", ")} (an admin can type it on the extension's page instead; for the live store: wrangler secret put <NAME>)`);
  }
  if (!quiet) {
    say(`Platform ${loaded.platform}, contract ${readJson(CONTRACT).version}.`);
    for (const extension of loaded.extensions) {
      const sides = [loaded.keys.server.includes(extension.key) && "server", loaded.keys.dashboard.includes(extension.key) && "dashboard"].filter(Boolean).join(" + ");
      say(`  ${extension.key} ${extension.version} (${sides})`);
    }
  }
  return { refusals: [...new Set(refusals)], notes };
}

function report({ refusals, notes }) {
  for (const note of notes) say(`  note: ${note}`);
  if (refusals.length === 0) {
    say("✓ The store accepts its extensions.");
    return true;
  }
  console.error(`✗ The store refuses its extensions:\n- ${refusals.join("\n- ")}`);
  return false;
}

/** A folder or tarball named by a relative path, read from where the command was run: npm runs inside extensions/. */
function fromCaller(spec) {
  const [, scheme = "", path] = /^(file:)?(.*)$/.exec(spec);
  return /^\.\.?(?:[\\/]|$)/.test(path) ? `${scheme}${resolve(process.env.INIT_CWD ?? process.cwd(), path)}` : spec;
}

async function add(given) {
  if (!given) throw new Refused("add needs a package: npm run extensions -- add <package, tarball or folder>");
  const spec = fromCaller(given);
  ensureFolder();
  const manifest = join(FOLDER, "package.json");
  const lock = join(FOLDER, "package-lock.json");
  const before = { manifest: readFileSync(manifest, "utf8"), lock: existsSync(lock) ? readFileSync(lock, "utf8") : null, names: dependencies() };
  try {
    npm(["install", "--save-exact", spec]);
  } catch (error) {
    throw new Refused(`npm could not install ${spec}:\n${error.stderr ?? error.message}`);
  }
  const added = dependencies().filter((name) => !before.names.includes(name));
  const undo = () => {
    writeFileSync(manifest, before.manifest);
    if (before.lock === null) rmSync(lock, { force: true });
    else writeFileSync(lock, before.lock);
    npm(["install"]);
    writeLists(installed().filter((extension) => !extension.notExtension));
  };
  const notExtension = added.filter((name) => !entriesOf(name));
  if (notExtension.length > 0) {
    undo();
    throw new Refused(`${notExtension.join(", ")}: not a Wocart extension (its package.json exports neither ./server nor ./dashboard); nothing was added`);
  }
  writeLists(installed().filter((extension) => !extension.notExtension));
  let aliasNote;
  try {
    aliasNote = ensureAlias();
  } catch (error) {
    if (added.length > 0) undo();
    throw error instanceof Refused ? new Refused(`${error.message}\n${added.length > 0 ? `${added.join(", ")} was not added` : "the folder is unchanged"}`) : error;
  }
  let result;
  try {
    result = await check({ quiet: true });
  } catch (error) {
    if (added.length > 0) undo();
    throw error instanceof Refused ? new Refused(`${error.message}\n${added.length > 0 ? `${added.join(", ")} was not added` : "the folder is unchanged"}`) : error;
  }
  if (aliasNote) result.notes.push(aliasNote);
  if (result.refusals.length > 0) {
    if (added.length > 0) undo();
    report(result);
    throw new Refused(added.length > 0 ? `${added.join(", ")} was not added` : "the folder is unchanged");
  }
  say(added.length > 0 ? `Added ${added.join(", ")}.` : `${given} was already installed.`);
  report(result);
  say("It takes effect when the store is built again: npm run store:stop && npm run store:start for the local store; build and deploy for the live one.");
}

async function remove(which) {
  if (!which) throw new Refused("remove needs an extension's key or package name");
  const extensions = installed().filter((extension) => !extension.notExtension);
  if (extensions.length === 0) throw new Refused(`no extension is installed, so none is "${which}"`);
  writeLists(extensions);
  let name = extensions.find((extension) => extension.name === which)?.name;
  for (const extension of name ? [] : extensions) {
    if ((await loadedKeysOf(extension)).includes(which)) {
      name = extension.name;
      break;
    }
  }
  if (!name) throw new Refused(`no installed extension is "${which}"; installed: ${extensions.map((extension) => extension.name).join(", ") || "none"}`);
  npm(["uninstall", name]);
  writeTrusted(trusted().filter((other) => other !== name));
  writeLists(installed().filter((extension) => !extension.notExtension));
  say(`Removed ${name}. Its data stays in the store's database until you delete it; it takes effect when the store is built again (npm run store:stop && npm run store:start locally; build and deploy for the live store).`);
}

/** Lets a package's extension hold the whole store database, on the word of whoever builds the store. */
function trust(name) {
  if (!name || /^[./]|\.tgz$/.test(name)) throw new Refused("trust needs a package's name: npm run extensions -- trust <package name>");
  ensureFolder();
  writeTrusted([...trusted(), name]);
  writeLists(installed().filter((extension) => !extension.notExtension));
  say(`${name} may now hold the whole store database: every customer, member and key in it. Undo it by removing the extension.`);
}

async function defaults() {
  ensureFolder();
  const manifest = join(FOLDER, "package.json");
  if (readJson(manifest).wocart?.defaultsAdded) {
    say("This store's default extensions were added before: add or remove one by name.");
    return;
  }
  for (const spec of DEFAULTS) await add(spec);
  const after = readJson(manifest);
  writeFileSync(manifest, `${JSON.stringify({ ...after, wocart: { ...after.wocart, defaultsAdded: true } }, null, 2)}\n`);
}

/** The keys an installed package's lists name, read from its passport through the platform's own loading. */
async function loadedKeysOf(extension) {
  const keep = { server: SERVER_LIST, dashboard: DASHBOARD_LIST };
  const saved = { server: readFileSync(keep.server, "utf8"), dashboard: readFileSync(keep.dashboard, "utf8") };
  try {
    writeLists([extension]);
    const loaded = await platformCheck();
    return loaded.extensions.map((own) => own.key);
  } catch {
    return [];
  } finally {
    writeFileSync(keep.server, saved.server);
    writeFileSync(keep.dashboard, saved.dashboard);
  }
}

async function main([command, argument]) {
  switch (command) {
    case "add":
      return add(argument);
    case "remove":
      return remove(argument);
    case "trust":
      return trust(argument);
    case "check": {
      if (!report(await check())) process.exitCode = 1;
      return;
    }
    case "defaults":
      return defaults();
    case "list": {
      const extensions = installed();
      if (extensions.length === 0) say("No extensions are installed.");
      for (const extension of extensions) say(`  ${extension.name}${extension.notExtension ? " (not an extension)" : ` ${extension.version}`}`);
      return;
    }
    default:
      throw new Refused("usage: npm run extensions -- add <package> | remove <key or package> | trust <package> | check | list | defaults");
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error instanceof Refused ? `✗ ${error.message}` : error);
  process.exitCode = 1;
});
