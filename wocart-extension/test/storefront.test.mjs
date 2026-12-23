import assert from "node:assert/strict";
import { test } from "node:test";
import { BLOCK_LIMITS, checkStorefrontBlocks, descriptionProblem, formFields, isBlockLink } from "@wocart/extension";

const words = (text) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const render = () => null;
const run = () => [];
const actions = { points: { proof: "order", fields: { note: { type: "text" } }, run } };
const rules = { actions, mediaOrigin: "https://media.shop.dz" };
const image = { key: "products/robe", url: "https://media.shop.dz/products/robe", width: 10, height: 10 };
const problem = (...nodes) => descriptionProblem(nodes, rules);

const GOOD = [
  { type: "heading", text: "Sizes" },
  { type: "text", text: "In centimetres", muted: true },
  { type: "list", items: ["Measure the chest"], numbered: true },
  { type: "table", caption: "Women", head: ["Size", "Chest"], rows: [["S", "88"], ["M", ""]] },
  { type: "image", image, alt: "" },
  { type: "link", label: "All sizes", href: "/pages/sizes", look: "button" },
  { type: "notice", text: "Between two sizes, take the larger", tone: "info" },
  { type: "details", title: "How to measure", content: [{ type: "text", text: "Stand straight" }] },
  { type: "form", action: "points", labels: { orderNumber: "Order", phone: "Phone", note: "Note" }, submit: "See my points" },
];

test("accepts blocks a store can place, and names what is wrong with any other", () => {
  assert.deepEqual(checkStorefrontBlocks(undefined), []);
  assert.deepEqual(checkStorefrontBlocks({ "size-guide": { label: words("Size guide"), about: words("A table"), needs: "product", render, actions } }), []);
  const one = (block) => checkStorefrontBlocks({ block });
  const action = (declared) => one({ label: words("x"), render, actions: { go: declared } });
  for (const [given, expected] of [
    [checkStorefrontBlocks([]), ["its storefront blocks are { name: block }"]],
    [checkStorefrontBlocks({ Size: { label: words("x"), render } }), ['its storefront block "Size" must be named with 1–48 lowercase letters, digits and single hyphens, starting with a letter']],
    [one(null), ['its storefront block "block" is { label, render }']],
    [one({ label: { en: "x", ar: "س" }, render }), ['its storefront block "block" has no fr text']],
    [one({ label: words("x"), about: "x", render }).length, 3],
    [one({ label: words("x") }), ['its storefront block "block" has no render function']],
    [one({ label: words("x"), render, needs: "cart" }), ['its storefront block "block" needs "product" or nothing']],
    [one({ label: words("x"), render, script: "https://evil.dz/x.js" }), ['its storefront block "block" has "script", which a block does not take']],
    [one({ label: words("x"), render, actions: [] }), ["its storefront block \"block\"'s actions are { name: action }"]],
    [action({}), ['its storefront block "block", action "go" has no run function']],
    [action({ run, proof: "phone" }), ['its storefront block "block", action "go": its proof is "order" or left out']],
    [action({ run, fields: [] }), ['its storefront block "block", action "go": its fields are { name: { type } }']],
    [action({ run, fields: { card: { type: "password" } } }), ['its storefront block "block", action "go": its field "card" must have a type: text, phone, email, number']],
    [action({ run, proof: "order", fields: { phone: { type: "phone" } } }), ['its storefront block "block", action "go": "phone" is the proof\'s own field']],
    [action({ run, fields: { note: { type: "text", maxLength: 1001 } } }), ['its storefront block "block", action "go": its field "note" may be 1 to 1000 characters long']],
    [action({ run, fields: { note: { type: "text", maxLength: 0 } } }).length, 1],
    [action({ run, fields: { note: { type: "text", maxLength: 1000 } } }), []],
    [action({ run, fields: { count: { type: "number", maxLength: 5 } } }).length, 1],
    [action({ run, fields: { "Bad name": { type: "text" } } }).length, 1],
    [checkStorefrontBlocks(Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`b${i}`, { label: words("x"), render }]))), ["it declares 11 storefront blocks; at most 10"]],
    [one({ label: words("x"), render, actions: Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`a${i}`, { run }])) }), ['its storefront block "block" has 6 actions; at most 5']],
    [action({ run, fields: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`f${i}`, { type: "text" }])) }), ['its storefront block "block", action "go" has 11 fields; at most 10']],
  ]) assert.deepEqual(given, expected);
});

test("a form has the proof's fields first, then its own", () => {
  assert.deepEqual(Object.keys(formFields(actions.points)), ["orderNumber", "phone", "note"]);
  assert.deepEqual(Object.keys(formFields({ fields: { note: { type: "text" } } })), ["note"]);
  assert.deepEqual(formFields({}), {});
});

