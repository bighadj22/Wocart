# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Extensions, a complete first version** (migration 0106, additive: two
  tables). The contract `@wocart/extension` is 1.0: from here a minor version
  only adds. An extension can now declare **settings** (the dashboard builds the
  form), handle the store's **events**, run **scheduled jobs**, put **boxes** in
  the home, order, product and customer pages, and show **blocks on the
  storefront** that it describes and the theme draws, with forms that may ask
  proof of an order. It reads products, customers, reviews and parcels through
  scopes, many at once with `getMany`. New: `/store/extension-blocks`, the
  settings, keys, jobs and on/off switch of each extension under
  **Apps → Extensions**, and three whole examples in
  `wocart-extension/examples` (loyalty points, orders in Google Sheets, a size
  guide).
- **An extension is off until an admin turns it on**, agreeing to exactly what
  it asks for; a new version that asks for more is off until they agree again.
  One verified by Wocart is on by itself. **When you update:** turn on each
  extension of your own under Apps → Extensions, and run
  `npm run extensions -- trust <package>` for one that asks for the whole store
  database.
- **A broken extension stays its own problem.** Handlers, jobs and blocks run
  apart from orders and pages, each with a time limit and a budget of database
  trips and outside calls; one that keeps failing is stopped and says so. An
  extension's routes no longer receive what signs a member in.
- **Online payments, with Chargily first** (migration 0105, additive: three
  tables, and columns whose default is what is true today). A new App,
  Chargily: the store pastes its secret key, chooses who pays the fee, and
  shoppers may then pay the whole order, delivery included, by Edahabia or CIB
  card. There is no webhook to set up in Chargily. An order paid online is made
  only once the server has read it as paid; until then its products are held,
  and nobody can call or ship it. A payment that fails can be tried again or
  turned into cash on delivery, and one that runs out gives its stock back and
  stays in Abandoned orders. Every order says "Cash on delivery" or "Chargily",
  in the list, its filter, its page and the exported file. The courier collects
  only what is left to pay, and the money pages never count it twice. Payments
  with a test key are marked, and never counted as money. A refund is made in
  Chargily and recorded on the order. New: `/api/apps/chargily`,
  `POST /api/orders/{id}/payments/{paymentId}/refunds`,
  `/store/payments/{orderId}`, `payments` in `/store/config`, `payment` on
  orders and in order events, the events `order.paid` and `order.refunded`, and
  the permissions `chargily:read`, `chargily:manage` and `orders:refund`.
- **Who paid an order online.** The name, email and phone the shopper gave
  Chargily are on the order's Payment card, as "Paid by". The customer's own
  name and phone never change; an order without an email takes the payer's.
- **Online payments only, when the merchant wants it.** Settings, How shoppers
  pay, has a switch: Accept cash on delivery, on by default. Off, the order
  form offers online payment only and the server refuses a shopper's cash
  order; members still make one by hand. It can go off only while a payment App
  is on and the store's theme can show it, and the last payment App cannot be
  turned off until cash is back. New: `GET` and
  `PUT /api/stores/me/payment-choice`, and `cashOnDelivery` in `/store/config`.
- **Paying online in themes.** Theme-00 offers the choice in its order forms and
  has a `/payment` page for a payment that did not go through. It is on
  `@wocart/storefront` 4.10.0 and `@wocart/theme` 4.6.0. A theme on an older
  version keeps working, with cash on delivery only.
- **Winning back abandoned orders** (migration 0102, additive: five nullable
  columns and two indexes). The page is now a work list: who to contact, who
  was contacted, who was won back and who is not interested, each counted. A
  member calls or writes on WhatsApp with a message ready in the store's
  language, and the attempt is noted with who made it and when; they keep a
  note, give the shopper to a member who may follow up, and make the order in
  one press: its form opens filled in, at today's names and prices, saying what
  is no longer sold. That order closes the checkout in the same write, keeps
  the ad the shopper came from, and can be made only once. The page says what
  was won back in 30 days. New: `PATCH /api/abandoned-orders/{id}`,
  `POST /api/abandoned-orders/{id}/contacts`,
  `GET /api/abandoned-orders/members`, and `abandonedOrderId` on
  `POST /api/orders`.
