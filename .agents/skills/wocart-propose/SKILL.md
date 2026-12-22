---
name: wocart-propose
description: >-
  Write a proposal for a change to Wocart that needs approval before code: a
  feature request (yellow lane) or a discussion (red lane: database, order or
  shipment lifecycle, money, sign-in and permissions, public contracts, new
  dependencies). Use when someone has an idea for Wocart, or when
  wocart-contribute finds no approved issue.
---

# Propose a change to Wocart

The maintainer should be able to say yes or no from your text alone. Write no
code for the change, only what is needed to understand today's behavior.

## 1. Understand the problem

Ask the contributor, one question at a time, until you can say who has the
problem, when it happens, and what they do today. "Merchants want upsells" is a
solution; "a shopper buying a bag cannot add the matching belt, because the
order form takes one product" is a problem.

Done when the contributor agrees with your one-paragraph version.

## 2. Look at what exists

- Search issues, discussions and pull requests, open and closed. If it was
  proposed before, join that conversation instead.
- Read how the code behaves today, and note the files. The feature, or most of
  it, may already be there: say so and stop.
- Read `cod-docs/pages/extensions.mdx` and `extensions/limits.mdx`. Decide
  whether an extension can do it, and if not, name exactly what is missing.

Done when each has an answer with a link or a path. If an extension is enough,
recommend it to the contributor and end here, unless they disagree.

## 3. Weigh the options

Give two or three real ones, including the smallest that would help. For each,
state what the merchant and the shopper see, what changes in the code, and what
it costs. Recommend one.

For the red lane, also answer:

- **Stores already running**: what do their existing orders, products and
  settings hold after the migration? Does the server running before the update
  still work after it?
- **Wrong or missing data**: what happens on a retry, on two requests at once,
  on an order already shipped?
- **Undoing it**: what remains if the feature is removed next year?

## 4. Write it

Red goes to a discussion, with the fields of
`.github/DISCUSSION_TEMPLATE/ideas.yml`. Yellow goes to an issue, with the
fields of `.github/ISSUE_TEMPLATE/feature_request.yml`.

Keep it to one page, in plain words, with the recommendation first. Mark what
you verified in the code and what you assume. Issues are in English; a
discussion may be in Arabic or French.

Show it to the contributor. Post it only when they say so, then tell them the
code waits for the `approved` label.
