#!/usr/bin/env node
/**
 * A local store to build a theme against: its own database and media in one
 * folder, its own port and its own keys. It never touches ../.wrangler-shared.
 *
 *   node scripts/theme-store.mjs setup --state <dir> [--port <n>] [--store-id <id>]
 *   node scripts/theme-store.mjs start --state <dir>
 *   node scripts/theme-store.mjs dashboard --state <dir>
 *   node scripts/theme-store.mjs document --state <dir> --theme <key> --surface <surface> --file <json>
 *
 * setup creates wrangler.toml from its template when it is missing, applies
 * every migration, seeds the store (menus, collections, legal pages, shipping)
 * and an admin, and writes <dir>/store.json: the API's address, the
 * storefront key, and the admin's email, password and merchant API key.
 * Running it again applies new migrations and keeps the keys.
 *
 * start serves the API on the port setup chose, with the store's media in its
 * own folder (MEDIA_HOST r2, served by this server) and its own sign-in
 * secrets, whatever .dev.vars says; extensions' secrets (`EXT_…` lines) come
 * from <dir>/extensions.env when it exists. dashboard serves the merchant dashboard
 * for it (astro dev, with its config and .dev.vars in <dir>/dashboard).
 *
 * document saves a page document for a theme into this local store, as a
 * merchant's edit would be saved: test data for building a theme against.
 * Only a local store's database is written; the production editor is the only
 * writer of a deployed store's documents.
 *
 * Plain Node, no shell: paths with spaces work on Windows, macOS and Linux.
 */

import { spawnSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getCloudEnv } from "./cloud-env.mjs";

const SERVER_DIR = fileURLToPath(new URL("../", import.meta.url));
const REPO_DIR = resolve(SERVER_DIR, "..");
const CONFIG = join(SERVER_DIR, "wrangler.toml");
const TEMPLATE = join(SERVER_DIR, "wrangler.toml.example");
const STORE_FILE = "store.json";
const DASHBOARD_DIR = resolve(REPO_DIR, "cod-client-astro");

function writePrivate(path, text) {
  writeFileSync(path, text, { mode: 0o600 });
  chmodSync(path, 0o600);
}

function fail(message) {
  console.error(`\ntheme-store: ${message}\n`);
  process.exit(1);
}

