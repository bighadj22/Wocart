#!/usr/bin/env node
/**
 * A local Wocart on this machine, in one command: the API, the dashboard and
 * a store, with every theme in cod-astro/ pointed at it.
 *
 *   npm run setup           install, create the store, start the API and dashboard, print the sign-in
 *   npm run store:start     start the API and dashboard again (they run in the background)
 *   npm run store:stop      stop them
 *   npm run store:status    are they answering
 *
 * The store's database, photos, keys and dashboard sign-in live outside the
 * checkout, in ~/.wocart/stores/<checkout>-<id>/, readable by the developer
 * alone. A new store starts with Studio, the theme editor (`npm run
 * extensions -- defaults`); its preview keys stay in that folder too. cod-server/scripts/theme-store.mjs creates and runs the store; this
 * script installs, starts the two servers in the background, and wires the
 * themes.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STATE = join(homedir(), ".wocart", "stores", `${basename(ROOT).toLowerCase().replace(/[^a-z0-9-]+/g, "-")}-${createHash("sha256").update(ROOT).digest("hex").slice(0, 8)}`);
const THEME_STORE = join(ROOT, "cod-server", "scripts", "theme-store.mjs");
const PROCESSES = {
  api: { command: "start", pid: join(STATE, "api.pid"), log: join(STATE, "api.log"), title: "the API" },
  dashboard: { command: "dashboard", pid: join(STATE, "dashboard.pid"), log: join(STATE, "dashboard.log"), title: "the dashboard" },
};
const LANGUAGES = ["ar", "fr", "en"];
/** Where a theme's `npm run dev` serves it, and so where Studio finds it. */
const THEME_HOST = "localhost:4321";
const WIN = process.platform === "win32";

function fail(message) {
  console.error(`\n✖ ${message}`);
  process.exit(1);
}

function npm(args, cwd) {
  const cli = process.env.npm_execpath;
  const viaNode = cli && /\.(c?js|mjs)$/.test(cli);
  const result = spawnSync(viaNode ? process.execPath : WIN ? "npm.cmd" : "npm", viaNode ? [cli, ...args] : args, { cwd, stdio: "inherit", shell: !viaNode && WIN });
  return result.status === 0;
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

async function getJson(url, headers = {}, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { headers, signal: controller.signal });
    const body = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, body };
  } catch {
    return { ok: false, status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

function checkNode() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 12)) fail(`Node.js 22.12 or newer is needed; this is ${process.versions.node}. Install it from https://nodejs.org and run the command again.`);
}

/** The themes in cod-astro/: every folder with a package.json. */
function themes() {
  const dir = join(ROOT, "cod-astro");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, "package.json")))
    .map((entry) => ({ name: entry.name, dir: join(dir, entry.name) }));
}

/** Installs a folder's dependencies when they are missing or its lockfile changed since. */
function install(dir, label) {
  const lock = join(dir, "package-lock.json");
  const stamp = join(dir, "node_modules", ".wocart-setup");
  const current = existsSync(lock) ? createHash("sha256").update(readFileSync(lock)).digest("hex") : "no-lock";
  if (existsSync(stamp) && readFileSync(stamp, "utf8") === current) return;
  console.log(`\nInstalling ${label}…`);
  if (!npm([existsSync(lock) ? "ci" : "install", "--no-audit", "--no-fund"], dir)) fail(`Installing ${label} failed. Read the output above, then run npm run setup again.`);
  mkdirSync(join(dir, "node_modules"), { recursive: true });
  writeFileSync(stamp, current);
}

function store() {
  const data = readJson(join(STATE, "store.json"));
  if (!data) fail("There is no local store yet. Run: npm run setup");
  return data;
}

