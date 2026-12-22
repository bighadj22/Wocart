#!/usr/bin/env node
/**
 * Which lane a change is in, and whether it may go on (CONTRIBUTING.md).
 *
 *   npm run contribution:check                     this checkout against the main branch
 *   npm run contribution:check -- --base <ref>     against another ref
 *   node scripts/contribution/check.mjs --pull <n> a pull request on GitHub (GITHUB_TOKEN, GITHUB_REPOSITORY)
 *
 * On a pull request it runs from the main branch's own copy and reads the
 * change through GitHub's API as data: nothing the pull request contains is
 * ever run, so a pull request cannot change its own check.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APPROVED_LABEL, MIGRATIONS, addedDependencies, isDescribed, laneOf, linkedIssues, migrationProblems } from "./lanes.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const isManifest = (path) => /(^|\/)package\.json$/.test(path);
const linesOf = (patch, sign) =>
  (patch ?? "")
    .split("\n")
    .filter((line) => line.startsWith(sign) && !line.startsWith(sign.repeat(3)))
    .map((line) => line.slice(1))
    .join("\n");

const NEXT = {
  green: "Green lane: open the pull request when the checks pass.",
  yellow: `Yellow lane: this needs an issue labelled \`${APPROVED_LABEL}\` before the code.`,
  red: `Red lane: this needs a discussion first, then an issue labelled \`${APPROVED_LABEL}\`. A bug fix here needs only the \`${APPROVED_LABEL}\` bug issue.`,
};

function git(args, { allowFailure = false } = {}) {
  const result = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (result.status === 0) return result.stdout;
  if (allowFailure) return null;
  throw new Error(`git ${args.join(" ")}: ${result.stderr.trim()}`);
}

function localChange(base) {
  const from = git(["merge-base", base, "HEAD"]).trim();
  const changes = [];
  const fields = git(["diff", "--name-status", "--no-renames", "-z", from]).split("\0").filter(Boolean);
  for (let i = 0; i < fields.length; i += 2) {
    const path = fields[i + 1];
    const patch = git(["diff", "--no-renames", "--no-ext-diff", "--no-color", "-U0", from, "--", path]);
    changes.push({ path, status: { A: "added", D: "removed" }[fields[i]] ?? "modified", added: linesOf(patch, "+"), removed: linesOf(patch, "-") });
  }
  for (const path of git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean)) {
    changes.push({ path, status: "added", added: readFileSync(join(ROOT, path), "utf8"), removed: "" });
  }
  const newDependencies = changes
    .filter(({ path, status }) => isManifest(path) && status !== "removed")
    .flatMap(({ path }) => {
      const before = git(["show", `${from}:${path}`], { allowFailure: true });
      return addedDependencies(before && JSON.parse(before), JSON.parse(readFileSync(join(ROOT, path), "utf8"))).map((name) => `${name} (${path})`);
    });
  return {
    changes,
    newDependencies,
    existsOnBase: (path) => git(["cat-file", "-e", `${base}:${path}`], { allowFailure: true }) !== null,
    baseMigrations: git(["ls-tree", "--name-only", `${base}:${MIGRATIONS.slice(0, -1)}`]).split("\n").filter((file) => file.endsWith(".sql")),
  };
}

function defaultBase() {
  for (const ref of ["upstream/main", "origin/main", "main"]) {
    if (git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { allowFailure: true })) return ref;
  }
  throw new Error("no main branch here: pass --base <ref>");
}

function checkLocal(base) {
  const { changes, newDependencies, existsOnBase, baseMigrations } = localChange(base);
  if (changes.length === 0) {
    console.log(`Nothing changed against ${base}.`);
    return [];
  }
  const { lane, reasons } = laneOf(changes, { newDependencies, existsOnBase });
  console.log(`${changes.length} file(s) changed against ${base}.\n\n${NEXT[lane]}`);
  for (const reason of reasons) console.log(`  - ${reason}`);
  return migrationProblems(changes, baseMigrations);
}

async function github(path, { missing = false } = {}) {
  const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/${path}`, {
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
  });
  if (missing && response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${path}`);
  return response.json();
}

const contentAt = async (path, ref) => {
  const file = await github(`contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${ref}`, { missing: true });
  return file && JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
};

async function pullChange(pull) {
  const files = [];
  for (let page = 1; ; page += 1) {
    const batch = await github(`pulls/${pull.number}/files?per_page=100&page=${page}`);
    files.push(...batch);
    if (batch.length < 100) break;
  }
  const changes = files.flatMap(({ filename, previous_filename, status, patch }) => {
    const change = { path: filename, status: { added: "added", copied: "added", renamed: "added", removed: "removed" }[status] ?? "modified", added: linesOf(patch, "+"), removed: linesOf(patch, "-") };
    return status === "renamed" ? [{ path: previous_filename, status: "removed", added: "", removed: "" }, change] : [change];
  });
  const newDependencies = [];
  const manifests = changes.filter(({ path, status }) => isManifest(path) && status !== "removed");
  if (manifests.length > 0) {
    const { merge_base_commit } = await github(`compare/${pull.base.sha}...${pull.head.sha}`);
    for (const { path } of manifests) {
      const [before, after] = [await contentAt(path, merge_base_commit.sha), await contentAt(path, pull.head.sha)];
      newDependencies.push(...addedDependencies(before, after).map((name) => `${name} (${path})`));
    }
  }
  return { changes, newDependencies };
}

async function checkPull(number) {
  const pull = await github(`pulls/${number}`);
  const { changes, newDependencies } = await pullChange(pull);
  const { lane, reasons } = laneOf(changes, { newDependencies, existsOnBase: (path) => existsSync(join(ROOT, path)) });
  const problems = migrationProblems(changes, readdirSync(join(ROOT, MIGRATIONS)).filter((file) => file.endsWith(".sql")));

  const decides = pull.author_association === "OWNER" || pull.user.login === "dependabot[bot]";
  if (!decides) {
    if (!isDescribed(pull.body)) problems.push("The description is empty: say what changes, why, and how you tested it.");
    if (lane !== "green") {
      const issues = await Promise.all(linkedIssues(pull.body, process.env.GITHUB_REPOSITORY).slice(0, 10).map((issue) => github(`issues/${issue}`, { missing: true })));
      const approved = issues.some((issue) => issue && !issue.pull_request && issue.state === "open" && issue.labels.some(({ name }) => name === APPROVED_LABEL));
      if (!approved) problems.push(`${NEXT[lane]} Link it in the description ("Closes #12"), then a maintainer runs this check again.`);
    }
  }

  const summary = [`**${lane[0].toUpperCase()}${lane.slice(1)} lane**`, ...reasons.map((reason) => `- ${reason}`), "", ...(problems.length > 0 ? ["What stops this pull request:", ...problems.map((problem) => `- ${problem}`)] : ["Nothing stops this pull request from being reviewed."]), "", `How it works: https://github.com/${process.env.GITHUB_REPOSITORY}/blob/main/CONTRIBUTING.md`].join("\n");
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  return problems;
}

const option = (name) => {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
};

try {
  const number = option("--pull");
  const problems = number === undefined ? checkLocal(option("--base") ?? defaultBase()) : await checkPull(Number(number));
  if (problems.length > 0) {
    console.error(`\n${problems.map((problem) => `✖ ${problem}`).join("\n")}`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error(`✖ ${error.message}`);
  process.exitCode = 1;
}
