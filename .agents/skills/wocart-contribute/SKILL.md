---
name: wocart-contribute
description: >-
  Contribute a change to the Wocart repository (formerly CodFlow), from choosing
  its lane to a pull request ready to send. Use when someone wants to fix a bug,
  add a feature, translate, write docs or tests, or work on an issue in Wocart's
  own code. To run or update a store, use wocart-setup or wocart-update; to
  build an extension or a theme outside this repository, follow
  docs.wocart.store.
---

# Contribute to Wocart

You work for a contributor. The maintainer decides what enters the core, and
merchants run it on live stores. The contributor's time is best spent on a
change that will be accepted, so the lane comes before the code.

## 1. Find the lane

Read "The three lanes" in `CONTRIBUTING.md`. Name the change's lane and the
sentence that puts it there. In doubt between two, take the stricter.

- **Green**: go to step 2.
- **Yellow or red**: find the issue labelled `approved` and read it with its
  comments (`gh issue view <N> --repo bighadj22/Wocart --comments`). It is the
  spec for step 3. With no such issue, stop here: tell the contributor why, and
  follow the `wocart-propose` skill (`../wocart-propose/SKILL.md`) to write the
  proposal. A contributor who asks you to code it anyway may do so in their own
  fork; tell them plainly that the pull request will not be accepted as it is.

Also look for work already under way: search the open issues and pull requests.

Done when you can state the lane, and for yellow or red the approved issue's
number.

## 2. Prepare

1. Start a branch from the newest main: `git fetch upstream`, then
   `git switch -c fix/<what> upstream/main` (`feat/`, `docs/`, `chore/`).
   A branch from an old fork brings unrelated changes with it.
2. Read `AGENTS.md` in full, the `AGENTS.md` of the package if it has one, and
   the `CONTEXT.md` beside the code if there is one: it fixes the words the
   code uses.
3. Open the section of `references/by-change.md` for each kind of thing you
   will touch.
4. Find the closest existing example in the repository and read it whole, with
   its tests.

Done when you can name the files you will change and the example you follow.

## 3. Make the change

- **A bug**: first write the test that goes red because of it. Fix the cause
  where it lives, usually `cod-shared` or the handler, not where it shows.
- **A feature**: build what the approved issue says. When the code shows the
  agreement is wrong or incomplete, stop and ask on the issue.
- Keep to one thing. A second problem you notice is a second issue.
- Your change may drift into a stricter lane: a new column, a new dependency, a
  price rule. That is step 1 again, before you write that part.

Done when the test is green, and goes red again with your change taken out.

## 4. Prove it

1. `npm run contribution:check` at the repository root. If it names a stricter
   lane than step 1 did, go back to step 1.
2. Every check in the table under "Your pull request" in `CONTRIBUTING.md`, for
   each package you changed. While working, run one file with
   `npx vitest --run <file>`; before sending, the whole suite (cod-server's is
   long: let it finish).
3. For anything visible, open it (`npm run setup`) in English and in Arabic, and
   at phone width.
4. Follow the `wocart-review` skill (`../wocart-review/SKILL.md`) on your own
   diff, and fix what it finds.

Done when every command has passed in this session. Report one that failed or
that you could not run, with its output; never tick its box.

## 5. Hand over

Write the pull request from `.github/PULL_REQUEST_TEMPLATE.md`: the reason
first, `Closes #N`, and the tests you really ran. Commit messages follow
Conventional Commits.

Show the contributor the diff's summary and the description. They answer for
this code, so point out what deserves their own reading. Push and open the pull
request only when they say so.
