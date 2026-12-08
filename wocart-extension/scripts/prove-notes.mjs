/**
 * Builds the "notes" example as a store builds an extension, outside this
 * repository: the package packed and installed from its tarball, notes type
 * checked against what was published, its imports guarded, then the store's
 * real server (Wrangler) and dashboard (Astro) built with it. Fails on the
 * first step that does not hold. Everything is written to one temporary
 * folder, removed at the end.
 *
 *   node scripts/prove-notes.mjs [--keep]
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { guardExtension } from "../../scripts/extension-guard.mjs";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const REPO = join(PACKAGE, "..");
const SERVER = join(REPO, "cod-server");
const DASHBOARD = join(REPO, "cod-client-astro");
const temp = mkdtempSync(join(tmpdir(), "wocart-notes-proof-"));
const keep = process.argv.includes("--keep");

const step = (name) => console.log(`\n▸ ${name}`);
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", ...options });
function fail(message) {
  console.error(`\n✗ ${message}`);
  if (!keep) rmSync(temp, { recursive: true, force: true });
  process.exit(1);
}
const files = (folder) => readdirSync(folder, { recursive: true }).map((name) => join(folder, String(name))).filter((file) => statSync(file).isFile());

try {
  step("pack @wocart/extension");
  const [packed] = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", temp], { cwd: PACKAGE }));
  const tarball = join(temp, packed.filename);
  console.log(`  ${packed.filename}, ${packed.files.length} files`);

  step("install notes from the tarball, outside the repository");
  const notes = join(temp, "notes");
  cpSync(join(PACKAGE, "examples", "notes"), notes, { recursive: true, filter: (source) => !source.includes("node_modules") });
  const manifest = JSON.parse(readFileSync(join(notes, "package.json"), "utf8"));
  manifest.dependencies["@wocart/extension"] = `file:${tarball}`;
  writeFileSync(join(notes, "package.json"), JSON.stringify(manifest, null, 2));
  run("npm", ["install", "--no-audit", "--no-fund"], { cwd: notes });
  if (!existsSync(join(notes, "node_modules", "@wocart", "extension", "dist", "index.js"))) fail("the tarball did not install");

  step("type check notes against the published declarations");
  try {
    run(join(notes, "node_modules", ".bin", "tsc"), ["-p", "tsconfig.json"], { cwd: notes });
  } catch (error) {
    fail(`notes does not type check against @wocart/extension:\n${error.stdout}${error.stderr}`);
  }

  step("guard its imports");
  const refusals = [
    ...(await guardExtension({ entry: join(notes, "src", "server.ts"), side: "server" })),
    ...(await guardExtension({ entry: join(notes, "src", "dashboard.ts"), side: "descriptor" })),
    ...(await guardExtension({ entry: join(notes, "src", "NotesScreen.tsx"), side: "screen" })),
  ];
  if (refusals.length > 0) fail(`the guard refused notes:\n- ${refusals.join("\n- ")}`);

  step("build the store's server with notes (wrangler deploy --dry-run)");
  const serverList = join(temp, "server-extensions.ts");
  writeFileSync(serverList, `import notes from ${JSON.stringify(join(notes, "src", "server.ts"))};\nexport default [notes];\n`);
  const config = join(temp, "wrangler.toml");
  writeFileSync(
    config,
    readFileSync(join(SERVER, "wrangler.toml.example"), "utf8")
      .replace(/^main = "src\/index\.ts"$/m, `main = ${JSON.stringify(join(SERVER, "src", "index.ts"))}`)
      .replace(/^(\s*)migrations_dir = "src\/db\/migrations"$/m, `$1migrations_dir = ${JSON.stringify(join(SERVER, "src", "db", "migrations"))}`) + `\n[alias]\n"#extensions" = ${JSON.stringify(serverList)}\n`,
  );
  const serverOut = join(temp, "server");
  try {
    run("npx", ["wrangler", "deploy", "--dry-run", "--outdir", serverOut, "--config", config], { cwd: SERVER });
  } catch (error) {
    fail(`the server did not build with notes:\n${error.stdout}${error.stderr}`);
  }
  const bundle = files(serverOut).filter((file) => file.endsWith(".js")).map((file) => readFileSync(file, "utf8")).join("\n");
  for (const marker of ["INVALID_NOTE_ID", "NOTE_CHANGED", "Someone changed this note since you read it"]) if (!bundle.includes(marker)) fail(`the server bundle lacks notes' "${marker}"`);
  const brands = bundle.split('Symbol.for("wocart.extension-error")').length - 1;
  console.log(`  notes is in the bundle; ExtensionError's mark appears ${brands} times (the store's copy of the contract and notes' own)`);

  step("build the store's dashboard with notes (astro build)");
  const dashboardList = join(temp, "dashboard-extensions.ts");
  writeFileSync(dashboardList, `import notes from ${JSON.stringify(join(notes, "src", "dashboard.ts"))};\nexport default [notes];\n`);
  const dashboardOut = join(temp, "dashboard");
  try {
    run("npx", ["astro", "build", "--outDir", dashboardOut], { cwd: DASHBOARD, env: { ...process.env, WOCART_EXTENSIONS: dashboardList, PUBLIC_API_URL: "https://api.example.test" } });
  } catch (error) {
    fail(`the dashboard did not build with notes:\n${error.stdout}${error.stderr}`);
  }
  const built = files(dashboardOut);
  const page = built.find((file) => /[/\\]ext[/\\]notes[/\\]index\.html$/.test(file));
  if (!page) fail("the dashboard has no /ext/notes page");
  const scripts = built.filter((file) => file.endsWith(".js")).map((file) => readFileSync(file, "utf8")).join("\n");
  for (const marker of ["data-extension-notes", "لا توجد ملاحظات بعد", "Aucune note pour l'instant", "/ext/notes"]) if (!scripts.includes(marker)) fail(`the dashboard's scripts lack notes' "${marker}"`);
  console.log(`  /ext/notes is built, with notes' screen and its sidebar link`);

  console.log("\n✓ notes builds into the store's server and dashboard, from the published package alone");
} catch (error) {
  fail(error instanceof Error ? error.stack ?? error.message : String(error));
}
if (keep) console.log(`kept ${temp}`);
else rmSync(temp, { recursive: true, force: true });