- **A search bar that answers as you type.** It finds orders (by number,
  tracking number, name or phone, typed with spaces or +213 too), customers,
  products (by a variant's SKU too), and the dashboard's own pages and
  settings. The arrows and Enter open a result, and "See all that match" opens
  the list, searched the same way. A member finds only what they may read. On
  a phone it is one press away in the top bar. New: `GET /api/search`.
- **Lists saved as Excel files.** Orders, customers and stock have an Export
  button: it saves every row the list leaves with its search and filters, not
  only the page shown, as an `.xlsx` file that Excel, Google Sheets and Numbers
  open. Phones keep their first 0, amounts can be summed and dates sorted, and
  the titles are in the reader's language. The orders' file says what each
  order sold and when it was delivered, and its second sheet has a line for
  each product. Only a member who sees every order can export them, and who
  exported orders or customers, and how many, is in the activity log. New:
  `GET /api/orders/export` and `GET /api/customers/export` (200 rows a page),
  and `price` on each stock row.
- **Stock counted in the list.** The Stock page shows each product's picture
  and lets quantities be typed over in the list, on as many rows and pages as
  needed, then saved together; Enter goes to the next row and Escape takes a
  number back. A quantity is written only over the one that was shown: when an
  order took some meanwhile, nothing is overwritten and the page shows the
  stock now, to be checked and saved again. Leaving with quantities not saved
  asks first. Each count is in the product's stock history, as a new kind of
  movement, `COUNT`, and in the activity log. The list is searched, ordered
  and paged by the server, its tab, search and order stay in its address, and a
  low stock alert now opens it on the product. Members who may not change stock
  no longer see the button for it. New: `GET /api/stock`,
  `GET /api/stock/export` and `POST /api/stock/counts`.
- **Home says what to do and what came in.** It opens on what waits today:
  deliveries that need the merchant, customers to call back now, orders to
  call, prepare and ship, items out of stock or running low, abandoned orders
  to follow up and reviews to approve, each one press from its list and only
  for who may open it. Under the orders, a member who may read the store's
  money sees the cash of the parcels delivered and the parcels returned over
  the last 7, 30 or 90 days, against the days before, and where that cash went:
  products, delivery and returns, ads, other costs. Each amount counts on the
  day it happened. It is not called a profit: what has no price is named, never
  counted at zero, and the team's pay is not in it. Each part of the page loads
  on its own, so one that cannot be read no longer hides the others. New:
  `GET /api/analytics/money` (`finance:read`) and `GET /api/analytics/to-do`.
- **Home drawn, not only counted.** The figures of the chosen 7, 30 or 90 days
  are coloured tiles, each with a small graph and what it was in the days
  before. Under them: a gauge of how many parcels end delivered; the days as
  bars, read with the pointer or the arrow keys, for the order value, the
  orders or the cash that came in, week by week over 90 days; the hours of the
  week orders come in; what the cash went to, measured against it; and the
  orders as a ring, each step opening its list. The graphs follow the
  dashboard's colours, light and dark, and hold still for who asks for less
  motion. `GET /api/analytics/order-activity` adds `byTime` (orders by weekday
  and four-hour span, store time) and `GET /api/analytics/money` adds `days`
  (cash, parcels delivered and returned, day by day). No migration.
- **Delivery results and Costs, drawn like Home.** Delivery results opens on
  four tiles (parcels sent, delivered, returned or coming back, days to
  deliver) beside the days before, a gauge of the delivery success, and the
  parcels by the day or week they were sent, each bar made of what became of
  them; all of it follows the chosen carrier and wilaya. Costs compares the
  month with the same days of the month before, draws it day by day, in all or
  one part, and month by month over six months, and ranks what the money goes
  to. Nothing is compared while a cost is left out for want of an exchange
  rate. The days add up to the totals to the dinar and to the parcel. New:
  `GET /api/analytics/deliveries/days` and `GET /api/finance/costs/months`;
  `GET /api/finance/costs/summary` adds `days`, and each cost's `category`. No
  migration.
- **Delivery results: which carrier does best, and where.** A new page under
  Delivery takes the parcels sent in the last 30, 90 or 180 days and shows what
  became of them, by carrier or driver and by wilaya: how many were sent,
  delivered and returned, the share delivered, and how many days they took.
  Pressing a wilaya shows how each carrier does there; pressing a carrier shows
  how it does in each wilaya. A share is shown from five parcels that ended, so
  one lucky parcel is never called 100%. Home's gauge opens it. It
  is for members with `delivery:read`. New: `GET /api/analytics/deliveries`.
- **An activity log of the whole store** (migration 0104: one index). Admins
  have a new page, Activity: who did what, to which order, product or member,
  what it changed (the old and new price, the status, the member an order was
  given to) and when, by day, newest first. It is searched by an order number
  or a name and narrowed to a member, a part of the store or a period, and it
  opens what was touched. What was done at once, such as the permissions of one
  save, is one line, and what an AI agent did is marked. A member's own page
  shows the same log for them alone. Now recorded too: carriers and delivery
  prices, coupons, offers, categories, variants, translations, store settings,
  Apps, who an order was given to, driver settlements, new API keys and what a
  member does on a parcel, never a key or what was typed into an App.
  `GET /api/activity-logs` takes `area`, `search`, `from`, `to` and `before`,
  and answers `next` and each row's `entityExists`.
- **WhatsApp on orders and customers.** Beside the phone number, one press opens
  the chat with a message ready, which the member can change before sending. On
  an order it follows where the order stands: asking to confirm it, saying it
  is being prepared or on its way and what to pay, asking when to deliver a
  parcel that is stuck, or thanking the customer. It is written in the language
  the customer ordered in, else the store's. A number that is no mobile offers
  the call only.
- **A customer list that searches the whole store** (migration 0103: one index).
  The server now searches, filters, orders and pages it, newest customers
  first; the dashboard used to download every customer. It filters by wilaya,
  group and tag, shows each customer's return rate, and marks those who often
  return: at least two parcels back, and at least half of their finished ones.
  The mark is also on the customer's page and on their orders. A phone is found
  with spaces or +213, the second number too. `GET /api/customers` answers
  `total` and each customer's `deliveryRecord`, and takes `risky`, `sort` and
  `direction`; so does the `listCustomers` MCP tool.
- **More to be told of, in the bell and on members' devices** (no migration):
  failed deliveries, returned parcels, new reviews, low stock and abandoned
  orders, each with its own switch and sound. Each is told only to those whose
  permissions let them read it, so a member who manages the products now has the
  bell too. A device turned on before keeps telling what was chosen on it; a new
  one starts with all but abandoned orders. The bell lists the latest 30.
  `GET /api/push/recent` takes `types`, and lists the three older kinds without
  it.
- **Two Business Events**: `stock.low`, when an order takes a product or a
  variant to its low stock level or to none, and `checkout.abandoned`, when a
  shopper left the checkout and has not ordered since. Webhooks and the Telegram
  App can receive them. A webhook that receives every event gets them too:
  `checkout.abandoned` is the first about no order, so its `orderId` is `null`
  and its `data` holds the checkout alone.
- **Photos for the team** (no migration). Every member adds, changes or removes
  their own photo from their profile, whatever their permissions; an admin does
  it for anyone, and can also choose an image of the Media library. The store
  makes each photo itself: a 512 px square WebP, without the place it was taken
  or anything else a phone writes in the file. Photos are kept apart from the
  Media library's list, and a replaced one is deleted. They show in the top
  bar, on the Team pages, on orders (the list, its filter, the order and the
  window that assigns it), and in the confirmation team, its results and its
  pay; a member without one keeps their initial. New endpoints:
  `PUT` and `DELETE /api/profile/photo`, `PUT` and `DELETE
  /api/users/{id}/photo`, `PUT /api/users/{id}/photo/library` and
  `GET /api/team/photos`.
- **The profile is in sections**, like Settings: account, notifications,
  password and appearance, one at a time, from a menu beside them on a computer
  and above them on a phone. The open section of either page is in its address
  (`/profile?section=password`), so a reload or a link opens the same one;
  older links still work.
- **The team list sorts on phones too**, by one choice, and everywhere by when a
  member joined and by how many permissions they have. Names follow the
  dashboard language's own order.
- **A notification bell in the dashboard.** On every page it counts and lists
  what concerns the member (new orders, orders given to them, customers to call
  back), read from the event log, with or without notifications turned on. A new
  one makes a short sound, once however many tabs are open, and never together
  with the system's own. Each kind has its sound, which the member changes in
  their profile, in each browser: one of four, a file of their own, or none. It
  also shows for a few seconds at the top corner of the page, and to a person
  using the dashboard on a computer the system does not show it a second time;
  phones and Safari show and ring each one themselves. A test shows in all of them. Menus near the edge of a phone's screen no longer open
  a few pixels past it.
- **Notifications on each member's own phone or computer** (migration 0101,
  additive: two tables, their indexes and a trigger). A member turns them on
  from their profile, chooses among new orders, orders given to them and
  customers to call back, and sends a test. They arrive with the dashboard
  closed, in the member's language, and show the order's number and total,
  never the customer. Each device is a consumer of the store's event log, so
  deliveries are retried and never doubled. The store makes its own sending
  key on first use and encrypts every message itself (RFC 8030, 8291 and
  8292): no setup, no third-party account and no new dependency. On iPhone and
  iPad the dashboard is first added to the Home Screen, which it now supports.
- **The Media library** (migration 0100, additive: a table, two nullable
  columns and two indexes). One page lists the store's images, and product
  pictures, category images, the logo and the share image can be chosen from
  it instead of uploaded again. Images are filed in the merchant's own
  folders, named, searched by name, and each shows where it is used. A
  folder is a row, never part of an image's key, so moving or renaming
  changes no address; deleting a folder keeps its images. An image filed in
  a folder is deleted only by the merchant, and one still in use is never
  deleted.