function option(args, name) {
  const at = args.findIndex((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`));
  if (at === -1) return undefined;
  const arg = args[at];
  return arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : args[at + 1];
}

function binary(packageName, relative) {
  const path = join(REPO_DIR, "node_modules", packageName, relative);
  if (!existsSync(path)) fail(`${packageName} is not installed. Run, in ${REPO_DIR}:\n  npm ci --workspace cod-shared --workspace cod-server --include-workspace-root`);
  return path;
}

function node(args, { env = {}, log } = {}) {
  const output = log ? openSync(log, "a") : "inherit";
  const result = spawnSync(process.execPath, args, {
    cwd: SERVER_DIR,
    env: { ...process.env, ...env },
    stdio: ["ignore", output, output],
  });
  if (log) closeSync(output);
  if (result.status !== 0) {
    if (log) process.stderr.write(`${readFileSync(log, "utf8").split("\n").slice(-30).join("\n")}\n`);
    fail(`failed: node ${args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(" ")}${log ? `\nFull output: ${log}` : ""}`);
  }
}

function answers(port, host) {
  return new Promise((done) => {
    const socket = connect({ port, host });
    socket.setTimeout(500);
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      done(false);
    });
    socket.once("error", () => done(false));
  });
}

function canListen(port, host) {
  return new Promise((done) => {
    const server = createServer();
    server.once("error", (error) => done(error.code === "EADDRNOTAVAIL" || error.code === "EAFNOSUPPORT"));
    server.listen(port, host, () => server.close(() => done(true)));
  });
}

async function freePort(port) {
  if ((await answers(port, "127.0.0.1")) || (await answers(port, "::1"))) return false;
  return (await canListen(port, "127.0.0.1")) && (await canListen(port, "::1"));
}

async function firstFreePort(from) {
  for (let port = from; port < from + 100; port += 1) if (await freePort(port)) return port;
  fail(`no free port between ${from} and ${from + 99}.`);
}

function readStore(state) {
  const file = join(state, STORE_FILE);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

async function setup(args) {
  const stateArg = option(args, "state");
  if (!stateArg) fail("--state <dir> is required: the folder that holds this store's database and media.");
  const state = resolve(process.cwd(), stateArg);
  if (resolve(state) === resolve(REPO_DIR, ".wrangler-shared")) fail("--state must not be .wrangler-shared: give the theme's store its own folder.");
  mkdirSync(state, { recursive: true, mode: 0o700 });

  if (!existsSync(CONFIG)) {
    copyFileSync(TEMPLATE, CONFIG);
    console.log("theme-store: created cod-server/wrangler.toml from wrangler.toml.example (local values only).");
  }

  const previous = readStore(state);
  const wrangler = binary("wrangler", join("bin", "wrangler.js"));
  const tsx = binary("tsx", join("dist", "cli.mjs"));
  const { dbName } = getCloudEnv();
  const storeId = previous?.storeId ?? option(args, "store-id") ?? "store-theme-local";
  const storeApiKey = previous?.storeApiKey ?? `cod_${randomBytes(16).toString("hex")}`;
  const portArg = option(args, "port");
  const port = portArg ? Number(portArg) : previous?.port ?? (await firstFreePort(8787));
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail(`--port must be a port number, not "${portArg}".`);
  let dashboardPort = previous?.dashboardPort;
  if (!dashboardPort) {
    dashboardPort = await firstFreePort(4400);
    if (dashboardPort === port) dashboardPort = await firstFreePort(port + 1);
  }
  const secrets = previous?.secrets ?? {
    betterAuth: randomBytes(32).toString("hex"),
    forward: randomBytes(32).toString("hex"),
    loginTicket: randomBytes(32).toString("hex"),
  };

  const log = join(state, "setup.log");
  writeFileSync(log, "");
  console.log(`theme-store: migrating the database in ${state}`);
  node([wrangler, "d1", "migrations", "apply", dbName, "--local", "--persist-to", state], { log });

  console.log("theme-store: seeding the store");
  node([tsx, join("scripts", "seed-store.ts"), `--store-id=${storeId}`, `--persist-to=${state}`], {
    env: { STORE_API_KEY: storeApiKey },
    log,
  });

  let admin = previous?.admin;
  if (!admin) {
    console.log("theme-store: creating the admin");
    const { seedAdmin } = await import("../../cod-client-astro/scripts/seed-admin.mjs");
    const seeded = await seedAdmin({ email: "admin@theme.local", name: "Theme developer", persistTo: state, quiet: true });
    admin = { email: seeded.email, password: seeded.password, apiKey: seeded.apiKey };
  }

  const store = {
    apiUrl: `http://localhost:${port}`,
    port,
    dashboardUrl: `http://localhost:${dashboardPort}`,
    dashboardPort,
    storeId,
    storeApiKey,
    admin,
    secrets,
    state,
    platform: REPO_DIR,
  };
  writePrivate(join(state, STORE_FILE), `${JSON.stringify(store, null, 2)}\n`);
  console.log(`theme-store: ready. Start it with: node scripts/theme-store.mjs start --state "${state}"`);
}

function start(args) {
  const stateArg = option(args, "state");
  if (!stateArg) fail("--state <dir> is required.");
  const state = resolve(process.cwd(), stateArg);
  const store = readStore(state);
  if (!store) fail(`${join(state, STORE_FILE)} is missing: run setup first.`);
  const wrangler = binary("wrangler", join("bin", "wrangler.js"));
  const origin = `http://localhost:${store.port}`;
  const envFile = join(state, "api.env");
  const extensionsEnv = join(state, "extensions.env");
  const extensionSecrets = existsSync(extensionsEnv) ? readFileSync(extensionsEnv, "utf8").split("\n").filter((line) => /^EXT_[A-Z0-9_]+=/.test(line)) : [];
  writePrivate(
    envFile,
    [
      `BETTER_AUTH_SECRET=${store.secrets.betterAuth}`,
      `AUTH_FORWARD_SECRET=${store.secrets.forward}`,
      `MCP_LOGIN_TICKET_SECRET=${store.secrets.loginTicket}`,
      `BETTER_AUTH_URL=${store.dashboardUrl}/api/auth`,
      ...extensionSecrets,
      "",
    ].join("\n"),
  );
  const child = spawn(
    process.execPath,
    [
      wrangler, "dev",
      "--port", String(store.port),
      "--persist-to", state,
      "--env-file", envFile,
      "--var", "MEDIA_HOST:r2",
      "--var", "MEDIA_DELIVERY:direct",
      "--var", `MEDIA_ORIGIN:${origin}/media`,
      "--var", `WORKER_URL:${origin}`,
      "--var", `WORKER_SELF_URL:${origin}/`,
    ],
    { cwd: SERVER_DIR, stdio: "inherit" },
  );
  const stop = () => child.kill("SIGTERM");
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  child.on("exit", (code) => process.exit(code ?? 0));
}

function storeAt(args) {
  const stateArg = option(args, "state");
  if (!stateArg) fail("--state <dir> is required.");
  const state = resolve(process.cwd(), stateArg);
  const store = readStore(state);
  if (!store) fail(`${join(state, STORE_FILE)} is missing: run setup first.`);
  return { state, store };
}

function dashboard(args) {
  const { state, store } = storeAt(args);
  const astro = join(REPO_DIR, "node_modules", "astro", "bin", "astro.mjs");
  if (!existsSync(astro)) fail(`The dashboard's dependencies are not installed. Run, in ${REPO_DIR}:\n  npm ci --workspace cod-shared --workspace cod-server --workspace cod-client-astro --include-workspace-root`);
  const dir = join(state, "dashboard");
  mkdirSync(dir, { recursive: true });
  const config = {
    name: "theme-store-dashboard",
    compatibility_date: "2026-08-25",
    compatibility_flags: ["nodejs_compat", "disable_nodejs_process_v2"],
    assets: { directory: join(DASHBOARD_DIR, "dist"), binding: "ASSETS", not_found_handling: "single-page-application", run_worker_first: ["/api/auth/*", "/mcp/oauth/login", "/reset-password/*"] },
    vars: { PUBLIC_API_URL: store.apiUrl, COD_SERVER_URL: store.apiUrl },
  };
  writeFileSync(join(dir, "wrangler.json"), `${JSON.stringify(config, null, 2)}\n`);
  writePrivate(join(dir, ".dev.vars"), `PUBLIC_API_URL=${store.apiUrl}\nCOD_SERVER_URL=${store.apiUrl}\nAUTH_FORWARD_SECRET=${store.secrets.forward}\n`);
  const child = spawn(process.execPath, [astro, "dev", "--port", String(store.dashboardPort), "--ignore-lock"], {
    cwd: DASHBOARD_DIR,
    env: { ...process.env, WOCART_DASHBOARD_CONFIG: join(dir, "wrangler.json"), PUBLIC_API_URL: store.apiUrl, COD_SERVER_URL: store.apiUrl },
    stdio: "inherit",
  });
  const stop = () => child.kill("SIGTERM");
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  child.on("exit", (code) => process.exit(code ?? 0));
}

function document(args) {
  const { state, store } = storeAt(args);
  const theme = option(args, "theme");
  const surface = option(args, "surface");
  const file = option(args, "file");
  if (!theme || !/^[a-z][a-z0-9-]{0,63}$/.test(theme)) fail("--theme <key> is required: the theme's THEME_KEY.");
  if (!surface || !/^[a-z][a-zA-Z0-9:_-]{0,63}$/.test(surface)) fail("--surface <surface> is required (home, product, collection…).");
  if (!file || !existsSync(resolve(process.cwd(), file))) fail("--file <json> is required: the page document to save.");
  const doc = JSON.parse(readFileSync(resolve(process.cwd(), file), "utf8"));
  if (!Number.isInteger(doc.version) || doc.surface !== surface || !Array.isArray(doc.sections)) fail(`${file} is not a page document for "${surface}" (version, surface, sections).`);
  const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
  const now = new Date().toISOString();
  const sql = `INSERT INTO page_documents (id, store_id, theme_key, surface, document, created_at, updated_at)
VALUES (${q(randomBytes(16).toString("hex"))}, ${q(store.storeId)}, ${q(theme)}, ${q(surface)}, ${q(JSON.stringify(doc))}, ${q(now)}, ${q(now)})
ON CONFLICT(store_id, theme_key, surface) DO UPDATE SET document = excluded.document, updated_at = excluded.updated_at;`;
  const sqlFile = join(state, "document.sql");
  writeFileSync(sqlFile, sql);
  const wrangler = binary("wrangler", join("bin", "wrangler.js"));
  const { dbName } = getCloudEnv();
  node([wrangler, "d1", "execute", dbName, "--local", "--persist-to", state, "--file", sqlFile], { log: join(state, "setup.log") });
  console.log(`theme-store: saved the ${surface} document for theme ${theme}.`);
}

const [command, ...rest] = process.argv.slice(2);
if (command === "setup") await setup(rest);
else if (command === "start") start(rest);
else if (command === "dashboard") dashboard(rest);
else if (command === "document") document(rest);
else fail("usage: node scripts/theme-store.mjs setup --state <dir> [--port <n>] | start --state <dir> | dashboard --state <dir> | document --state <dir> --theme <key> --surface <surface> --file <json>");
