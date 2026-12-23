# Theme-00 — design system

Theme-00 is the default storefront theme: free, installed on every new store,
and the reference every other theme is measured against. It has to suit a
perfume shop, an electronics shop and a home-goods shop with nothing changed
but their photos and colors.

**The idea: the photos carry the page.** They fill tall cards, tiles and the
first view edge to edge. Around them the page is quiet: white and stone
grounds, a deep ink for type and for the order button, large light headings.
Color is spent in few places: the sale red, the saffron of the scrolling band
and the line under a total, the night of the footer. The order form is a calm
panel that reads like a good checkout and ends with the total and its button.

Sources of truth: the tokens and component classes in
`src/theme/styles/global.css`, the merchant's settings in `src/theme/settings.ts`,
the layout frame in `src/theme/layouts/StoreLayout.astro`.

## What the merchant controls (never break these)

| Setting | Where it lands |
| --- | --- |
| Color schemes | every color. An element wears one with `schemeClass(id)`, and `.wc-scheme` derives the theme's tokens from it |
| Heading and text faces | `--font-display`, `--font-text`, from `src/theme/fonts.json` |
| Corners | `--r-media`, `--r-panel`, `--r-input`, `--r-button`, `--r-tag` |
| Sections, blocks, their order, words and spacing | the page documents, edited in Studio |

A section must look right in every scheme, at every width, wherever the
merchant moves it: nothing in it may depend on the section before it.

## Tokens

**Color.** Components use only these, never a literal value:

| Token | Use |
| --- | --- |
| `--clr-bg`, `--clr-plate` | the ground, and a panel a little darker than it |
| `--clr-ink`, `--clr-text`, `--clr-muted` | headings and prices, text, secondary text |
| `--clr-field` | inputs and choices: all but white on a light scheme, whatever its color; a little lighter than the ground on a dark one |
| `--clr-border`, `--clr-border-strong` | hairlines; the edge of anything a shopper can press |
| `--clr-primary`, `--clr-on-primary` | the button |
| `--clr-accent` | a reduced price and its badge |
| `--clr-highlight` | the line under a total, an offer's badge |
| `--clr-success`, `--clr-error` | meaning only: a saving, free delivery, a refusal |

**Type.** The sizes are the `--text-*` scale in `global.css` and no others.
Headings are light for their size (500 to 600); 600 is the weight of emphasis,
700 only the total and the main button. Prices use `.price` or `.num`, so their
digits line up.

**Corners** come from the merchant's setting. Round is for icon buttons,
swatches, step numbers, round category photos and the WhatsApp launcher.

**Shadow** belongs to what floats (a menu, a drawer) and to the order button.

**Motion** answers the shopper: a press, an opening, a photo that grows a little
under the pointer. Nothing fades in on scroll. `prefers-reduced-motion` turns
all of it off.

**Spacing** is Tailwind's 4px lattice inside a component, and the style steps
(`s5` to `s11`) between sections, which the merchant can change.

## The order form

One order of reading, on the product page and on a landing page:

1. The product's options (color, size), outside the panel: they are the product.
2. The shopper's details, two fields to a row where the panel is wide enough.
3. The payment choice, when there is one to make.
4. The quantity prices or offers, when the product has them.
5. The total.
6. **The quantity and the order button, side by side.** The number sits where the
   decision is made, right under the total it changes.

`quantityPlace` lets the merchant put the quantity, or the offers' cards, above
the form instead. A product has a stepper or cards, never both, and a sold-out
one has neither. Anything true only of cash on delivery carries
`data-cash-only`, inside the `<form>`.

The checkout page has the same logic for a basket: details first, then what is
ordered, with the total right over the button. On a wide screen they stand side
by side and the order stays in view.

## Sections

| Section | What it does |
| --- | --- |
| Hero | the photo on one half and the promise on the other, or (`layout: cover`) a wide photo across the page with the promise on a card. Without a photo the promise stands alone |
| Scrolling text | the store's promises on the one loud band of the page |
| Category cards | tall tiles named on a chip, or round photos named underneath; the last one leads to every product |
| Product tabs, collections | the product cards: photo, name, price; the quick order button comes with the pointer |
| Image banner | one offer: words on one half, its photo on the other |
| How it works | a real sequence, so it is numbered: three steps on one dashed line, down a phone and across a wide screen |
| Testimonials | the store's own reviews; no section at all without any |
| Features bar | icon and words side by side on a wide screen, the icon on top on a phone |

**Home order:** hero, scrolling text, categories, product tabs, how it works,
image banner, testimonials, features bar.

**Lists:** the categories and the sort share one row on a wide screen.
**Footer:** its columns share the whole width, however many the merchant keeps.
**Phones:** one column, a bottom bar, and on a product page a buy bar that stays
until the form is in view.

## Rules

1. Colors, radii, shadows and fonts come from tokens (`npm run validate:styles`).
2. Every visible word is a field or a key of the content pack, in three languages.
3. A photo fills its frame; `.plate.is-whole` is for what must never be cropped.
4. A control sits next to what it changes.
5. An empty state is one line and one action, not a box.
6. Never show a discount, a stock warning or a countdown the server did not send.
7. Arabic first: logical properties only, and an icon that points turns with the page.
8. An icon also used inside a `<template>` is drawn with `is:inline`: the shared
   symbol would live in the template, where the browser never draws it.

## Fonts

Every face the theme ships is declared once in `src/theme/fonts.json`, each with
Arabic and Latin letters: Alexandria is the default for headings, Readex Pro for
text, and the merchant picks either from the list. `astro.config.mjs` reads the same file and passes each one to Astro's
font API, which downloads it from Google once at build time and serves it from
the store's own domain. Visitors make no request to Google. A page declares
only its chosen faces and preloads the files for its script (Arabic or Latin).

To add a face: add it to `fonts.json` with an Arabic-capable family, and it is
available at once. Never load a font from a third-party URL at runtime; a guard
test (`no-third-party-fonts.test.ts`) fails the build if one appears.

## Images

Product and category photos are resized by the store's media delivery, which the
server gives the storefront in its store configuration (`media`): ImageKit's own
resizer when the store keeps its images on ImageKit, or Cloudflare Image Resizing on
the store's zone when they are in R2. `<Image>` builds each URL with
`@wocart/storefront`'s `mediaImageUrl`. On a Cloudflare zone, **Images →
Transformations** must be enabled, or resized photos do not load. The original file
is the fallback when a resize fails. The dev server uses the original files.

## Accessibility

- Focus is always visible (`:focus-visible`).
- Text is at least 4.5:1 against its ground, in every default scheme.
- Main actions are at least 3rem tall; the order button 3.625rem.
- The language menu, the drawers and the review form close with Escape.