- **E-com Delivery, a fifth carrier platform** (`ecom_delivery`, E-com's API
  v2 with its KEY and Token). Home and stop-desk parcels are created in
  batches of up to 100, edited while in preparation, confirmed, deleted
  before confirmation, and printed as E-com's 10x10 PDF label; places,
  prices (service and packaging fees included) and all its stop desks are
  read at connection. Accounts that manage a stock are refused. Updates are
  pulled by the five-minute sync; the optional webhook (E-com allows one per
  account) is turned on from the company's credentials page, signed with a
  secret the server keeps, and replaces a subscription that points elsewhere
  only after the merchant agrees. Guide:
  https://docs.wocart.store/carrier-webhooks.
- **An order's page knows more** (migration 0097, an index, additive): each
  line's picture, the customer's orders delivered and returned with their
  tags, how deliveries to the commune went over 180 days (once five parcels
  finished), and, with `finance:read`, the order's margin by the Ads
  report's rules (unknown, never zero, when a cost is missing). The customer
  page reads the same record.
- **Microsoft Clarity and PostHog Apps** (migration 0098, two nullable
  columns on `stores`, additive). Each puts its tool on every storefront
  page while it is on: recordings and heatmaps (Clarity), product funnel
  events and recordings (PostHog). The merchant pastes an id, a key or the
  vendor's install code; PostHog's region is chosen or read from the
  snippet, never assumed, and its recordings, share recorded, typed text and
  clicks are the merchant's switches. `/store/config` serves them as `tags`;
  themes on `@wocart/storefront` 4.9.0 load them after the page has loaded,
  with no change to the theme. Events carry products, prices and the order's
  value, never a shopper's name, phone or address; PostHog's recordings show
  what shoppers type unless the merchant hides it (Clarity always hides it).
  Meta is unchanged.
  Guide: https://docs.wocart.store/features/storefront-tags.

- **`npm run setup`**: from a clone, one command installs Wocart and every
  theme in `cod-astro/`, creates a local store, starts its API and dashboard
  in the background, publishes Arabic, French and English, points each
  theme's `.dev.vars` at it, and prints the dashboard's sign-in.
  `npm run store:start`, `store:stop` and `store:status` run it. The store's
  files and sign-in stay in `~/.wocart/stores/`, readable by the developer
  alone. `create-wocart-theme` 0.12.0 makes a project of Wocart with the new
  theme in `cod-astro/`, ready for it.

- **Extension slots (experimental: the API may change in any release).** A
  store's build can add its own code without forking: routes under
  `/api/ext/<key>/`, MCP tools, permissions `<key>:<action>` on the Team page,
  and dashboard pages under `/ext/<key>/` with a sidebar link. A page is a
  React screen inside the dashboard's frame or on the whole screen; the build
  makes the page around it, with sign-in, the page's permission and the
  screen's own styles. A screen builds on the dashboard's own components,
  messages and text rules (`wocart:dashboard/ui`), so it looks and reads like
  the rest of the dashboard in every language. Each extension
  carries a passport (name, version, publisher, the platform versions it works
  with, its permissions) that the build checks, refusing a field the platform
  does not know; a refused extension stops the build or the server's start,
  never a request. Every route and tool requires
  a permission and sits behind sign-in. The server lists what is built in at
  `GET /api/extensions`, and the Apps page shows it under **Built into this
  store**. With no extension (the default), nothing changes.

