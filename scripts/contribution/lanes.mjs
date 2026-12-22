/**
 * The lane a change belongs to (CONTRIBUTING.md, "The three lanes"), read from
 * what it touches. One definition for the contributor's `npm run
 * contribution:check` and for the pull request's check.
 *
 * It reads paths and added text, so it knows where a change is, not what it
 * means: a reviewer may still move a change to a stricter lane.
 *
 * A change is `{ path, status: "added" | "modified" | "removed", added, removed }`,
 * the last two being the text of its added and removed lines.
 */
export const MIGRATIONS = "cod-server/src/db/migrations/";
export const APPROVED_LABEL = "approved";

const isTest = (path) => /\.(test|spec)\.[a-z]+$/.test(path) || /(^|\/)(test|tests|testing|test-utils|__tests__)\//.test(path);
const isProse = (path) => /\.mdx?$/.test(path);
const count = (text, pattern) => (text.match(pattern) ?? []).length;

/** Red: agreed in a discussion before any code. `name` is the area's name in CONTRIBUTING.md. */
export const RED_AREAS = [
  { name: "Database", paths: [MIGRATIONS, "cod-shared/db/schema.ts"] },
  { name: "Order and shipment lifecycle", paths: ["cod-shared/orders/", "cod-shared/shipments/", "cod-server/src/inbound/"] },
  {
    name: "Money",
    paths: [
      "cod-shared/pricing/",
      "cod-shared/finance/",
      "cod-shared/offers/",
      "cod-shared/coupons/",
      "cod-shared/queries/cart.ts",
      "cod-shared/queries/checkout-coupon.ts",
      "cod-shared/queries/checkout-quote.ts",
      "cod-shared/queries/delivery-quote.ts",
      "cod-shared/queries/driver-payments.ts",
      "cod-shared/queries/order-lines.ts",
    ],
  },
  {
    name: "Sign-in and permissions",
    paths: [
      "cod-server/src/auth/",
      "cod-server/src/middleware/",
      "cod-server/src/rbac/",
      "cod-shared/rbac/",
      "cod-server/src/mcp/authorize.ts",
      "cod-server/src/mcp/live-grant.ts",
      "cod-client-astro/src/lib/auth/",
      "cod-client-astro/src/pages/api/auth/",
      "cod-client-astro/src/pages/mcp/oauth/",
    ],
  },
  {
    name: "Public contracts",
    paths: [
      "wocart-extension/src/",
      "wocart-extension/api/",
      "cod-shared/extensions/",
      "cod-shared/events/catalogue.ts",
      "cod-shared/events/webhooks.ts",
      "cod-server/src/events/released/",
      "cod-server/src/openapi/schemas/store.ts",
    ],
  },
  { name: "The checks themselves", paths: [".github/workflows/", ".github/CODEOWNERS", "scripts/contribution/"] },
];

/** Every folder a new one of would be a new feature. */
const FEATURE_ROOTS = [
  { root: "cod-server/src/endpoints/", what: "API resource" },
  { root: "cod-server/src/carriers/", what: "carrier" },
  { root: "cod-client-astro/src/features/", what: "dashboard feature" },
];

const under = (path, prefix) => (prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix);

function yellowReasons(changes, existsOnBase) {
  const reasons = new Set();
  for (const { path, status, added, removed } of changes) {
    if (isTest(path) || isProse(path) || status === "removed") continue;
    if (status === "added") {
      for (const { root, what } of FEATURE_ROOTS) {
        const [folder, ...rest] = path.startsWith(root) ? path.slice(root.length).split("/") : [];
        if (rest.length > 0 && !existsOnBase(root + folder)) reasons.add(`a new ${what}: ${root}${folder}`);
      }
      if (path.startsWith("cod-client-astro/src/pages/")) reasons.add(`a new dashboard page: ${path}`);
      if (/^cod-server\/src\/endpoints\/[^/]+\/ai-tools\.ts$/.test(path)) reasons.add(`new MCP tools: ${path}`);
    }
    if (path.startsWith("cod-server/src/endpoints/") && count(added, /\bdefineRoute\(/g) > count(removed, /\bdefineRoute\(/g)) reasons.add(`a new endpoint: ${path}`);
  }
  return [...reasons];
}

/**
 * The lane, and why. `newDependencies` are `"<name> (<package.json>)"`;
 * `existsOnBase` answers whether a folder is already in the main branch.
 */
export function laneOf(changes, { newDependencies = [], existsOnBase = () => true } = {}) {
  const red = [];
  for (const { name, paths } of RED_AREAS) {
    const touched = changes.filter(({ path }) => !isTest(path) && !isProse(path) && paths.some((prefix) => under(path, prefix)));
    if (touched.length > 0) red.push(`${name}: ${touched.map(({ path }) => path).join(", ")}`);
  }
  if (newDependencies.length > 0) red.push(`New dependencies: ${newDependencies.join(", ")}`);
  const yellow = yellowReasons(changes, existsOnBase);
  if (red.length > 0) return { lane: "red", reasons: [...red, ...yellow] };
  return { lane: yellow.length > 0 ? "yellow" : "green", reasons: yellow };
}

const migrationNumber = (file) => Number(/^(\d{4})_[a-z0-9_]+\.sql$/.exec(file)?.[1] ?? Number.NaN);

/**
 * What is wrong with the migrations a change brings. `baseFiles` are the
 * migrations on the main branch, which live stores have already applied:
 * those never change, and a new one comes after them all.
 */
export function migrationProblems(changes, baseFiles) {
  const problems = [];
  const last = Math.max(-1, ...baseFiles.map(migrationNumber).filter(Number.isInteger));
  const taken = new Map();
  for (const { path, status } of changes) {
    if (!path.startsWith(MIGRATIONS) || !path.endsWith(".sql")) continue;
    const file = path.slice(MIGRATIONS.length);
    if (status !== "added") {
      problems.push(`${file} is on the main branch, so stores have applied it: restore it and write a new migration.`);
      continue;
    }
    const number = migrationNumber(file);
    if (!Number.isInteger(number)) problems.push(`${file} is not named NNNN_what_it_does.sql.`);
    else if (number <= last) problems.push(`${file} must come after ${String(last).padStart(4, "0")}, the last migration on the main branch: take the next number.`);
    else if (taken.has(number)) problems.push(`${file} and ${taken.get(number)} have the same number.`);
    else taken.set(number, file);
  }
  return problems;
}

/** Dependencies `head` ships with that `base` does not. A new version of one is not a new one. */
export function addedDependencies(base, head) {
  const names = (manifest) => Object.keys({ ...manifest?.dependencies, ...manifest?.optionalDependencies });
  const known = new Set(names(base));
  return names(head).filter((name) => !known.has(name));
}

const withoutComments = (body) => (body ?? "").replace(/<!--[\s\S]*?(-->|$)/g, "");

/** Whether the description says anything beyond the template's own headings and boxes. */
export function isDescribed(body) {
  const written = withoutComments(body)
    .split("\n")
    .filter((line) => !/^\s*(#|[-*]\s*\[[ xX]\])/.test(line))
    .join(" ")
    .trim();
  return written.length >= 40;
}

/** Issues the description links with a word that says how: "Closes #12", "Part of #12". */
export function linkedIssues(body, repository) {
  const pattern = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part of|refs?)\s*:?\s+(?:https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/|#)(\d+)/gi;
  const numbers = [...withoutComments(body).matchAll(pattern)]
    .filter(([, repo]) => !repo || repo.toLowerCase() === repository.toLowerCase())
    .map(([, , number]) => Number(number));
  return [...new Set(numbers)];
}
