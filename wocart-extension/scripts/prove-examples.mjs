/**
 * Builds the examples as a store builds its extensions, outside this
 * repository: the package packed and installed from its tarball, each example
 * type checked against what was published and its imports guarded, then the
 * store's real server (Wrangler) and dashboard (Astro) built with all of
 * them. Fails on the first step that does not hold. Everything is written to
 * one temporary folder, removed at the end.
 *
 *   node scripts/prove-examples.mjs [--keep]
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { guardExtension } from "../../scripts/extension-guard.mjs";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const REPO = join(PACKAGE, "..");
const SERVER = join(REPO, "cod-server");
const DASHBOARD = join(REPO, "cod-client-astro");
const temp = mkdtempSync(join(tmpdir(), "wocart-examples-proof-"));
const keep = process.argv.includes("--keep");


/** Each example, and what only it puts in the server's bundle and in the dashboard's scripts. */
const EXAMPLES = {
  notes: { server: ["INVALID_NOTE_ID", "NOTE_CHANGED", "Someone changed this note since you read it"], dashboard: ["data-extension-notes", "لا توجد ملاحظات بعد", "Aucune note pour l'instant"] },
  "size-guide": { server: ["SIZE_GUIDE_CHANGED"], dashboard: ["data-extension-size-guide"] },
  loyalty: { server: ["NOT_ENOUGH_POINTS"], dashboard: ["data-extension-loyalty", "data-loyalty-points"] },
  "sheets-orders": { server: ["Google does not accept this key any more"], dashboard: ["data-extension-sheets-orders"] },
};
const names = Object.keys(EXAMPLES);

const step = (name) => console.log(`\n▸ ${name}`);
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", ...options });
function fail(message) {
  console.error(`\n✗ ${message}`);
  if (!keep) rmSync(temp, { recursive: true, force: true });
  process.exit(1);
}
const files = (folder) => readdirSync(folder, { recursive: true }).map((name) => join(folder, String(name))).filter((file) => statSync(file).isFile());

try {
  const unlisted = readdirSync(join(PACKAGE, "examples"), { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name !== "node_modules" && !EXAMPLES[entry.name]);
  if (unlisted.length > 0) fail(`this script does not prove ${unlisted.map(({ name }) => name).join(", ")}`);

  step("pack @wocart/extension");
  const [packed] = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", temp], { cwd: PACKAGE }));
  const tarball = join(temp, packed.filename);
  console.log(`  ${packed.filename}, ${packed.files.length} files`);

  step("install the examples from the tarball, outside the repository");
  for (const name of names) {
    cpSync(join(PACKAGE, "examples", name), join(temp, "examples", name), { recursive: true, filter: (source) => !source.includes("node_modules") });
    const manifest = JSON.parse(readFileSync(join(temp, "examples", name, "package.json"), "utf8"));
    manifest.dependencies["@wocart/extension"] = `file:${tarball}`;
    writeFileSync(join(temp, "examples", name, "package.json"), JSON.stringify(manifest, null, 2));
  }
  writeFileSync(join(temp, "package.json"), JSON.stringify({ private: true, workspaces: names.map((name) => `examples/${name}`) }));
  run("npm", ["install", "--no-audit", "--no-fund"], { cwd: temp });
  if (!existsSync(join(temp, "node_modules", "@wocart", "extension", "dist", "index.js"))) fail("the tarball did not install");

  for (const name of names) {
    step(`${name}: type check against the published declarations, guard its imports`);
    const root = join(temp, "examples", name);
    try {
      run(join(temp, "node_modules", ".bin", "tsc"), ["-p", "tsconfig.json"], { cwd: root });
    } catch (error) {
      fail(`${name} does not type check against @wocart/extension:\n${error.stdout}${error.stderr}`);
    }
    const refusals = [
      ...(await guardExtension({ entry: join(root, "src", "server.ts"), side: "server" })),
      ...(await guardExtension({ entry: join(root, "src", "dashboard.ts"), side: "descriptor" })),
    ];
    for (const screen of files(join(root, "src")).filter((file) => file.endsWith(".tsx"))) refusals.push(...(await guardExtension({ entry: screen, side: "screen" })));
    if (refusals.length > 0) fail(`the guard refused ${name}:\n- ${refusals.join("\n- ")}`);
  }
  const list = (side) => {
    const file = join(temp, `${side}-extensions.ts`);
    writeFileSync(file, `${names.map((name, index) => `import e${index} from ${JSON.stringify(join(temp, "examples", name, "src", `${side}.ts`))};`).join("\n")}\nexport default [${names.map((_, index) => `e${index}`).join(", ")}];\n`);
    return file;
  };

  step("build the store's server with them (wrangler deploy --dry-run)");
  const config = join(temp, "wrangler.toml");
  writeFileSync(
    config,
    readFileSync(join(SERVER, "wrangler.toml.example"), "utf8")
      .replace(/^main = "src\/index\.ts"$/m, `main = ${JSON.stringify(join(SERVER, "src", "index.ts"))}`)
      .replace(/^(\s*)migrations_dir = "src\/db\/migrations"$/m, `$1migrations_dir = ${JSON.stringify(join(SERVER, "src", "db", "migrations"))}`) + `\n[alias]\n"#extensions" = ${JSON.stringify(list("server"))}\n`,
  );
  const serverOut = join(temp, "server");
  try {
    run("npx", ["wrangler", "deploy", "--dry-run", "--outdir", serverOut, "--config", config], { cwd: SERVER });
  } catch (error) {
    fail(`the server did not build with the examples:\n${error.stdout}${error.stderr}`);
  }
  const bundle = files(serverOut).filter((file) => file.endsWith(".js")).map((file) => readFileSync(file, "utf8")).join("\n");
  for (const name of names) for (const marker of EXAMPLES[name].server) if (!bundle.includes(marker)) fail(`the server bundle lacks ${name}'s "${marker}"`);

  step("build the store's dashboard with them (astro build)");
  const dashboardOut = join(temp, "dashboard");
  try {
    run("npx", ["astro", "build", "--outDir", dashboardOut], { cwd: DASHBOARD, env: { ...process.env, WOCART_EXTENSIONS: list("dashboard"), PUBLIC_API_URL: "https://api.example.test" } });
  } catch (error) {
    fail(`the dashboard did not build with the examples:\n${error.stdout}${error.stderr}`);
  }
  const built = files(dashboardOut);
  const scripts = built.filter((file) => file.endsWith(".js")).map((file) => readFileSync(file, "utf8")).join("\n");
  for (const name of names) {
    if (!built.some((file) => file.split(sep).join("/").endsWith(`/ext/${name}/index.html`))) fail(`the dashboard has no /ext/${name} page`);
    for (const marker of [...EXAMPLES[name].dashboard, `/ext/${name}`]) if (!scripts.includes(marker)) fail(`the dashboard's scripts lack ${name}'s "${marker}"`);
  }

  console.log(`\n✓ ${names.join(", ")} build into the store's server and dashboard, from the packed package alone`);
} catch (error) {
  fail(error instanceof Error ? error.stack ?? error.message : String(error));
}
if (keep) console.log(`kept ${temp}`);
else rmSync(temp, { recursive: true, force: true });