- **Extensions for everyone (experimental)** (migrations 0094 and 0095,
  both additive; guide: https://docs.wocart.store/extensions).
  - `@wocart/extension` (on npm; its source in `wocart-extension/`) is the
    contract an extension builds on: its passport, framework-free server
    routes and their `ctx`, dashboard pages and links, and `checkPassport`,
    `checkRoutes` and `checkDashboard` for an author's own tests.
  - An extension keeps its own data in the store's database, in collections
    with declared indexes, bound to its key (0094). It reads and changes
    store data only through the platform's permissions it declares, never
    team, sign-in or key permissions. A member calling it never gets more
    than they hold. Its changes record their events with its key (0095).
    Outside hosts, secrets (`EXT_<KEY>__<NAME>`) and the Media Library are
    reached only when declared.
  - `npm run extensions -- add | check | list | remove` keeps a store's
    extensions in the ignored `extensions/` folder. A refused `add` changes
    nothing; both deploys run `check` first. The Apps page shows what each
    extension reaches, personal data marked.
  - Removing an extension keeps its data.
  - Studio, the theme editor, is `@wocart/studio` on npm: free to use,
    published compiled. `npm run extensions -- defaults` adds it to a new
    store once; `npx @wocart/studio keys` makes its preview key pair.
    `npm run setup` does both, gives each theme the public key and sets the
    store's address to `localhost:4321`.
  - The Apps page shows Apps and Extensions as two tabs, and each extension
    has its own page: its permissions, what it reaches and its secrets. An
    extension installed from the npm registry under a listed publisher's
    scope (today only `@wocart`) shows **Verified**; a passport's publisher,
    a folder or a tarball never makes one verified.
  - An extension's MCP tools each run one of its own JSON routes, with the
    agent's input as the body and none of the agent's headers, cookies or
    tokens (migration 0096, additive). A verified extension's tools reach
    agents until an admin turns them off; any other extension's only once
    an admin consents to that exact list of tools. Every call is audited.

- **AI agents set up a whole store over MCP.** New tools for product
  photos and their alt text, store images (logo, sharing picture),
  collections, translations of a product, category, collection, offer, menu
  item or the store, menus, store pages and the legal profile, and the
  store's settings (admins). A refusal no longer carries database text: it
  says what was wrong, that nothing was saved, and how to go on, naming the
  clashing offer or coupon when there is one. A page or legal profile save
  keeps every field it leaves out.

- **Meta ads reporting** (migrations 0089, 0090 and 0092; guide:
  https://docs.wocart.store/features/meta-ads). Wocart reads what the
  merchant's Meta ads spent and what Meta counted, and sets it beside the real
  orders each ad's click brought, followed to delivery or return. It only
  reads: it never changes a campaign, a budget or an ad.
  - **Apps → Meta → Ads reporting**: paste a Meta token (a system user's
    never expires), follow the ad accounts to report on, and copy the URL
    parameters that tie an order to its ad. Only followed accounts are read
    and counted; an unfollowed account keeps the days already read. The
    hourly cron reads each followed account within Meta's rate limits, and
    **Sync now** reads one at once.
  - **Ads** (`finance:read`): spend in dinars, orders, confirmed, delivered,
    returned, cost per delivered order, ROAS (cash collected on delivered
    orders ÷ spend) and what is left after ads, by campaign, ad set and ad,
    by wilaya, by placement, by video and image (Meta's split), and by
    product with its break-even cost per order. One summary card shows where
    the period's orders are now, and **Check against Meta** sets each ad
    account's spend in its own currency, the purchases Wocart sent and the
    purchases Meta counted side by side, with why they differ.
  - **Real cost per ad account** (0090): spend counts at what one top-up
    really cost the merchant's card (for example 1,000 DA charged by Meta =
    6.69 € × 280 DA), from the day the merchant chooses; without it, the
    exchange rate set on the Costs page, and never a guessed rate. Dinars
    show to the centime on the Ads page.
  - API: `/api/marketing/meta/connections`, `/api/marketing/meta/accounts`
    (`meta:read`, `meta:manage`), `GET /api/marketing/report` and the real
    costs (`finance:read`, `finance:manage`). The MCP tool `getAdsReport`
    gives an AI agent the same report, read-only.
- **Repeat orders.** An open order whose customer (the same phone) placed
  another open order within 24 hours is marked in the orders list
  (`samePhone=true`), and the order page lists the phone's other orders. A
  repeat of the same product within 24 hours sends Meta no checkout
  Purchase, from the server or the browser; `metaHeldBack=true` lists those
  orders. Purchases reported at confirmation or delivery are always sent.
- **Change what the customer ordered before it ships**
  (`POST /api/orders/{id}/lines/quote`, `PUT /api/orders/{id}/lines`,
  `orders:update`): swap a variant, change a quantity, drop or add a product.
  An untouched line keeps its price, a changed product is priced again by
  today's quantity offer, a coupon share never grows, and stock moves by the
  difference, all in one write. Only before the handoff, never on a
  cancelled order; the activity log names what changed.
- **Duplicate a product** (`POST /api/products/{id}/duplicate`,
  `products:manage`): a draft copy with stock 0, its own handle and SKUs,
  its options, variants, images, collections and translations; reviews,
  offers and order history stay with the original.
- The dashboard's browser tab shows the store's name and logo.
- **A theme's own local store** (`cd cod-server && npm run store:theme --
  setup --state <dir>`): its own database, a seeded admin, the API and the
  dashboard on free ports, and its secrets in files only the developer can
  read. `npm run store:setup` in a theme made with `create-wocart-theme`
  0.11.0 calls it. The skills deploy "a theme of your own" in place of
  Theme-00.

### Security

- Signing out, or turning a team member off, ends the session at once: the
  dashboard's five-minute session cookie cache is gone. The merchant's API
  key never reaches a cookie, and a member who is turned off gets no token.
- Sign-in answers only requests the dashboard forwarded, each one signed
  with `AUTH_FORWARD_SECRET`; anything else gets 403. Its rate limits count
  each visitor's own address, for every Worker instance together, in the
  database (migration 0093). They used to be counted per instance.
- An AI agent's access follows its member as they stand now: every MCP
  request reads the member, so one turned off or removed gets no tools, and
  a permission taken away is gone from their agent at once, not after the
  connection's 30 days. An agent does only what its grant holds, an admin's
  included, and an empty grant is refused.

### Fixed

- **An order made by hand for more than the stock holds** answered "An
  unexpected error occurred". It is now refused naming each product and what is
  left (422 `INSUFFICIENT_STOCK`, `context.shortfalls`), before a customer is
  created for it; the form shows it on the line, and again while the quantity
  is typed. The AI agents' tool says the same.
- **"Recovered" counted ordinary orders.** Every storefront order closes the
  checkout it came from, and all of them were counted as won back. Only a
  checkout that was abandoned first counts now, and `GET
  /api/abandoned-orders/stats` answers a count per view and what the last 30
  days won back.
- **Lists that stopped at the first 100.** Adding a customer to a group or a
  tag, the products of an offer, a new order or a new landing page, the ready
  orders given to a driver and the abandoned orders page now search the whole
  store and read on. An offer or a protection rule names its products wherever
  they are in the catalog; before, editing an offer on a product past the first
  100 lost it. More than 100 orders can be given to a driver at once: if a part
  cannot be sent, its orders are listed with the reason. New on
  `GET /api/customers`: `exceptGroupId` and `exceptTagId`.
- Searching products finds their SKU and their variants' SKUs, as the search
  box said it did.
- A shopper still typing was called abandoned 30 minutes after their first key;
  it is now 30 minutes after their last, checked every five minutes.
- A form that refuses to save brings its first error into sight, and on a phone
  the chosen tab of a long row is never out of it.
- The team list read page by page could miss a member or show one twice: its
  pages now have a fixed order, and one query reads members with their
  permissions instead of one more per member.
- A name saved in the profile shows in the top bar at once, not only after the
  page is loaded again.
- A session can no longer set its picture to an address outside the store
  through the sign-in API (`PHOTO_NOT_SET_HERE`).
- **A removed variant is gone for good.** The product editor saves the whole
  variant list in one write (`PUT /api/products/{id}/variants`), so one
  refused row no longer leaves a removed variant on sale. Renaming an option
  no longer deletes every variant, adding one no longer keeps the old ones,
  a value with a trailing space keeps its variant, and an offer locked to a
  removed variant is switched off instead of widened (migration 0099, one
  nullable column on `offers`, additive): it says why in the dashboard and
  the API (`pausedReason: "variant_removed"`), and goes live again only
  once its variants are chosen again (`OFFER_VARIANT_REMOVED` otherwise).
  The storefront sells and counts only the variants a product's options
  offer, and an order taken while the editor is open keeps its stock on
  save.
- **A product's options are saved with its variants, in one write.**
  `PUT /api/products/{id}/variants` takes `options` beside `variants`; an
  empty list turns variants off, and needs the product's own SKU. The
  product editor keeps variants made through the API or the MCP tools with
  no options declared (it reads their options from the variants, or leaves
  them untouched when it cannot), and a combination left off with no SKU is
  not created.
- **E-com Delivery**: "Retour de Dispatche" starts a return, as "Retour
  Navette" does, read from real parcels' histories.
- **A carrier's refusal is explained in the merchant's language**: an
  amount under the carrier's minimum (`CARRIER_AMOUNT_BELOW_MINIMUM`, with
  the minimum when the carrier names it) and an account the carrier blocked
  (`CARRIER_ACCOUNT_BLOCKED`), when handing over one order or several and
  when changing a parcel. A blocked E-com account was taken for wrong
  credentials.
- **A placed order closes its abandoned checkout in the same write**, so a
  shopper who never reached the thank-you page is no longer on the callback
  list.
- In Arabic, a negative amount keeps its minus on the number.
- The sign-in, forgot-password and reset-password pages say their headline
  in the merchant's language, not only in English.
- A refused save in Settings and the Apps shows the reason in its
  notification, not only beside the button.
- **A local store's domain** may be `localhost` or `127.0.0.1`, with a port
  (Settings → General → Storefront domain), so Studio finds a storefront run
  on this machine.
- A local API server on the template's `http://localhost` address answered
  500 to every request: the OAuth library accepts only https issuers.
- Translations: switching a product's description from one language to
  another no longer saves the first language's text as the second's, and an
  emptied editor is never stored as a translation (the store shows the
  default language instead of a blank description).
- An amount under one dinar keeps its cents, never `0` or `-0`.
- An order's page names the delivery as home or stop desk, with the desk's
  code, the wilaya, the commune and the address on their own rows.

### Changed

- **Orders has room.** The steps (All, To confirm, To prepare and the others)
  are cards above the table, each with its icon and how many orders it holds,
  and Callbacks says how many are due. The page is wider and its rows taller.
  Payment, member and wilaya stay beside the search; the other filters are
  behind Filters, and show beside the search while they narrow the list. A
  tablet shows each order as a card, as a phone does.
- **Abandoned orders says when a shopper is listed**: 30 minutes after they
  stop, and how many may still finish. A shopper who left more than once is one
  shopper to call: the older tries say so.
- **Landing pages are designed in Studio only, and managed on one screen** (no
  migration). The list shows each page's product with its picture, whether it
  is published, and which pixel its orders reach. Choosing a product, shown
  with its picture, creates the page and opens Studio on it. Each page has its
  own screen: its product, the way into Studio, publishing, its name, link and
  SEO words, and its pixel with the last event sent. The dashboard's own image
  editor is gone: the images and the gap between them are changed in Studio
  (`@wocart/studio` 0.2.8 opens on the chosen page), and the old editor's
  address opens the page's screen. A store built without Studio keeps its pages
  as they are and the page's screen says how to add it.
  `GET /api/landing-pages` adds `productImage` and `trackingStanding` to each
  page, `GET /api/landing-pages/{id}` adds `product.image`, and
  `GET /api/landing-pages/{id}/tracking` adds `standing` and `ownPixelAllowed`.
- **Sign-in runs on the API server** (migration 0093; self-hosters change
  their configuration, see the upgrading guide). The browser still signs in
  at the dashboard's address, which forwards `/api/auth/*` and
  `/mcp/oauth/login` to `COD_SERVER_URL`. The dashboard binds no database
  or KV namespace and builds for Cloudflare or Vercel (`DEPLOY_TARGET`;
  `npm run deploy -- --vercel`). `BETTER_AUTH_SECRET` moves to the API
  server with the dashboard's value, which `npm run auth:check-secret`
  proves first; members stay signed in. A dashboard opened on an address
  other than the one `BETTER_AUTH_URL` names is listed in the API server's
  `AUTH_TRUSTED_ORIGINS` (sign-in) and `ALLOWED_ORIGINS` (every other call).
- The API server checks dashboard tokens against the signing keys in its own
  database, instead of fetching them from the dashboard.

- What a browser is told about tracking is the pixel only: `/store/config`
  and a landing page's `tracking` no longer send `conversionEvent`, and
  `GET /store/orders/{id}/tracking` adds `eventId`, the id the Conversions
  API sends the same sale under (`conversionEventId`, one function for both).
  Themes fire through `@wocart/storefront` 4's `storefrontTracking()`.
- A customer's totals are read from their orders (migration 0076):
  `totalOrders` counts every order they placed, `lastOrderAt` is their
  newest, and **`totalSpent` is the goods of their delivered orders**, net of
  units refused at the door — it used to count an order the moment it was
  placed. The three counters every order writer adjusted are dropped.
- An order's timeline is its Business Events (migration 0075):
  `order_status_history` is dropped, `statusHistory` on an order is read
  from the Event Log with the name each event recorded, and a status change
  claims its order by a fresh revision, as shipments do. `lastUpdatedBy`
  leaves the order list and `statusHistory` the customer's orders (nothing
  read either; the latter cost a query per order).
- One definition per metric. `GET /analytics/order-stages` answers the
  `deliveryRate` (of the parcels whose delivery ended, delivered or returned,
  the share delivered; archived orders included), so the dashboard no longer
  computes it, and no longer counted a return under way as a failure. The
  stage counts and attention come from one grouped query. The overview shows
  delivered and returned counts beside it (it said "refused", a status
  Wocart does not know).
- `GET /analytics/order-activity` names its money `orderValue` (it was
  `sales`): the value of placed orders, not money received. The dashboard
  says "Order value".
- `GET /abandoned-orders/stats` answers the two counts only: the
  recovered percentage ignored pending checkouts, and "estimated lost
  revenue" summed prices the shopper's browser reported.

### Removed

- Columns nothing read (migration 0077): the store's old colours, font and
  `status`, and the URLs and R2 keys images had before Media Keys — the
  logo, the share image, categories', products', landing pages' and review
  media's. `review_media` is rebuilt without its old key, every row kept.
- Landing pages count nothing of their own (migration 0074). The view
  counter measured the server's renders, not visits: the storefront caches a
  landing page, so most visits never reached it, and the conversion rate
  built on it was wrong. `views`, `orders`, `revenue` and `stats` leave the
  landing-page API and its OpenAPI schemas; `GET /landing-pages/compare`,
  the `getLandingPageStats` MCP tool and the dashboard's comparison page are
  gone. An order still names the landing page it was placed from
  (`orders.landing_page_id`), which the Meta pixel routing reads, and a page
  with such orders still cannot be deleted.

### Fixed

- MCP tools take any record id. Seeded and imported rows carry ids such as
  `store-1:starter:product:handbag`, and 73 tool inputs accepted only UUIDs,
  so an AI agent could not read, change or delete those rows.

### Changed

- The sign-in, password and AI-agent consent pages show no logo and name
  Wocart.

- The old permission rows go (migration 0066, after v4.0.0); the AI-agent
  consent page names every permission in en/fr/ar. The five-minute schedule
  drains only what its invocation has left, waking the queue for the rest,
  so a Free-plan store stays inside its limits; the server's own log lines
  are kept in Workers Logs.

- Apps and Integrations (major; https://docs.wocart.store/self-hosting/upgrading). Meta tracking,
  DZVerify, Turnstile, Sendili and the WhatsApp button are Apps: each has its
  own page (`/apps/<key>`), its own API (`/api/apps/<key>`) and its own read
  and manage permissions; `/apps` lists them with where each stands, and an
  App can be removed, forgetting its keys. Integrations holds the merchant's
  webhooks and the store API key; Meta conversions moved to the Meta App's
  page. Settings keeps the store itself. Migration 0065 gives every holder of
  an old permission (`settings:verification`, `settings:email`,
  `settings:integrations`, `whatsapp_widget:*`) its new ones.

- store setup: one source of seed data, `cod-shared/starter/`, and one script,
  `cod-server/scripts/seed-store.ts` (`npm run db:setup:local` /
  `db:setup:remote`). A store gets the header and footer menus, the default
  collections, the four legal pages and — if it has never taken an order — a
  default shipping profile priced by zone for all 58 wilayas, each only where
  it lacks it; an empty store can also get the starter catalog: six products
  with pictures, four categories, variants, tags, the default collections
  filled, three offers, two coupons and menu links, in Arabic, French and
  English. Default menus and collections are now translated into every
  supported language. `seed-local.mjs`, `seed-store-pages.ts` and
  `seed-store-defaults.ts` are gone, with `db:seed:legal-pages:*` and
  `db:seed:defaults:*`.

### Removed

- The first storefront theme (`cod-astro/theme01`), its workspace, CI job,
  Dependabot entry and every reference in the docs, guides and skills.
  Theme-00 (`cod-astro/theme-00`) is the storefront theme. Migration 0044
  relabels stores' `theme_id` to `theme-00`; seeds, fixtures and examples use
  it.

### Added

- orders & shipments: an order's delivery is its shipment — a carrier's parcel
  or the store's own driver (ADR 0006, migrations 0038–0041). The order keeps
  its processing (new → confirmed → preparing → ready, or cancelled); the
  shipment carries the tracking, the history as each carrier reported it and
  what CodFlow concluded, and milestones set once with their effects
  (restock, customer spend, driver cash). Existing orders are migrated with a
  preflight and a verify script (see https://docs.wocart.store/self-hosting/upgrading)
- handoff: one path for one order or many (`POST /orders/{id}/shipment`,
  `/shipments/bulk`, `/shipments/driver-bulk`); a carrier is called once per
  order however many clicks race, an unconfirmed creation is kept as
  `unknown` and resolved — found by the order number, given its tracking
  number, or released — never sent twice
- shipments: actions computed from each carrier's capabilities and the
  shipment's state (validate, edit the parcel, void, notes, label, ask a
  return, request a new attempt, confirm a return, sync, report progress);
  the routes refuse what is not open, the dashboard offers only what is
- inbound: webhooks land in an inbox, are answered at once and processed
  after, retried with backoff and retried by hand; pull-only carriers
  (EcoTrack, NOEST, Guepex) are synced every five minutes and on demand
- settlement: a driver payment settles shipments, each part (cash, fee) once
- dashboard: the order list as the merchant's work queues with counts and a
  "needs you" view, server-side paging and tracking-number search; shipping
  one or many ready orders to a carrier or a driver; the order page's
  delivery card with its history and the actions open now; units refused at
  the door; the overview by queue with the delivery success rate; driver
  settlement by shipment; carrier settings by platform (Guepex added), ZR's
  own state names by meaning, the webhook inbox with retry
- MCP: `handOffOrderToCarrier`, `handOffOrderToDriver`, `reportShipmentEvent`,
  `getShipment`, `listDeliveryCompanies`; `getOrderDetails` returns the order
  with its shipment and stage
- api: the published OpenAPI document is checked against real answers
  (strictly — an undeclared field is drift), and every error status documents
  the error body


- checkout-form: the storefront order form is configurable per store (migration
  0031 + `stores.checkout_form_json`) — require or hide the address, notes and
  email, turn a delivery option off, and add up to 5 questions of the
  merchant's own. Dashboard → Checkout form, its own page with a live preview of
  what shoppers will see and `checkout_form:read` / `checkout_form:manage`
  scopes. A store that never opens it keeps a NULL column, which reads as the
  original form, so nothing changes until a merchant asks for it; rollback for
  the whole feature is `UPDATE stores SET checkout_form_json = NULL`
- checkout-form: every rule is defined once in `cod-shared/checkout-form/` and
  enforced by cod-server on `POST /store/orders`, not by the theme — the same
  discipline as the OTP and Turnstile gates. The read path is lenient and never
  throws (a configuration written by a newer deploy must not stop a store
  selling); the write path is strict and refuses unknown keys, so a dashboard
  typo cannot vanish silently. Hidden fields that still arrive from an
  edge-cached page are stripped; a delivery option the merchant turned off is
  **refused** rather than rewritten, because rewriting it would charge a
  delivery fee the shopper was never shown
- checkout-form: the address cannot be hidden, only made required or optional —
  every carrier adapter sends it for a home delivery, so hiding it would be a
  setting whose only outcome is parcels the carrier rejects. Required applies to
  home delivery only, and the storefront drops the requirement while the field
  is hidden for a stop-desk order (a required field inside a hidden container
  makes the browser refuse to submit, with no message the shopper can read)
- checkout-form: custom questions are informational — answers are stored on the
  order (`orders.custom_fields_json`) with the label they had at the time, so
  renaming or deleting a question never rewrites an old order, and they are
  never sent to carriers or read by pricing. Ids are minted server-side because
  answers are keyed by them; an id the store does not already have is refused.
  Answers travel as one JSON field, since the theme's order action validates
  form input against a fixed whitelist and a flat field per question would mean
  a theme deploy every time a merchant adds one
- checkout-form: `orders.customer_email` — the shopper's email as captured at
  order time, shown on the order in the dashboard. The column
  `DIGITAL_PRODUCTS_PLAN.md` reserved, added once here rather than twice
- tracking: the Meta CAPI event now carries the shopper's email as the hashed
  `em` identifier when an order has one. Email is the strongest signal Meta
  matches on after the phone, so this is most of the value in storing it;
  hashed with the shared SHA-256 helper (which lowercases and strips
  whitespace, exactly Meta's rule for `em`) and never sent in the clear. An
  order without one sends the event unchanged
- storefront: required dropdowns are finally enforced in the browser. Select's
  value lives in a `type="hidden"` input, which the HTML spec bars from
  constraint validation, so `required` on one was inert — an unanswered wilaya
  submitted silently and the shopper found out from the server. Now blocked
  client-side with the message shown, `aria-invalid` set and focus moved to the
  trigger; bound in the capture phase so a blocked submit cannot leave the
  confirm button disabled, and never blocking over a dropdown that is not
  rendered. Fixes wilaya and commune too, not just a merchant's new question
- orders: the dashboard's New order form can capture a customer email, stored
  in the same canonical form the storefront writes so one customer is one
  string in the column however the order was taken. Optional on that path
  whatever the storefront asks for — staff on a call either have the address or
  they do not

- legal-pages: store-owned content pages — Terms, Privacy, Refund/Return and
  Shipping, pre-seeded per store with Algeria-COD-grounded templates (migration
  0030 + `store_pages` / `store_page_translations` / `store_legal_profile`)
  because Meta Ads rejects a storefront that has none. Templates are authored
  as typed data (`cod-shared/legal/`), not HTML strings, so a merchant fact
  with no value (no RC number, no return window) drops its clause instead of
  rendering a placeholder. Content is sanitised through the same
  `cod-shared/lib/rich-text.ts` allow-list product descriptions use, at one
  write chokepoint every path — merchant edit, seed, or template reset — goes
  through
- legal-pages: `/api/store-pages` — merchant CRUD, per-locale save, "reset to
  the current template," custom pages (kind=custom, not seeded, deletable —
  legal kinds can only be unpublished), and the store's legal profile (RC/NIF,
  contact, return and delivery windows) that templates render from; Dashboard
  → Pages: TipTap editor (the same one product descriptions use), locale tabs
  led by the store's own language, SEO fields, a completeness banner, and a
  one-click "Add Terms, Privacy, Refund & Shipping" for a store that predates
  this feature
- legal-pages: `GET /store/pages/{slug}` + `/store/config`'s new `pages[]` and
  `legalContact` — theme01's `/pages/<slug>` renders the resolved page (real
  404 for draft/unknown, never a soft 200); the footer's Shipping/Returns
  column, previously two dead `<span>`s with no `href`, now links to whatever
  is actually configured; the checkout form gains a Terms/Refund consent line
  resolved by page **kind**, never a hardcoded slug
