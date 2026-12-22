# Contributing to Wocart

Thanks for helping. Wocart is an open-source cash-on-delivery store platform
for Algeria, running on Cloudflare (Workers, D1, R2, KV). Real merchants run
their business on it, and every update reaches their live stores. That is why
some changes are agreed before they are written.

Issues and pull requests are in English. In Discussions, Arabic and French are
welcome too.

## The three lanes

Find your lane before you write code. When a change fits two lanes, the
stricter one counts.

### 🟢 Green: open a pull request

A bug fix with a test, a translation, documentation, a missing test, or a small
improvement to something that already exists.

### 🟡 Yellow: an approved issue first

Something new: a feature, a dashboard page, an API endpoint, an MCP tool, a
carrier.

1. Open a [feature request](https://github.com/bighadj22/Wocart/issues/new/choose).
2. Wait for a maintainer to add the `approved` label.
3. Write it, and put `Closes #N` in the pull request.

### 🔴 Red: a discussion first

Changes that are hard to undo once stores run them:

- **Database**: any migration or schema change, even one new column.
- **Order and shipment lifecycle**: statuses, stages, carrier updates.
- **Money**: prices, offers, coupons, delivery fees, costs, driver payments.
- **Sign-in and permissions**: sessions, roles, scopes, MCP access.
- **Public contracts**: the store API, business events, webhooks, the
  extension package.
- **New dependencies** in any package that ships.
- **The checks themselves**: CI workflows and the contribution check.

1. Start a [discussion in Ideas](https://github.com/bighadj22/Wocart/discussions/new?category=ideas).
2. A maintainer decides. A yes becomes an issue labelled `approved`, which says
   what was agreed.
3. Write what was agreed, and put `Closes #N` in the pull request.

**Fixing a bug in a red area** needs no discussion: open a bug report, and
write the fix once it is labelled `approved`.

A pull request that skips its lane does not pass the check, however good the
code is. Ask first, so your work is not lost.

### Could it be an extension?

An extension adds pages, API routes, MCP tools, permissions and its own storage
to a store, without a change to this repository and without waiting for us.
Read [Extensions](https://docs.wocart.store/extensions) before proposing a
feature: if only some stores need it, an extension is usually the answer.

## Get it running

You need Node 24 (see `.nvmrc`). Fork the repository, then:

```sh
git clone https://github.com/<you>/Wocart.git && cd Wocart
git remote add upstream https://github.com/bighadj22/Wocart.git
git fetch upstream && git switch -c fix/what-it-fixes upstream/main
npm run setup
```

`npm run setup` installs everything, creates a local store, starts the API and
the dashboard, and prints the sign-in. `npm run store:stop` stops them. To set
each part up by hand, follow
[Local setup](https://docs.wocart.store/self-hosting/local).

| Folder | What it is |
| --- | --- |
| `cod-server/` | The API: Hono on Workers, D1 through Drizzle |
| `cod-client-astro/` | The merchant dashboard: Astro with React islands |
| `cod-shared/` | Schema, queries, permission scopes and error codes, shared by source |
| `cod-astro/theme-00/` | The reference storefront theme, built on the `@wocart/*` SDKs from npm |
| `wocart-extension/` | `@wocart/extension`, the contract extensions build on |
| `cod-docs/` | The developer site, [docs.wocart.store](https://docs.wocart.store) |

[AGENTS.md](./AGENTS.md) is the full rulebook, for people and for AI agents:
the boundaries between packages, the domain rules and the known traps. Read the
parts about what you are changing.

## Your pull request

1. **One thing.** Under about 500 changed lines when you can. Leave out
   refactors and formatting the change does not need.
2. **A test that fails without your change.**
3. **Every text in Arabic, French and English**, with right-to-left working.
4. **No secrets and no real customer data**, in code, tests or screenshots.
5. **Run the checks:**

   ```sh
   npm run contribution:check     # your lane, and your migrations
   ```

   | You changed | Run |
   | --- | --- |
   | `cod-server`, `cod-client-astro` | `npm run typecheck && npm test` in that folder |
   | `cod-shared` | `npm run typecheck && npm test` at the root |
   | `cod-astro/theme-00` | `npm ci && npm test && npx astro check` |
   | `wocart-extension` | `npm ci && npm run typecheck && npm test` |
   | `cod-docs` | `npm ci && npm run typecheck && npm run check:i18n` |

6. **Commit messages** follow
   [Conventional Commits](https://www.conventionalcommits.org):
   `feat(orders): …`, `fix(shipping): …`, `docs: …`.
7. **Fill in the template**, with screenshots for anything visible.

## Working with an AI agent

AI agents are welcome, and the same rules apply. You answer for the code you
send: read it, run it, and be able to explain it.

This repository has three skills in `.agents/skills/`. They are plain Markdown,
so any agent can follow them. If yours does not find them by itself, tell it to
read the file:

| Skill | Use it to |
| --- | --- |
| [`wocart-contribute`](./.agents/skills/wocart-contribute/SKILL.md) | Make a change, from choosing the lane to the pull request |
| [`wocart-propose`](./.agents/skills/wocart-propose/SKILL.md) | Write a feature request or a discussion |
| [`wocart-review`](./.agents/skills/wocart-review/SKILL.md) | Review a change before you send it |

## What you can expect from us

- A first answer within 7 days on an issue, a discussion or a pull request. If
  we miss it, leave a comment to remind us.
- A reason whenever we decline or close something.
- The maintainer, [@bighadj22](https://github.com/bighadj22), approves issues
  and merges.

A pull request that waits 30 days for its author may be closed. You can reopen
it when you are back.

## Help and security

- Questions: [Discussions](https://github.com/bighadj22/Wocart/discussions).
- Bugs: [open an issue](https://github.com/bighadj22/Wocart/issues/new/choose).
- Security problems: report them privately, as [SECURITY.md](./SECURITY.md)
  explains.

By contributing, you agree your work is licensed under the
[Apache License 2.0](./LICENSE).
