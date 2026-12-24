/**
 * Proves `npm run extensions` on a store's real files, in one temporary
 * folder: the contract and the notes example packed as npm would publish
 * them, added to an extensions folder, built into the store's server
 * (Wrangler) and dashboard (Astro) from the lists it writes, then every
 * refusal: a package that is no extension, one whose code reaches the
 * store's, a passport the platform refuses, a server config pointing
 * elsewhere, and a missing alias. Each refused add must leave the folder as
 * it was. Fails on the first step that does not hold.
 *
 *   node scripts/prove-extensions.mjs [--keep] [--no-builds]
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("..", import.meta.url));
const CONTRACT = join(REPO, "wocart-extension");
const SERVER = join(REPO, "cod-server");
const DASHBOARD = join(REPO, "cod-client-astro");
const CLI = join(REPO, "scripts", "extensions.mjs");
const temp = mkdtempSync(join(tmpdir(), "wocart-extensions-proof-"));
const keep = process.argv.includes("--keep");
const builds = !process.argv.includes("--no-builds");

const FOLDER = join(temp, "extensions");
const CONFIG = join(temp, "wrangler.toml");
const DEV_VARS = join(temp, ".dev.vars");
const LOCAL_SECRETS = join(temp, "local-store", "extensions.env");
const env = { ...process.env, WOCART_EXTENSIONS_DIR: FOLDER, WOCART_SERVER_CONFIG: CONFIG, WOCART_DEV_VARS: DEV_VARS, WOCART_LOCAL_SECRETS: LOCAL_SECRETS };

const step = (name) => console.log(`\n▸ ${name}`);
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", ...options });
function fail(message) {
  console.error(`\n✗ ${message}`);
  if (!keep) rmSync(temp, { recursive: true, force: true });
  process.exit(1);
}
const files = (folder) => readdirSync(folder, { recursive: true }).map((name) => join(folder, String(name))).filter((file) => statSync(file).isFile());
const read = (file) => (existsSync(file) ? readFileSync(file, "utf8") : null);

function cli(...args) {
  try {
    return { ok: true, out: run("node", [CLI, ...args], { env }) };
  } catch (error) {
    return { ok: false, out: `${error.stdout ?? ""}${error.stderr ?? ""}` };
  }
}
function expectOk(result, what) {
  if (!result.ok) fail(`${what} failed:\n${result.out}`);
  return result.out;
}
function expectRefused(result, what, ...phrases) {
  if (result.ok) fail(`${what} was accepted:\n${result.out}`);
  for (const phrase of phrases) if (!result.out.includes(phrase)) fail(`${what} was refused without saying "${phrase}":\n${result.out}`);
  console.log(`  refused: ${result.out.trim().split("\n").find((line) => phrase(line, phrases)) ?? result.out.trim().split("\n")[0]}`);
}
const phrase = (line, phrases) => phrases.some((text) => line.includes(text));

const state = () => ({ manifest: read(join(FOLDER, "package.json")), lock: read(join(FOLDER, "package-lock.json")), server: read(join(FOLDER, "server.ts")), dashboard: read(join(FOLDER, "dashboard.ts")), config: read(CONFIG) });
function expectUnchanged(before, what) {
  const after = state();
  for (const key of Object.keys(before)) if (before[key] !== after[key]) fail(`${what} changed ${key}`);
}

function writeConfig(extra = "") {
  writeFileSync(
    CONFIG,
    readFileSync(join(SERVER, "wrangler.toml.example"), "utf8")
      .replace(/^main = "src\/index\.ts"$/m, `main = ${JSON.stringify(join(SERVER, "src", "index.ts"))}`)
      .replace(/^(\s*)migrations_dir = "src\/db\/migrations"$/m, `$1migrations_dir = ${JSON.stringify(join(SERVER, "src", "db", "migrations"))}`) + extra,
  );
}

/** A small extension package, written as JavaScript and packed, depending on the packed contract. */
function packExtension(name, manifestExtra, sources) {
  const folder = join(temp, "packages", name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "package.json"), JSON.stringify({ name, version: "1.0.0", type: "module", dependencies: { "@wocart/extension": `file:${contractTarball}` }, ...manifestExtra }, null, 2));
  for (const [path, text] of Object.entries(sources)) {
    mkdirSync(join(folder, path, ".."), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  const [packed] = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", temp], { cwd: folder }));
  return join(temp, packed.filename);
}
const passport = (key, extra = "") => `defineExtension({ key: "${key}", name: "${key}", version: "1.0.0", publisher: "Proof", platform: ">=10.3.0 <11.0.0", about: { ar: "تجربة", en: "Proof", fr: "Preuve" }, permissions: {}${extra} })`;

let contractTarball;
let notesTarball;
try {
  step("pack @wocart/extension and the notes example");
  const [contract] = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", temp], { cwd: CONTRACT }));
  contractTarball = join(temp, contract.filename);
  const notesFolder = join(temp, "notes");
  cpSync(join(CONTRACT, "examples", "notes"), notesFolder, { recursive: true, filter: (source) => !source.includes("node_modules") });
  const notesManifest = JSON.parse(readFileSync(join(notesFolder, "package.json"), "utf8"));
  notesManifest.dependencies["@wocart/extension"] = `file:${contractTarball}`;
  writeFileSync(join(notesFolder, "package.json"), JSON.stringify(notesManifest, null, 2));
  const [notesPacked] = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", temp], { cwd: notesFolder }));
  notesTarball = join(temp, notesPacked.filename);
  console.log(`  ${contract.filename}, ${notesPacked.filename}`);

  step("with no folder, check and list say so and change nothing");
  writeConfig();
  const config = read(CONFIG);
  if (!expectOk(cli("check"), "check with no folder").includes("No extensions are installed.")) fail("check with no folder did not say so");
  if (!expectOk(cli("list"), "list with no folder").includes("No extensions are installed.")) fail("list with no folder did not say so");
  if (existsSync(FOLDER)) fail("check created the extensions folder");
  expectRefused(cli("remove", "notes"), "remove with nothing installed", "no extension is installed");
  if (read(CONFIG) !== config) fail("check changed the server config");

  step("add notes: installed, both lists written, the alias added to the server config");
  const added = expectOk(cli("add", notesTarball), "add notes");
  if (!added.includes("Added wocart-extension-notes.")) fail(`add did not say what it added:\n${added}`);
  if (!added.includes("The store accepts its extensions.")) fail(`add did not report the check:\n${added}`);
  for (const [list, line] of [["server.ts", 'import extension0 from "wocart-extension-notes/server";'], ["dashboard.ts", 'import extension0 from "wocart-extension-notes/dashboard";']]) {
    const text = read(join(FOLDER, list));
    if (!text?.includes(line) || !text.includes("export default [extension0];")) fail(`${list} is not the list of notes:\n${text}`);
  }
  if (!read(CONFIG).endsWith('\n[alias]\n"#extensions" = "./extensions/server.ts"\n')) fail(`the alias was not added:\n${read(CONFIG).slice(-200)}`);
  if (existsSync(join(FOLDER, ".check"))) fail("the check left its bundle behind");

  step("the server's list records where each package was installed from, and only the registry's own record counts as npm");
  const lockFile = join(FOLDER, "package-lock.json");
  const lockText = read(lockFile);
  const recorded = () => /^export const packages = (\[.*\]);$/m.exec(read(join(FOLDER, "server.ts")) ?? "")?.[1];
  const sourceAfter = (entry, label) => {
    const lock = JSON.parse(lockText);
    lock.packages["node_modules/wocart-extension-notes"] = entry(lock.packages["node_modules/wocart-extension-notes"]);
    writeFileSync(lockFile, JSON.stringify(lock, null, 2));
    expectOk(cli("check"), `check with ${label}`);
    const list = JSON.parse(recorded() ?? "null");
    if (list?.length !== 1 || list[0].name !== "wocart-extension-notes" || list[0].version !== notesPacked.version) fail(`the list does not record notes (${label}):\n${read(join(FOLDER, "server.ts"))}`);
    return list[0].source;
  };
  if (JSON.stringify(JSON.parse(recorded() ?? "null")) !== JSON.stringify([{ name: "wocart-extension-notes", version: notesPacked.version, source: "other" }])) fail(`a tarball is not recorded as another source:\n${read(join(FOLDER, "server.ts"))}`);
  const npmUrl = (name) => `https://registry.npmjs.org/${name}/-/${name}-${notesPacked.version}.tgz`;
  const sources = {
    registry: sourceAfter((entry) => ({ ...entry, resolved: npmUrl("wocart-extension-notes") }), "the registry"),
    otherName: sourceAfter((entry) => ({ ...entry, resolved: npmUrl("wocart-extension-notes-twin") }), "another package's registry file"),
    noChecksum: sourceAfter(({ integrity: _, ...entry }) => ({ ...entry, resolved: npmUrl("wocart-extension-notes") }), "a registry file without its checksum"),
    otherRegistry: sourceAfter((entry) => ({ ...entry, resolved: `https://registry.example.com/wocart-extension-notes/-/wocart-extension-notes-${notesPacked.version}.tgz` }), "another registry"),
    folder: sourceAfter(() => ({ resolved: "../notes", link: true }), "a folder"),
  };
  const expected = { registry: "registry", otherName: "other", noChecksum: "other", otherRegistry: "other", folder: "folder" };
  if (JSON.stringify(sources) !== JSON.stringify(expected)) fail(`sources recorded: ${JSON.stringify(sources)}`);
  writeFileSync(lockFile, lockText);
  expectOk(cli("check"), "check with the lockfile restored");
  console.log("  npm registry with its checksum, a folder, anything else: each recorded as such");

  step("add notes again: nothing changes");
  const before = state();
  if (!expectOk(cli("add", notesTarball), "add notes again").includes("was already installed")) fail("a second add did not say notes was already installed");
  expectUnchanged(before, "a second add");

  step("add notes by a path relative to where the command runs: nothing changes");
  const caller = join(temp, "caller");
  mkdirSync(caller);
  const relativeAdd = (() => {
    try {
      return { ok: true, out: run("node", [CLI, "add", relative(caller, notesTarball)], { cwd: caller, env: { ...env, INIT_CWD: caller } }) };
    } catch (error) {
      return { ok: false, out: `${error.stdout ?? ""}${error.stderr ?? ""}` };
    }
  })();
  if (!expectOk(relativeAdd, "add by a relative path").includes("was already installed")) fail("a relative path did not name the installed notes");
  expectUnchanged(before, "an add by a relative path");

  step("list and check");
  if (!expectOk(cli("list"), "list").includes("wocart-extension-notes 0.1.0")) fail("list does not name notes");
  const checked = expectOk(cli("check"), "check");
  if (!checked.includes("notes 0.1.0 (server + dashboard)")) fail(`check does not show notes on both sides:\n${checked}`);

  step("pin the contract beside notes: never listed as an extension, never refused");
  run("npm", ["install", "--save-exact", "--no-audit", "--no-fund", contractTarball], { cwd: FOLDER });
  if (!expectOk(cli("add", notesTarball), "add notes with the contract pinned").includes("The store accepts its extensions.")) fail("the store refused notes beside the pinned contract");
  for (const list of ["server.ts", "dashboard.ts"]) if (read(join(FOLDER, list)).includes("@wocart/extension")) fail(`${list} lists the contract as an extension:\n${read(join(FOLDER, list))}`);
  if (expectOk(cli("list"), "list with the contract pinned").includes("@wocart/extension")) fail("list names the contract as an extension");
  if (!expectOk(cli("check"), "check with the contract pinned").includes("The store accepts its extensions.")) fail("check refused the pinned contract");

  if (builds) {
    step("build the store's server from the folder's list (wrangler deploy --dry-run)");
    const serverOut = join(temp, "server-out");
    try {
      run("npx", ["wrangler", "deploy", "--dry-run", "--outdir", serverOut, "--config", CONFIG], { cwd: SERVER });
    } catch (error) {
      fail(`the server did not build with the folder's extensions:\n${error.stdout}${error.stderr}`);
    }
    const bundle = files(serverOut).filter((file) => file.endsWith(".js")).map((file) => readFileSync(file, "utf8")).join("\n");
    for (const marker of ["NOTE_CHANGED", "Someone changed this note since you read it"]) if (!bundle.includes(marker)) fail(`the server bundle lacks notes' "${marker}"`);
    console.log("  notes is in the server bundle");

    for (const target of ["cloudflare", "vercel"]) {
      step(`build the store's dashboard from the folder's list (astro build, ${target})`);
      const out = join(temp, `dashboard-${target}`);
      const vercelOutput = join(DASHBOARD, ".vercel", "output");
      const setAside = join(temp, "vercel-output-before");
      if (target === "vercel" && existsSync(vercelOutput)) renameSync(vercelOutput, setAside);
      let built;
      let buildError;
      try {
        run("npx", ["astro", "build", "--outDir", out], { cwd: DASHBOARD, env: { ...process.env, DEPLOY_TARGET: target, WOCART_EXTENSIONS: join(FOLDER, "dashboard.ts"), PUBLIC_API_URL: "https://api.example.test" } });
        const all = [...files(out), ...(target === "vercel" && existsSync(vercelOutput) ? files(vercelOutput) : [])];
        const browser = all.filter((file) => /[/\\]_astro[/\\]/.test(file));
        built = {
          page: all.some((file) => /[/\\]ext[/\\]notes[/\\]index\.html$/.test(file)),
          scripts: all.filter((file) => file.endsWith(".js")).map((file) => readFileSync(file, "utf8")).join("\n"),
          browser: browser.filter((file) => file.endsWith(".js")).map((file) => readFileSync(file, "utf8")).join("\n"),
          sources: browser.filter((file) => /\.[jt]sx?$/.test(file) && !file.endsWith(".js")),
        };
      } catch (error) {
        buildError = error;
      } finally {
        if (target === "vercel") {
          rmSync(vercelOutput, { recursive: true, force: true });
          if (existsSync(setAside)) renameSync(setAside, vercelOutput);
        }
      }
      if (buildError) fail(`the dashboard did not build for ${target} with the folder's extensions:\n${buildError.stdout}${buildError.stderr}`);
      if (!built.page) fail(`the ${target} dashboard has no /ext/notes page`);
      for (const marker of ["data-extension-notes", "Aucune note pour l'instant"]) if (!built.scripts.includes(marker)) fail(`the ${target} dashboard's scripts lack notes' "${marker}"`);
      if (!built.browser.includes("data-extension-notes")) fail(`the ${target} dashboard's browser scripts lack notes' screen`);
      for (const marker of ["fileURLToPath", FOLDER, realpathSync(FOLDER), "NotesScreen.tsx", "data:application/octet-stream"]) if (built.browser.includes(marker)) fail(`the ${target} dashboard's browser scripts carry notes' descriptor ("${marker}"): it runs at build time only`);
      if (built.sources.length > 0) fail(`the ${target} dashboard ships source files to the browser: ${built.sources.join(", ")}`);
      console.log(`  /ext/notes is built for ${target}`);
    }
  }

  step("refuse a package that is not an extension, and leave the folder as it was");
  const plain = packExtension("plain-package", { exports: { ".": "./index.js" } }, { "index.js": "export const plain = 1;\n" });
  let unchanged = state();
  expectRefused(cli("add", plain), "adding a plain package", "plain-package: not a Wocart extension", "nothing was added");
  expectUnchanged(unchanged, "a refused plain package");

  step("check refuses a package put in the folder by hand that is not an extension");
  run("npm", ["install", "--no-audit", "--no-fund", plain], { cwd: FOLDER });
  expectRefused(cli("check"), "check with a plain package in the folder", "plain-package: it is not a Wocart extension");
  run("npm", ["uninstall", "--no-audit", "--no-fund", "plain-package"], { cwd: FOLDER });

  step("refuse an extension whose code reaches the store's own, and roll it back");
  const reacher = packExtension(
    "reacher",
    { exports: { "./server": "./server.js" } },
    { "server.js": `import { defineExtension, defineServerExtension } from "@wocart/extension";\nimport { ALL_SCOPES } from ${JSON.stringify(join(REPO, "cod-shared", "rbac", "scopes.ts"))};\nexport default defineServerExtension({ passport: ${passport("reacher")}, routes: [] });\nexport { ALL_SCOPES };\n` },
  );
  unchanged = state();
  expectRefused(cli("add", reacher), "an extension reaching the store's code", "reacher: server.js imports", "it is outside the extension's own files", "reacher was not added");
  expectUnchanged(unchanged, "a refused reacher");

  step("refuse an extension that cannot be loaded, and roll it back");
  const broken = packExtension("broken", { exports: { "./server": "./server.js" } }, { "server.js": "export default (;\n" });
  unchanged = state();
  expectRefused(cli("add", broken), "an extension that cannot be loaded", "the extensions could not be loaded", "broken was not added");
  expectUnchanged(unchanged, "a refused broken extension");

  step("refuse a folder whose own dependencies are not installed, say why, and roll it back");
  const linkedFolder = join(temp, "packages", "linked-notes");
  cpSync(join(CONTRACT, "examples", "notes"), linkedFolder, { recursive: true, filter: (source) => !source.includes(`${sep}node_modules`) });
  const linkedManifest = JSON.parse(readFileSync(join(linkedFolder, "package.json"), "utf8"));
  writeFileSync(join(linkedFolder, "package.json"), JSON.stringify({ ...linkedManifest, name: "linked-notes", dependencies: { "@wocart/extension": `file:${contractTarball}` } }, null, 2));
  unchanged = state();
  expectRefused(cli("add", linkedFolder), "a linked folder without its dependencies", 'Could not resolve "@wocart/extension"', "is a folder npm linked into the store, so its imports resolve from that folder: run npm install there", "linked-notes was not added");
  expectUnchanged(unchanged, "a refused linked folder");

  step("refuse an extension whose dashboard screen reaches Node, and roll it back");
  const peeker = packExtension(
    "peeker",
    { exports: { "./dashboard": "./dashboard.js" }, peerDependencies: { react: ">=19" } },
    {
      "dashboard.js": `import { fileURLToPath } from "node:url";\nimport { defineExtension } from "@wocart/extension";\nimport { defineDashboardExtension } from "@wocart/extension/dashboard";\nexport default defineDashboardExtension({ passport: ${passport("peeker").replace("permissions: {}", 'permissions: { view: { ar: "رؤية", en: "View", fr: "Voir" } }')}, pages: [{ path: "/ext/peeker", component: fileURLToPath(new URL("./Screen.jsx", import.meta.url)), frame: "dashboard", permission: "peeker:view" }] });\n`,
      "Screen.jsx": 'import { readFileSync } from "node:fs";\nexport default function Screen() {\n  return <pre>{String(readFileSync)}</pre>;\n}\n',
    },
  );
  unchanged = state();
  expectRefused(cli("add", peeker), "a screen that imports Node", 'peeker: Screen.jsx imports "node:fs"', "peeker was not added");
  expectUnchanged(unchanged, "a refused peeker");

  step("refuse a passport the platform refuses (the key notes already has), and roll it back");
  const twin = packExtension("twin-notes", { exports: { "./server": "./server.js" } }, { "server.js": `import { defineExtension, defineServerExtension } from "@wocart/extension";\nexport default defineServerExtension({ passport: ${passport("notes")}, routes: [] });\n` });
  unchanged = state();
  expectRefused(cli("add", twin), "a second extension keyed notes", "notes", "twin-notes was not added");
  expectUnchanged(unchanged, "a refused twin");

  step("refuse an extension that bundles its own React, and roll it back");
  const ownReact = packExtension("own-react", { exports: { "./server": "./server.js" }, dependencies: { "@wocart/extension": `file:${contractTarball}`, react: "19.2.0" } }, { "server.js": `import { defineExtension, defineServerExtension } from "@wocart/extension";\nexport default defineServerExtension({ passport: ${passport("own-react")}, routes: [] });\n` });
  unchanged = state();
  expectRefused(cli("add", ownReact), "an extension with React as a dependency", "own-react: has react as a dependency; it must be a peer dependency");
  expectUnchanged(unchanged, "a refused own-react");

  step("refuse the whole store database to an extension nobody vouched for; trust gives it, and removing the extension takes it back");
  const keeper = packExtension("keeper", { exports: { "./server": "./server.js" } }, { "server.js": `import { defineExtension, defineServerExtension } from "@wocart/extension";\nexport default defineServerExtension({ passport: ${passport("keeper", ", storeDb: true")}, routes: [] });\n` });
  unchanged = state();
  expectRefused(cli("add", keeper), "an extension asking for the store's database", "npm run extensions -- trust", "keeper was not added");
  expectUnchanged(unchanged, "a refused keeper");
  expectRefused(cli("trust"), "trust without a name", "trust needs a package's name");
  if (!expectOk(cli("trust", "keeper"), "trust keeper").includes("keeper may now hold the whole store database")) fail("trust did not say what it gives");
  if (!expectOk(cli("add", keeper), "add keeper once trusted").includes("The store accepts its extensions.")) fail("a trusted keeper was refused");
  const listed = JSON.parse(recorded() ?? "null");
  if (listed.find((entry) => entry.name === "keeper")?.trusted !== true || listed.some((entry) => entry.name !== "keeper" && "trusted" in entry)) fail(`the list does not record who is trusted:\n${read(join(FOLDER, "server.ts"))}`);
  expectOk(cli("remove", "keeper"), "remove keeper");
  expectRefused(cli("add", keeper), "keeper again after it was removed", "npm run extensions -- trust");
  console.log("  refused, trusted by name, and refused again once removed");

  step("run extensions built with the contract from before 1.0, and refuse one from a newer contract than the store speaks");
  const madeWith = (version) => {
    const file = join(FOLDER, "node_modules", "@wocart", "extension", "package.json");
    const original = read(file);
    writeFileSync(file, JSON.stringify({ ...JSON.parse(original), version }));
    const result = cli("check");
    writeFileSync(file, original);
    return result;
  };
  for (const version of ["0.2.2", "1.0.0", "1.0.9"]) expectOk(madeWith(version), `check with contract ${version}`);
  for (const version of ["0.1.0", "0.3.0", "1.1.0", "2.0.0"]) expectRefused(madeWith(version), `contract ${version}`, `built with @wocart/extension ${version}`);

  step("add an extension with secrets: accepted, with a note naming each unset secret (never a value)");
  const pinger = packExtension(
    "pinger",
    { exports: { "./server": "./server.js" } },
    { "server.js": `import { defineExtension, defineServerExtension } from "@wocart/extension";\nexport default defineServerExtension({ passport: ${passport("pinger", ', hosts: ["api.example.com"], secrets: { API_KEY: { ar: "المفتاح", en: "The key", fr: "La clé" }, REGION: { ar: "المنطقة", en: "The region", fr: "La région" } }')}, routes: [] });\n` },
  );
  writeFileSync(DEV_VARS, "EXT_PINGER__REGION=proof-value-not-printed\n");
  const withSecrets = expectOk(cli("add", pinger), "add pinger");
  if (!withSecrets.includes("pinger: not set in") || !withSecrets.includes("EXT_PINGER__API_KEY") || withSecrets.includes("EXT_PINGER__REGION") || withSecrets.includes("proof-value-not-printed")) fail(`the secrets note is wrong:\n${withSecrets}`);
  if (!read(join(FOLDER, "server.ts")).includes('import extension0 from "pinger/server";\nimport extension1 from "wocart-extension-notes/server";') || read(join(FOLDER, "dashboard.ts")).includes("pinger")) fail("pinger is not on the server's list alone");
  console.log("  note: EXT_PINGER__API_KEY is not set; EXT_PINGER__REGION is, and no value is printed");

  step("with a local store from npm run setup, its extensions.env is where secrets are read, not .dev.vars");
  mkdirSync(dirname(LOCAL_SECRETS));
  writeFileSync(join(dirname(LOCAL_SECRETS), "store.json"), "{}\n");
  const onlyDevVars = expectOk(cli("check"), "check with a local store and the secrets in .dev.vars only");
  if (!onlyDevVars.includes("pinger: not set in") || !onlyDevVars.includes("extensions.env, which npm run store:start reads") || !onlyDevVars.includes("EXT_PINGER__REGION")) fail(`a secret only in .dev.vars was not reported unset for the local store:\n${onlyDevVars}`);
  writeFileSync(LOCAL_SECRETS, "EXT_PINGER__API_KEY=proof-local-value-not-printed\nEXT_PINGER__REGION=proof-local-value-not-printed\n");
  const localSet = expectOk(cli("check"), "check with the local store's secrets");
  if (localSet.includes("pinger: not set") || localSet.includes("proof-local-value-not-printed")) fail(`a secret in the local store's extensions.env was reported unset or printed:\n${localSet}`);
  rmSync(dirname(LOCAL_SECRETS), { recursive: true });

  step("check refuses a server config that points #extensions elsewhere, and add refuses to touch it");
  const good = read(CONFIG);
  writeFileSync(CONFIG, good.replace('"#extensions" = "./extensions/server.ts"', '"#extensions" = "./somewhere-else.ts"'));
  expectRefused(cli("check"), "check with a foreign alias", 'does not point "#extensions" at');
  const quiet = packExtension("quiet", { exports: { "./server": "./server.js" } }, { "server.js": `import { defineExtension, defineServerExtension } from "@wocart/extension";\nexport default defineServerExtension({ passport: ${passport("quiet")}, routes: [] });\n` });
  unchanged = state();
  expectRefused(cli("add", quiet), "add with a foreign alias", 'points "#extensions" at', "change it by hand", "quiet was not added");
  expectUnchanged(unchanged, "an add under a foreign alias");

  writeFileSync(CONFIG, good.replace('"#extensions" = "./extensions/server.ts"', '"#extensions" = "extensions/server.ts"'));
  expectRefused(cli("check"), "check with an alias Wrangler reads as a package", 'does not point "#extensions" at');
  writeFileSync(CONFIG, good);

  step("check refuses a server config without the alias while a server extension is installed");
  writeFileSync(CONFIG, good.replace('\n[alias]\n"#extensions" = "./extensions/server.ts"\n', "\n"));
  expectRefused(cli("check"), "check without the alias", "the server would build without its extensions");
  writeFileSync(CONFIG, good);

  step("remove by key, then by package name: the lists follow, the data is said to stay");
  const removed = expectOk(cli("remove", "notes"), "remove notes by key");
  if (!removed.includes("Removed wocart-extension-notes.") || !removed.includes("Its data stays")) fail(`remove did not say what it did:\n${removed}`);
  if (read(join(FOLDER, "server.ts")).includes("notes") || read(join(FOLDER, "dashboard.ts")).includes("notes")) fail("notes is still on a list");
  expectRefused(cli("remove", "notes"), "removing notes twice", 'no installed extension is "notes"');
  expectOk(cli("remove", "pinger"), "remove pinger by package name");
  if (read(join(FOLDER, "server.ts")) !== "// Written by npm run extensions; edit the list with add and remove.\n\nexport default [];\n\nexport const packages = [];\n") fail(`the server list is not empty:\n${read(join(FOLDER, "server.ts"))}`);
  if (!expectOk(cli("check"), "check with an empty folder").includes("The store accepts its extensions.")) fail("an empty folder is not accepted");

  step("defaults adds what a new store starts with, once: a default the owner removes stays removed");
  const withDefaults = (...args) => {
    try {
      return { ok: true, out: run("node", [CLI, ...args], { env: { ...env, WOCART_DEFAULT_EXTENSIONS: notesTarball } }) };
    } catch (error) {
      return { ok: false, out: `${error.stdout ?? ""}${error.stderr ?? ""}` };
    }
  };
  if (!expectOk(withDefaults("defaults"), "defaults").includes("Added wocart-extension-notes.")) fail("defaults did not add notes");
  if (!read(join(FOLDER, "server.ts")).includes("wocart-extension-notes/server")) fail("defaults did not list notes");
  if (JSON.parse(read(join(FOLDER, "package.json"))).wocart?.defaultsAdded !== true) fail("the folder does not record that its defaults were added");
  expectOk(cli("remove", "notes"), "remove the default notes");
  if (!expectOk(withDefaults("defaults"), "defaults again").includes("were added before")) fail("defaults ran twice");
  if (read(join(FOLDER, "server.ts")).includes("notes")) fail("defaults brought back an extension the owner removed");
  console.log("  added once, recorded; removed stays removed");

  console.log("\n✓ npm run extensions adds, checks, refuses, rolls back and removes, and the store builds from its lists");
} catch (error) {
  fail(error instanceof Error ? (error.stack ?? error.message) : String(error));
}
if (keep) console.log(`kept ${temp}`);
else rmSync(temp, { recursive: true, force: true });