- legal-pages: `stores.lang` widened to include `fr` (type-only — the column
  had no CHECK constraint) so a French-language store can actually be
  configured, matching the `fr` content pack theme01 already shipped
- cart: opt-in shopping cart, per store (migration 0027 + `stores.cart_enabled`,
  Dashboard → Settings → Shopping cart). **Off by default**: a store that never
  turns it on ships no cart markup and keeps its one-click order form exactly as
  it is. When on, product pages gain a secondary "Add to cart" beside the order
  form, the header gains a cart trigger, and a side drawer shows the basket with
  live quantity controls priced by the server
- cart: `/checkout` — a dedicated page for basket orders: editable order
  summary, free-delivery progress, live delivery fee as the wilaya and delivery
  type are chosen, running total, plus the existing customer fields, WhatsApp
  OTP gate and Turnstile. The single-product express form is untouched and is
  never used for a basket. Closed (302 to `/`) when the merchant has the cart
  off, and `noindex`
- cart: `POST /store/cart/validate` — re-prices a basket from the catalog and
  reports per-line stock and availability, so the drawer and the checkout page
  cannot show a total the order engine would not charge
- cart: multi-line storefront orders end to end — one order carries several
  products, each with its own variant and quantity, through pricing, offers,
  stock deduction, dispatch and the dashboard. Capped at 20 distinct lines and
  100 units per line
