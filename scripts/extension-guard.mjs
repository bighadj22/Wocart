/**
 * The extension build guard. An extension's code imports only the contract
 * (`@wocart/extension`), the modules the store gives the side it runs on, its
 * own files, and the packages its package.json depends on. Never the store's
 * own code (`../cod-*`, `@/…`), another folder of the machine, or a package
 * it does not declare, which would build here and break on another store.
 *
 * Imports are followed with esbuild, the bundler Wrangler builds the server
 * with, so the guard resolves each one as the store's build will. Packages
 * are not followed into: they are the extension's own dependencies.
 *
 *   server     the store's server (a Worker): no Node or Cloudflare modules yet
 *   screen     a dashboard screen, in the browser: `wocart:dashboard`, `wocart:dashboard/ui`
 *   descriptor the dashboard descriptor, read by the build in Node: `node:` modules
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

export const GUARD_SIDES = ["server", "screen", "descriptor"];

const MODULES = {
  server: new Set(),
  screen: new Set(["wocart:dashboard", "wocart:dashboard/ui"]),
  descriptor: new Set(),
};
const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const DYNAMIC = /\bimport\s*\(\s*(?!["'`][^"'`$]*["'`]\s*\))/;
const REQUIRE = /(?<![.\w$])require\s*\(/;

const packageName = (specifier) => (specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0]);
const inside = (folder, file) => {
  const path = relative(folder, file);
  return path !== "" && !path.startsWith("..") && !isAbsolute(path);
};

/** The extension's folder: the nearest one above `file` with a package.json. */
export function extensionRoot(file) {
  for (let folder = dirname(file); ; folder = dirname(folder)) {
    if (existsSync(join(folder, "package.json"))) return folder;
    if (dirname(folder) === folder) throw new Error(`${file} is in no package: an extension is a package with its own package.json`);
  }
}

function declaredPackages(root) {
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  return { name: manifest.name, imports: manifest.imports ?? null, packages: new Set([manifest.dependencies, manifest.peerDependencies, manifest.optionalDependencies].flatMap((list) => Object.keys(list ?? {}))) };
}

function loadEsbuild() {
  return createRequire(import.meta.url)("esbuild");
}

/**
 * Every import of the extension's code that is refused, as text naming the
 * file and the import; empty when the code imports only what it may.
 */
export async function guardExtension({ entry, side, root: givenRoot, esbuild = loadEsbuild() }) {
  if (!GUARD_SIDES.includes(side)) throw new Error(`The guard checks ${GUARD_SIDES.join(", ")} code, not "${side}"`);
  const root = realpathSync(givenRoot ?? extensionRoot(entry));
  const own = declaredPackages(root);
  const modules = join(root, "node_modules");
  const refusals = [];
  const where = (file) => relative(root, file).split(sep).join("/") || file;
  const refuse = (importer, specifier, why) => refusals.push(`${own.name ?? root}: ${where(importer)} imports "${specifier}": ${why}`);

  const guard = {
    name: "wocart-extension-guard",
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.kind === "entry-point" || args.pluginData?.guarded) return undefined;
        const { path: specifier, importer } = args;
        if (MODULES[side].has(specifier)) return { path: specifier, external: true };
        if (specifier.startsWith("wocart:")) {
          refuse(importer, specifier, side === "screen" ? "the dashboard gives screens only wocart:dashboard and wocart:dashboard/ui" : "only a dashboard screen imports the dashboard's modules");
          return { path: specifier, external: true };
        }
        if (/^node:/.test(specifier)) {
          if (side !== "descriptor") refuse(importer, specifier, "only the dashboard descriptor, which the build reads in Node, imports Node's modules");
          return { path: specifier, external: true };
        }
        if (/^[a-z][a-z0-9+.-]*:/i.test(specifier)) {
          refuse(importer, specifier, "a module of a runtime is not part of the extension contract");
          return { path: specifier, external: true };
        }
        if (/^[@~]\//.test(specifier)) {
          refuse(importer, specifier, "it is the store's own code, by the store's alias");
          return { path: specifier, external: true };
        }
        const relativeOrAbsolute = specifier.startsWith(".") || isAbsolute(specifier);
        if (!relativeOrAbsolute && !specifier.startsWith("#")) {
          const name = packageName(specifier);
          if (!own.packages.has(name)) {
            refuse(importer, specifier, name === "@wocart/extension" ? "add @wocart/extension to its dependencies" : `"${name}" is not one of its dependencies or peer dependencies`);
          }
          return { path: specifier, external: true };
        }
        if (specifier.startsWith("#") && !own.imports) {
          refuse(importer, specifier, "its package.json declares no imports");
          return { path: specifier, external: true };
        }
        const resolved = await build.resolve(specifier, { kind: args.kind, importer, resolveDir: args.resolveDir, pluginData: { guarded: true } });
        if (resolved.errors.length > 0) {
          refuse(importer, specifier, resolved.errors[0].text);
          return { path: specifier, external: true };
        }
        if (!inside(root, resolved.path) || inside(modules, resolved.path)) {
          refuse(importer, specifier, "it is outside the extension's own files");
          return { path: specifier, external: true };
        }
        return SOURCE.test(resolved.path) ? { path: resolved.path } : { path: resolved.path, external: true };
      });
      build.onLoad({ filter: SOURCE }, (args) => {
        const text = readFileSync(args.path, "utf8");
        if (DYNAMIC.test(text)) refuse(args.path, "import(…)", "a dynamic import names its module as a plain string, so it can be checked");
        if (REQUIRE.test(text)) refuse(args.path, "require(…)", "an extension is ES modules: import, not require");
        return undefined;
      });
    },
  };

  try {
    await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: "esm",
      platform: side === "descriptor" ? "node" : "neutral",
      mainFields: ["module", "main"],
      jsx: "automatic",
      logLevel: "silent",
      plugins: [guard],
    });
  } catch (error) {
    const messages = error?.errors?.map((message) => `${message.location?.file ?? where(entry)}: ${message.text}`) ?? [String(error)];
    refusals.push(...messages.map((message) => `${own.name ?? root}: could not be read: ${message}`));
  }
  return [...new Set(refusals)];
}