function running(name) {
  const file = PROCESSES[name].pid;
  if (!existsSync(file)) return null;
  const pid = Number(readFileSync(file, "utf8"));
  if (!pid) return null;
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

async function apiAnswers(data) {
  const res = await getJson(`${data.apiUrl}/store/config`, { "X-Store-API-Key": data.storeApiKey }, 4000);
  return res.ok && res.body?.success ? res.body.data : null;
}

async function dashboardAnswers(data) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    return (await fetch(`${data.dashboardUrl}/`, { signal: controller.signal })).status === 200;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function launch(name, data, ready) {
  const { command, pid, log, title } = PROCESSES[name];
  if (running(name) && (await ready(data))) return;
  const out = openSync(log, "a");
  const child = spawn(process.execPath, [THEME_STORE, command, "--state", STATE], {
    cwd: join(ROOT, "cod-server"),
    detached: true,
    stdio: ["ignore", out, out],
    windowsHide: true,
  });
  child.unref();
  closeSync(out);
  writeFileSync(pid, String(child.pid));
  process.stdout.write(`Starting ${title} `);
  const until = Date.now() + 240000;
  while (Date.now() < until) {
    if (await ready(data)) {
      console.log("✔");
      return;
    }
    if (!running(name)) break;
    process.stdout.write(".");
    await new Promise((done) => setTimeout(done, 1500));
  }
  console.log("");
  const tail = existsSync(log) ? readFileSync(log, "utf8").split("\n").slice(-25).join("\n") : "";
  fail(`${title[0].toUpperCase()}${title.slice(1)} did not answer. The end of its log (${log}):\n${tail}`);
}

async function start() {
  const data = store();
  await launch("api", data, apiAnswers);
  await launch("dashboard", data, dashboardAnswers);
  return data;
}

function kill(pid) {
  if (WIN) spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
  else {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      process.kill(pid, "SIGTERM");
    }
  }
}

function stop({ quiet = false } = {}) {
  let stopped = 0;
  for (const name of Object.keys(PROCESSES)) {
    const pid = running(name);
    if (pid) {
      kill(pid);
      stopped += 1;
    }
    if (existsSync(PROCESSES[name].pid)) writeFileSync(PROCESSES[name].pid, "");
  }
  if (!quiet) console.log(stopped ? "The API and the dashboard are stopped." : "The local store is not running.");
}

/**
 * Studio, the theme editor: added once with the store's other defaults, its
 * preview key pair made in the store's folder (the private half for the API,
 * through extensions.env). Returns the public half for the themes, or null
 * when the store has no Studio (removed, or npm could not be reached).
 */
function studio() {
  const folder = join(ROOT, "extensions");
  if (existsSync(join(folder, "package.json"))) install(folder, "the store's extensions");
  console.log("\nAdding the store's default extensions (Studio, the theme editor)…");
  const added = spawnSync(process.execPath, [join(ROOT, "scripts", "extensions.mjs"), "defaults"], { cwd: ROOT, encoding: "utf8" });
  if (added.status !== 0) {
    console.log(`${added.stdout ?? ""}${added.stderr ?? ""}`.trim());
    console.log("Studio was not added (read the lines above); the store works without it. To add it later: npm run extensions -- defaults, then npm run setup.");
    return null;
  }
  const command = join(folder, "node_modules", "@wocart", "studio", "bin", "wocart-studio.mjs");
  if (!existsSync(command)) return null;
  const keys = join(STATE, "studio-keys");
  const made = spawnSync(process.execPath, [command, "keys", "--out", keys, "--server-vars", join(STATE, "extensions.env")], { cwd: ROOT, stdio: "ignore" });
  if (made.status !== 0) fail("Making Studio's preview keys failed. Run npm run setup again.");
  console.log("✔ Studio is in the store, with its preview keys.");
  return readFileSync(join(keys, "preview-key.json"), "utf8").trim();
}

/** Sets KEY=value lines in a theme's .dev.vars, keeping the rest; the first change keeps the old file beside it. */
function wireTheme(theme, data, previewKey) {
  const file = join(theme.dir, ".dev.vars");
  const example = join(theme.dir, ".dev.vars.example");
  let text = existsSync(file) ? readFileSync(file, "utf8") : existsSync(example) ? readFileSync(example, "utf8") : "";
  const before = /^COD_SERVER_URL=(.*)$/m.exec(text)?.[1]?.trim();
  if (existsSync(file) && before && before !== data.apiUrl && !existsSync(`${file}.before-local-store`)) writeFileSync(`${file}.before-local-store`, readFileSync(file));
  const values = { COD_SERVER_URL: data.apiUrl, STORE_API_KEY: data.storeApiKey, ...(previewKey ? { WOCART_PREVIEW_KEY: previewKey } : {}) };
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`;
    text = new RegExp(`^#?\\s*${key}=.*$`, "m").test(text) ? text.replace(new RegExp(`^#?\\s*${key}=.*$`, "m"), () => line) : `${text}${text && !text.endsWith("\n") ? "\n" : ""}${line}\n`;
  }
  writeFileSync(file, text, { mode: 0o600 });
  if (existsSync(join(theme.dir, "scripts", "wocart"))) {
    mkdirSync(join(theme.dir, ".wocart"), { recursive: true });
    writeFileSync(join(theme.dir, ".wocart", "store-state.json"), `${JSON.stringify({ dir: STATE }, null, 2)}\n`);
  }
}