test("sends shoppers only to the store or an https address", () => {
  for (const href of ["/", "/products/robe?x=1#y", "https://maison.dz/a", "https://wa.me/213551234567"]) assert.equal(isBlockLink(href), true, href);
  for (const href of ["//evil.dz", "/\\evil.dz", "\\\\evil.dz", "javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "java\nscript:alert(1)", "data:text/html,x", "http://shop.dz", "https:evil.dz", "https://a:b@evil.dz", "https://maison.dz@evil.dz", "products", "", "/a b", "/\u0000", `/${"a".repeat(2000)}`, 5, null]) {
    assert.equal(isBlockLink(href), false, String(href));
  }
});

test("lets the theme draw every kind of node", () => {
  assert.equal(descriptionProblem(GOOD, rules), null);
  assert.equal(descriptionProblem([], rules), null);
});

test("refuses what the theme must never be handed, saying where it is", () => {
  assert.equal(descriptionProblem("<b>x</b>", rules), "a block describes a list of nodes");
  assert.equal(problem({ type: "html", html: "<script>" }), 'node 1 is a "html", which is not a node');
  assert.equal(problem(GOOD[0], { type: "text", text: "x", html: "<b>" }), 'node 2 has "html", which a text does not take');
  for (const node of GOOD) assert.match(problem({ ...node, style: "position:fixed" }), /has "style", which a/, node.type);
  assert.equal(problem({ type: "image", image: { ...image, url: "https://evil.dz/pixel.gif" }, alt: "" }), "node 1 is not one of the store's own pictures");
  assert.equal(problem({ type: "image", image: { ...image, url: "https://media.shop.dz.evil.dz/x" }, alt: "" }), "node 1 is not one of the store's own pictures");
  assert.match(problem({ type: "link", label: "x", href: "javascript:alert(1)" }), /^node 1 leads to "javascript:alert\(1\)"/);
  assert.equal(problem({ type: "form", action: "toString", labels: {}, submit: "Go" }), 'node 1 posts to "toString", which is not one of the block\'s actions');
  assert.equal(problem({ type: "form", action: "points", labels: { orderNumber: "Order", note: "Note" }, submit: "Go" }), 'node 1 has no label for "phone"');
  assert.equal(problem({ type: "form", action: "points", labels: { orderNumber: "Order", phone: "Phone", note: "Note" }, submit: " " }), "node 1 needs the words of its button");
  const inside = (node) => problem({ type: "details", title: "x", content: [node] });
  assert.equal(inside(GOOD[7]), "node 1, node 1 is inside another details");
  assert.equal(inside(GOOD[8]), "node 1, node 1 is a form inside a details");
  assert.match(inside({ type: "link", label: "x", href: "//evil.dz" }), /^node 1, node 1 leads to/);
  for (const node of [null, "x", {}, { type: "heading", text: "" }, { type: "heading", text: "x".repeat(201) }, { type: "text", text: "x".repeat(2001) }, { type: "text", text: "x", muted: "yes" }, { type: "list", items: [] }, { type: "list", items: [" "] }, { type: "table", head: ["a"], rows: [["a", "b"]] }, { type: "table", head: [], rows: [[]] }, { type: "table", head: ["a"], rows: [] }, { type: "table", head: ["a"], rows: [[1]] }, { type: "table", caption: "", head: ["a"], rows: [["b"]] }, { type: "image", image, alt: null }, { type: "link", label: "", href: "/" }, { type: "link", label: "x", href: "/", look: "huge" }, { type: "notice", text: "x", tone: "red" }, { type: "details", title: "", content: [GOOD[0]] }, { type: "details", title: "x", content: [] }]) {
    assert.equal(typeof problem(node), "string", JSON.stringify(node));
  }
});

test("refuses a block too large for a page", () => {
  const text = { type: "text", text: "x" };
  assert.equal(problem(...Array.from({ length: BLOCK_LIMITS.nodes }, () => text)), null);
  assert.equal(problem(...Array.from({ length: BLOCK_LIMITS.nodes + 1 }, () => text)), "it describes more than 60 nodes");
  assert.equal(problem({ type: "details", title: "x", content: Array.from({ length: BLOCK_LIMITS.nodes }, () => text) }), "it describes more than 60 nodes");
  assert.equal(problem(...Array.from({ length: 40 }, () => ({ type: "text", text: "س".repeat(1000) }))), "it describes more than 64 KB");
});

test("holds each list, table and picture to its own limits, and takes one just within them", () => {
  const { items, columns, rows, label } = BLOCK_LIMITS;
  const many = (length, value) => Array.from({ length }, () => value);
  const table = (width, height, cell = "x") => ({ type: "table", head: many(width, "h"), rows: many(height, many(width, cell)) });
  for (const node of [{ type: "list", items: many(items, "x") }, table(columns, 1), table(1, rows), table(1, 1, "x".repeat(label))]) assert.equal(problem(node), null, JSON.stringify(node).slice(0, 60));
  for (const [node, expected] of [
    [{ type: "list", items: many(items + 1, "x") }, /needs 1 to 60 items/],
    [{ type: "list", items: ["x"], numbered: "yes" }, /needs 1 to 60 items/],
    [table(columns + 1, 1), /needs a head of 1 to 12 texts/],
    [table(1, rows + 1), /needs 1 to 60 rows/],
    [table(1, 1, "x".repeat(label + 1)), /needs 1 to 60 rows/],
    [{ type: "image", image: { url: image.url }, alt: "" }, /is not one of the store's own pictures/],
    [{ type: "image", image, alt: "x".repeat(label + 1) }, /needs an alt text/],
  ]) assert.match(problem(node), expected);
});