- cart: delivery-pricing settings (migration 0026) — free-shipping threshold and
  how a basket mixing shipping profiles is charged (highest rate in the basket,
  or always the default profile), both merchant choices with our recommendation
  as the default
- cart: abandoned checkouts capture the whole basket (migration 0028 +
  `abandoned_orders.items_json` / `item_count`), and the dashboard's abandoned
  list shows every line with its quantity and line total. Single-product records
  are stored and rendered exactly as before
- cart: Meta Pixel `AddToCart` on each add, and `InitiateCheckout` on the
  checkout page carrying the basket and the server-validated subtotal. Stores
  with no pixel configured are unaffected
- checkout: optional per-store Cloudflare Turnstile bot protection on the
  order form (migration 0024 + `store_turnstile_config`), enabled from
  Dashboard → Settings → Verification with the merchant's own site/secret
  keys; token verified server-side against
  `challenges.cloudflare.com/turnstile/v0/siteverify` (fail-open on provider
  outage); see https://docs.wocart.store/features/bot-protection

- delivery: per-carrier delivery-zone name sync — `carrier_wilayas` /
  `carrier_communes` tables (migration 0021) + `POST
  /api/delivery-companies/:id/sync-geo` + dashboard "Sync Delivery Zones"
  button; Yalidine dispatches now carry the carrier's exact wilaya/commune
  spellings (accent, punctuation, and distance-1 spelling variants matched;
  ~25% of communes previously failed at the carrier)