async function setup() {
  checkNode();
  if (spawnSync("git", ["--version"], { stdio: "ignore" }).status !== 0) fail("git is needed. Install it from https://git-scm.com and run the command again.");
  install(ROOT, "the API and the dashboard (the first time takes a few minutes)");
  const found = themes();
  for (const theme of found) install(theme.dir, `the theme ${theme.name}`);

  mkdirSync(STATE, { recursive: true, mode: 0o700 });
  stop({ quiet: true });
  console.log("\nCreating the local store…");
  const result = spawnSync(process.execPath, [THEME_STORE, "setup", "--state", STATE], { cwd: join(ROOT, "cod-server"), stdio: "inherit" });
  if (result.status !== 0) fail("Creating the store failed. Read the output above.");
  const previewKey = studio();
  const data = await start();

  const response = await fetch(`${data.apiUrl}/api/stores/me`, {
    method: "PATCH",
    headers: { "X-API-Key": data.admin.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ languages: LANGUAGES.map((locale) => ({ locale, published: true })) }),
  });
  if (!response.ok) fail(`Publishing the store's languages answered ${response.status}.`);
  const settings = (await response.json().catch(() => null))?.data;
  if (previewKey && found.length > 0 && !settings?.domain) {
    const domain = await fetch(`${data.apiUrl}/api/stores/me`, {
      method: "PATCH",
      headers: { "X-API-Key": data.admin.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ domain: THEME_HOST }),
    });
    if (!domain.ok) fail(`Setting the storefront's address for Studio answered ${domain.status}.`);
  }
  for (const theme of found) wireTheme(theme, data, previewKey);

  const own = found.filter((theme) => theme.name !== "theme-00");
  const next = own.length === 1 ? own[0] : found.find((theme) => theme.name === "theme-00") ?? found[0];
  console.log(`
✔ Wocart is running on this machine.

  Dashboard   ${data.dashboardUrl}
  Email       ${data.admin.email}
  Password    ${data.admin.password}
  API         ${data.apiUrl}
  Languages   ${LANGUAGES.join(", ")}
  Themes      ${found.length ? found.map((theme) => theme.name).join(", ") : "none in cod-astro/"} (each one's .dev.vars points at this store)
${previewKey ? `  Studio      Design in the dashboard: it edits the theme served at http://${THEME_HOST}\n` : ""}
  The store's files, sign-in included, stay outside the project, readable by you alone:
  ${STATE}
${next ? `
Next, your theme:
  cd ${join("cod-astro", next.name)}
  npm run dev                 http://localhost:4321
` : ""}
npm run store:stop stops the API and the dashboard; npm run store:start brings them back.`);
}

async function status() {
  const data = store();
  const config = await apiAnswers(data);
  if (!config) {
    console.log(`✖ The API at ${data.apiUrl} is not answering. Run: npm run store:start`);
    process.exit(1);
  }
  if (!(await dashboardAnswers(data))) {
    console.log(`✖ The dashboard at ${data.dashboardUrl} is not answering. Run: npm run store:start`);
    process.exit(1);
  }
  console.log(`✔ The API answers at ${data.apiUrl}: ${config.name}, languages ${config.locales.map((locale) => locale.code).join(", ")}.`);
  console.log(`✔ The dashboard answers at ${data.dashboardUrl} (${data.admin.email}).`);
}

const command = process.argv[2] ?? "status";
if (command === "setup") await setup();
else if (command === "start") await start();
else if (command === "stop") stop();
else if (command === "status") await status();
else fail("Use: npm run setup | store:start | store:stop | store:status");
