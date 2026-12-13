<p align="center">
  <img src="imgs/wocart_readme_banner.webp" alt="Wocart — open-source cash-on-delivery commerce for Algeria" width="100%">
</p>

# Wocart

**The open-source, cash-on-delivery commerce platform for Algeria.**

Wocart was formerly called CodFlow. The repository, packages, environment
variables and live domains still carry the old name where renaming would
break existing stores.

[![Telegram](https://img.shields.io/badge/Telegram-Join%20our%20group-2AABEE?style=for-the-badge&logo=telegram&logoColor=white)](https://t.me/codflow_dz)
[![Facebook](https://img.shields.io/badge/Facebook-Follow%20us-1877F2?style=for-the-badge&logo=facebook&logoColor=white)](https://www.facebook.com/wocartdz/)
[![Instagram](https://img.shields.io/badge/Instagram-Follow%20us-E4405F?style=for-the-badge&logo=instagram&logoColor=white)](https://www.instagram.com/wocart_dz/)

Run a whole store on your own Cloudflare account: storefront, merchant
dashboard and API on Workers, D1, R2 and KV (the storefront and the dashboard
can run on Vercel instead), with no transaction fees. Ship to
Algeria's carriers or your own drivers, and send Meta the orders that were
really delivered.

**Documentation: [docs.wocart.store](https://docs.wocart.store)**

> [!TIP]
> **Rather not set it up yourself?** [Wocart Cloud](https://cloud.wocart.store)
> deploys the same stores to your own Cloudflare account in a few clicks, with a
> visual editor for their themes.
>
> [![Wocart Cloud](https://img.shields.io/badge/Wocart%20Cloud-Deploy%20a%20store-6D28D9?style=for-the-badge&logo=cloudflare&logoColor=white)](https://cloud.wocart.store)

---

## What is in the box

**Storefront** (`cod-astro/theme-00`, built on the published
[`@wocart/storefront`](https://www.npmjs.com/package/@wocart/storefront) and
[`@wocart/theme`](https://www.npmjs.com/package/@wocart/theme) SDKs)

- One-page cash-on-delivery order form, home delivery or carrier stop desk,
  with live shipping prices
- Arabic (right-to-left), French and English
- Landing pages, collections, offers (gifts, free shipping, quantity pricing)
  and coupons
- An optional shopping cart, off by default
- Reviews from verified orders, with photos and a voice note
- Legal pages (terms, privacy, refunds, shipping), pre-written and editable
- Optional WhatsApp phone verification ([DZVerify](https://dzverify.com)) and
  Cloudflare Turnstile bot protection

**Merchant dashboard** (`cod-client-astro`)

- Orders as work queues, from confirmation to delivery and returns
- Products with variants, stock and low-stock alerts
- Customers, groups and tags; abandoned checkouts
- Team roles with fine-grained permissions, and API keys
- Apps: Meta, Microsoft Clarity, PostHog, DZVerify, Turnstile, Sendili
  email, WhatsApp button, Telegram and Reviews

**Delivery**

- Five carrier platforms behind one contract: Yalidine (and Guepex),
  ZR Express, NOEST, the EcoTrack platform and E-com Delivery
- Your own drivers, with per-wilaya pay and cash settlement
- Signed webhooks from Yalidine and ZR Express, and from E-com Delivery once
  its webhook is on; NOEST, Guepex, the EcoTrack platform and E-com Delivery
  are synced every five minutes

**Growth and integration**

- Meta Pixel and Conversions API, with the conversion you choose: `Lead` or
  `Purchase` at order, at confirmation or at delivery
- Microsoft Clarity and PostHog on the storefront: recordings, heatmaps and
  the product-to-order funnel, loaded after the page
- Signed, retried webhooks for every order and delivery event
- A documented REST API (OpenAPI) and an MCP server for AI agents

## Get started

Wocart on your machine, with its API, dashboard and a store, in one command
from a clone:

```sh
npm run setup
```

It installs everything, creates a local store, starts the API and the
dashboard in the background, points every theme in `cod-astro/` at the
store, and prints the dashboard's address and sign-in. The store starts with
Studio, the theme editor: **Design** in the dashboard edits the theme you run
with `npm run dev`. The store's files and
sign-in stay outside the checkout, in `~/.wocart/stores/`, readable by you
alone. `npm run store:stop` and `npm run store:start` stop and restart it.

| I want to… | Read |
| :--- | :--- |
| Run it on my machine | [Local setup](https://docs.wocart.store/self-hosting/local) |
| Put it in production | [Deploy](https://docs.wocart.store/self-hosting/deploy) |
| Set every variable and binding | [Configuration](https://docs.wocart.store/self-hosting/configuration) |
| Choose where images are stored | [Media](https://docs.wocart.store/self-hosting/media) |
| Upgrade a running store | [Upgrading](https://docs.wocart.store/self-hosting/upgrading) |
| Know what is not done yet | [Limitations](https://docs.wocart.store/self-hosting/limitations) |
| Understand how it fits together | [Architecture](https://docs.wocart.store/architecture) |
| Build a theme | [Theme SDK](https://docs.wocart.store/sdk/theme) |
| Add code or Studio to a store | [Extend your store](https://docs.wocart.store/extensions) |
| Build a storefront | [Storefront SDK](https://docs.wocart.store/sdk/storefront) |
| Call the API | [API reference](https://docs.wocart.store/api) |

Features, one page each:
[shopping cart](https://docs.wocart.store/features/cart) ·
[order form](https://docs.wocart.store/features/order-form) ·
[phone verification](https://docs.wocart.store/features/phone-verification) ·
[bot protection](https://docs.wocart.store/features/bot-protection) ·
[Meta](https://docs.wocart.store/features/meta) ·
[legal pages](https://docs.wocart.store/features/legal-pages) ·
[email](https://docs.wocart.store/features/email)

## npm packages

Build your own storefront or theme on the same SDKs Theme-00 uses.

| Package | What it is |
| :--- | :--- |
| [![@wocart/storefront](https://img.shields.io/npm/v/@wocart/storefront?label=%40wocart%2Fstorefront&color=6D28D9)](https://www.npmjs.com/package/@wocart/storefront) | The storefront SDK: typed catalog reads, basket, checkout, phone verification and order tracking, with Astro adapters |
| [![@wocart/theme](https://img.shields.io/npm/v/@wocart/theme?label=%40wocart%2Ftheme&color=6D28D9)](https://www.npmjs.com/package/@wocart/theme) | The theme contract: component definitions, JSON page documents, and a reference Astro renderer |
| [![create-wocart-theme](https://img.shields.io/npm/v/create-wocart-theme?label=create-wocart-theme&color=6D28D9)](https://www.npmjs.com/package/create-wocart-theme) | Starts a new project: Wocart, with your theme in place of Theme-00 |
| [![@wocart/extension](https://img.shields.io/npm/v/@wocart/extension?label=%40wocart%2Fextension&color=6D28D9)](https://www.npmjs.com/package/@wocart/extension) | The extension contract (experimental): server routes, dashboard pages and permissions built into a store |
| [![@wocart/studio](https://img.shields.io/npm/v/@wocart/studio?label=%40wocart%2Fstudio&color=6D28D9)](https://www.npmjs.com/package/@wocart/studio) | Studio, the theme editor, as an extension: free to use, published compiled (not open source) |

```sh
npm create wocart-theme@latest my-shop
cd my-shop
npm run setup
```

## Repository

| Folder | What it is |
| :--- | :--- |
| `cod-server/` | The API: Hono on Cloudflare Workers, D1 through Drizzle |
| `cod-client-astro/` | The merchant dashboard (Astro), on Cloudflare or Vercel |
| `cod-shared/` | Schema, queries, permissions and error codes shared by both |
| `cod-astro/theme-00/` | The reference storefront theme |
| `cod-docs/` | The documentation site, in English, French and Arabic |
| `wocart-extension/` | The source of `@wocart/extension`, with an example extension |

```sh
npm ci                      # every workspace, from the repo root
npm run typecheck && npm test   # cod-server, then the dashboard
(cd cod-astro/theme-00 && npm ci && npm test)   # the theme, on the npm SDKs
```

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](./CONTRIBUTING.md) first;
[AGENTS.md](./AGENTS.md) holds the repository's rules for coding agents. Keep
credentials out of commits, and every claim in this README true to the code.

Security issues: see [SECURITY.md](./SECURITY.md). Release notes:
[CHANGELOG.md](./CHANGELOG.md).

## License

[Apache License 2.0](./LICENSE). See also [NOTICE](./NOTICE).

Repository: [github.com/bighadj22/Wocart](https://github.com/bighadj22/Wocart)