- delivery: `GET /api/delivery-companies/:id/webhook/events` — the inbound
  webhook event log becomes readable (outcome filter, pagination, joined
  order numbers); dashboard events panel for every webhook-capable carrier
- delivery: Yalidine webhook setup UI (URL + copy, secret save, guided
  4-step setup, verified/unverified state) and ZR Express webhook
  register/unregister + custom status-mapping editor — both previously
  backend-only
- orders: dispatch delivery-type override (`deliveryType` body field) —
  merchant-side home ⇄ stop-desk switching resolves stop-desk dead ends;
  wilaya-scoped desk picking in the dispatch dialog (cross-wilaya fallback
  removed) with commune desk pre-selection

### Fixed

- an AI agent's writes are recorded as the person who granted the access,
  never as "ai-agent" or a name the model chose
- order responses no longer send the shopper's ad-click signals (IP address,
  user agent, fbc, fbp)
- a customer's return rate counts refused parcels again (it read an order
  status no longer used)
- the driver list counts open deliveries on the server instead of downloading
  every order
- a company named "guepex" is no longer given Yalidine's platform
- delivery: **product-level shipping profiles were silently ignored at
  checkout** — a product assigned its own profile was charged the store
  default, so every order of that product under-collected (or over-collected)
  delivery. Resolution now considers each product's own profile
- delivery: **commune-level shipping overrides were silently ignored at
  checkout** — a per-commune rate the merchant had set never reached the
  order. Overrides now apply, and are compared before the highest-rate rule
  picks a winner for a mixed basket
- checkout: delivery-fee resolution no longer confuses "inherit" with
  "free" — a NULL rate means inherit, `0` means the merchant set it to zero,
  and a free-shipping threshold can no longer override a profile that refuses
  delivery to a commune
- performance: catalog reads per checkout reduced from one round trip per
  product to a single batched read, so a multi-line order costs roughly the
  same number of database round trips as a single-product one
- delivery: Yalidine webhook signature verification implemented (HMAC-SHA256
  over raw body, hex digest, constant-time compare) — previously a TODO that
  accepted unsigned events
- delivery: Yalidine status mapper rewritten against the documented 36-status
  enum — phantom statuses removed; real return-family statuses
  (`Retourné au vendeur`, `Echèc livraison`, …) now map to `returned`
  instead of leaving orders stuck at `out_for_delivery`; transit statuses
  are deliberate no-ops (previously `Ramassé`/`En préparation` could
  regress a dispatched order)
- webhooks: replayed deliveries (documented carrier retries) no longer 500 —
  duplicate-event detection now walks the Drizzle error cause chain;
  previously every retry threw, eventually auto-disabling the webhook at
  the carrier
- webhooks: late `Tentative échouée` events no longer increment
  deliveryAttempts on terminal orders

### Known Limitations

- **Yalidine outbound calls from Cloudflare Workers are blocked by
  Yalidine's own Cloudflare zone** (HTTP 403, `error code: 1106`). Verified
  exhaustively 2026-09-08: the block is applied at their edge BEFORE
  authentication (no-token requests get the same 403), covers their entire
  zone (even the marketing homepage), applies to `fetch()` AND raw TCP
  sockets, and is token-independent — while the identical requests from
  non-Cloudflare clients succeed. **Impact:** parcel creation (dispatch),
  stop-desk sync, delivery-zone sync, and tracking-history pulls fail with
  502 when called from the production Worker. **Inbound webhooks are
  unaffected** (live-proven: real events arrive, are HMAC-verified,
  deduplicated, and mapped). **Workarounds:** (1) request an allowlist from
  Yalidine (developer@yalidine.com — evidence email drafted in
  the maintainers' private notes), or (2) deploy your
  own egress relay on a non-Cloudflare host and set `proxy_base_url` +
  `proxy_secret` in the Yalidine company's notes JSON — the adapter routes
  all carrier calls through it while the keys are present.

### Removed

- **legacy Next.js dashboard (`cod-client/`)** — superseded by cod-client-astro
  in v1.1.0. Its CI job, dependabot entry, gitignore rules, and doc references
  are gone; the sharp stub override (`vendor/sharp-stub`) was a cod-client
  workaround and is removed with it
- cod-client-astro/REFACTOR-CHECKPOINT.md (internal work log)
- orders: the delivery routes on the order (`dispatch`, `assign-driver` and
  the rest), `bulk-dispatch`, `reconcile-orders`, `webhook/mapping` and
  `analytics/dashboard-stats`; the `company_shipments` and
  `order_assignments` tables; the order's delivery statuses — all listed with
  their replacements in https://docs.wocart.store/self-hosting/upgrading

### Changed

- delivery: acting on a shipment takes its kind's permission (a carrier's
  `delivery:dispatch`, a driver's `orders:assign`); a driver or company that
  carried a shipment is set inactive, never deleted
- delivery companies answer `webhookSecretSet` and `capabilities`; a company
  created without a provider gets none

- dev tooling: vitest 4.1.11 → 5.0.0 (with `@vitest/ui` and
  `@vitest/coverage-v8`) across cod-server, cod-client-astro, and theme01 in
  one coordinated bump — the single root Vite pin is unchanged (one
  vite@8.2.2); supersedes the per-package dependabot PRs and folds in the
  fast-uri 3.1.5 → 3.1.7 transitive bump
- no production URLs or account identifiers in committed files: theme01's
  `COD_SERVER_URL` defaults to localhost (production deploys pass the real URL
  via `wrangler deploy --var`), security scripts default to localhost, test
  fixtures use example.com placeholders

## [1.1.0] - 2026-09-02

The dashboard cutover release: the merchant dashboard moves from Next.js
(cod-client, now LEGACY) to Astro (cod-client-astro), plus WhatsApp OTP
verification, EcoTrack, and the MCP SDK v2 refactor.

### Added

- storefront: optional per-store WhatsApp phone verification at checkout
  (dzverify) — off by default; merchant-configurable from the dashboard
  (Settings → Verification); fail-open on provider quota exhaustion
- delivery: EcoTrack carrier integration (82 Algerian couriers behind one API)
  with credentials, catalog sync, and reconciliation in the dashboard
- cod-client-astro: Astro-based merchant dashboard — prerendered static app
  (zero Worker CPU for page serving), better-auth sign-in surface, React
  islands for orders, products, stock, offers, reviews, customers (+groups,
  tags), delivery (drivers, companies, shipping profiles), team RBAC,
  settings, abandoned orders, and MCP connections; Arabic/English/French with
  full RTL
- cod-client-astro: admin seeding (`npm run seed:admin`) — sign-up is disabled
  by design; the local-dev story shares one `.wrangler-shared` D1 across
  cod-server and the dashboard
- cod-client-astro: localized Arabic, English, and French toast feedback for
  authentication, CRUD, delivery, stock, settings, team, MCP, uploads, copies,
  and downloads, including success messages that survive page navigation
- CI now covers all four packages (cod-server, cod-client-astro, theme01, and
  the legacy cod-client until its removal)

### Changed

- **cod-client-astro is the primary merchant dashboard**; cod-client (Next.js)
  is LEGACY — reference only, slated for removal
- cod-server: MCP remote server rebuilt on
  `@cloudflare/workers-oauth-provider` (RFC 9728/8414 discovery, DCR, token
  revocation) with stateless HMAC-sealed elicitation and a dashboard
  login-ticket relay; the MCP_SESSIONS Durable Object binding is replaced by
  the OAUTH_KV KV namespace; new secrets `MCP_REQUEST_STATE_KEY`,
  `MCP_LOGIN_TICKET_SECRET` (MCP_LOGIN_TICKET_SECRET
  must match on the dashboard worker)
- cod-server: COD amount sent to carriers now includes the delivery fee
  (product price + fee); new `POST /orders/:id/ask-return` endpoint
- docs, AGENTS.md, and the codflow-setup skill rewritten for the Astro
  dashboard's environment contract (build-time `.env` PUBLIC_API_URL,
  PUBLIC_APP_URL/PUBLIC_TRUSTED_ORIGINS runtime vars, secret parity)

### Fixed

- theme01: WhatsApp OTP step now bundles correctly (raw script tag 404) and
  auto-submits the order form after verification

### Migration notes (existing deployments)

1. Create an `OAUTH_KV` KV namespace and bind it in cod-server's wrangler.toml
2. Set new secrets on cod-server: `MCP_REQUEST_STATE_KEY` and
   `MCP_LOGIN_TICKET_SECRET`
3. Set the same `BETTER_AUTH_SECRET` and `MCP_LOGIN_TICKET_SECRET` on the
   cod-client-astro worker
4. Apply migration 0012 (`npm run db:migrate:remote` in cod-server)
5. Deploy cod-server → cod-client-astro → theme01

## [1.0.0] - 2026-08-22

First stable release of CodFlow.

### Added

- cod-server: full API migration to `@hono/zod-openapi` — orders, webhooks,
  abandoned-orders, analytics, store API, products/variants/stock/offers,
  customers, drivers, driver-payments, shipping-profiles, images, activity
  logs and delivery-companies now serve auto-generated OpenAPI specs; the
  legacy spec generator is retired
- cod-server: `db:seed:remote` / `db:setup:remote` scripts to migrate and seed
  the Cloudflare D1 database directly during provisioning
- codflow-setup agent skill: guided runbook that creates dedicated D1/R2/KV
  resources, binds their real IDs into both `wrangler.toml` files, uploads
  secrets interactively, migrates and seeds the remote database, and verifies
  deployments with smoke tests

### Fixed

- Fresh clones boot on the first try: the repository is an npm workspace
  monorepo with a single root lockfile, so Turbopack resolves cross-package
  `cod-shared/*` imports natively and OpenNext detects the monorepo correctly
  on every cod-client deploy
- Authentication aligned with better-auth ≥ 1.7 semantics: `accounts.issuer`
  and `jwkss.alg/crv` columns (migrations 0010/0011), credential seeder writes
  the current account shape, and the dashboard ships a complete KV
  `secondaryStorage` (session caching + rate limiting)
- Storefront dev server stability: single Vite major enforced via npm
  overrides (fixes the dual-Vite `Missing field 'moduleType'` boot crash) and
  late SSR dependency discovery disabled (fixes the workerd reload race)
- MCP server peer packages installed explicitly

### Changed

- Repository layout: one root `package.json` + one lockfile for all packages;
  per-package lockfiles removed; repo-wide npm overrides live at the root
  (single Vite major, sharp stub for Workers compatibility)
- cod-client deploys through the official `opennextjs-cloudflare`
  build/deploy/preview commands; theme01 deploys build before deploying
- CI installs once at the repo root and targets workspaces by name
- README, CONTRIBUTING and AGENTS documentation overhauled; setup points at
  the `codflow-setup` runbook instead of one-off helper scripts

## [0.1.0] - 2026-08-20

Initial public release of CodFlow — the open-source, COD-first e-commerce +
delivery platform for Algeria.

### Added

- **cod-server** — Cloudflare Workers API: merchant `/api/*` endpoints (Better
  Auth sessions + RBAC), public `/store/*` endpoints (per-store key auth),
  webhook receivers for Yalidine and ZR Express, image delivery from R2,
  OpenAPI spec, Meta CAPI purchase events, and an MCP remote server
- **cod-client** — Next.js merchant dashboard: analytics, orders, customers,
  products, delivery, returns, team (RBAC), settings, and reviews
- **cod-astro/theme01** — swappable storefront theme: COD order form with
  wilaya-based shipping calculator, variants, order-verified reviews, and
  abandoned-order tracking
- **cod-shared** — single D1 schema, shared queries, RBAC scope registry, and
  error codes consumed by both apps

### Security

- Inbound webhooks (Yalidine, ZR Express) verified with Svix HMAC signatures
- MCP remote server protected with OAuth + offline JWKS verification (RFC 9728)
- API keys hashed at rest (SHA-256); production secrets only via
  `wrangler secret put` — none committed to the repository
- Dependabot security & grouped version updates enabled; branch protection on
  `main`

### Changed

- Storefront upgraded to Astro 7 (Rust compiler, Vite 8); server & dashboard
  upgraded to TypeScript 7 and Vitest 4; Drizzle ORM → 0.45; Next.js → 16;
  Wrangler → 4
