import assert from "node:assert/strict";
import { test } from "node:test";
import { TOOL_LIMITS, checkTools, defineExtension, defineTool, toolMcpName, toolRoute, toolsFingerprint } from "@wocart/extension";

const words = (text) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const passport = defineExtension({
  key: "studio",
  name: "Studio",
  version: "0.2.0",
  publisher: "Wocart",
  platform: ">=10.5.0",
  about: words("Edit the theme"),
  permissions: { view: words("See the theme"), edit: words("Edit the theme") },
});
const handle = () => ({ body: {} });
const routes = [
  { method: "POST", path: "/draft/ops", permission: "studio:edit", body: "json", handle },
  { method: "POST", path: "/guide", permission: "studio:view", body: "json", handle },
  { method: "GET", path: "/catalog", permission: "studio:view", handle },
  { method: "POST", path: "/pages/:key", permission: "studio:edit", body: "json", handle },
  { method: "POST", path: "/upload", permission: "studio:edit", body: "bytes", handle },
  { method: "POST", path: "/publish", permission: "studio:edit", handle },
];
const input = {
  type: "object",
  properties: {
    revision: { type: "integer", minimum: 0, description: "The draft's revision, from design_get_page." },
    ops: {
      type: "array",
      minItems: 1,
      maxItems: 20,
      items: {
        type: "object",
        properties: { op: { type: "string", enum: ["add", "move"] }, at: { type: "string", maxLength: 120 } },
        required: ["op"],
        additionalProperties: false,
      },
    },
  },
  required: ["revision", "ops"],
  additionalProperties: false,
};
const tool = defineTool({ name: "update_page", title: "Update a page", description: "Apply changes to the draft of one page.", route: "POST /draft/ops", risk: "write", input });
const guide = defineTool({ name: "guide", title: "Read the theme guide", description: "What the theme is and how to fill it.", route: "POST /guide", risk: "read", idempotent: true, input: { type: "object", properties: {}, additionalProperties: false } });
const with_ = (changes) => [{ ...tool, ...changes }];
const refusals = (tools, ownRoutes = routes) => checkTools(passport, ownRoutes, tools);
const refusedWith = (tools, pattern) => {
  const found = refusals(tools);
  assert.ok(found.some((line) => pattern.test(line)), `expected ${pattern} in ${JSON.stringify(found)}`);
  for (const line of found) assert.ok(line.startsWith('Extension "studio", tool '), line);
};

test("accepts well-formed tools, and an extension with none", () => {
  assert.deepEqual(refusals([tool, guide]), []);
  assert.deepEqual(refusals(undefined), []);
  assert.deepEqual(refusals([]), []);
});

test("names a tool for agents as <key>_<name>", () => {
  assert.equal(toolMcpName("studio", "update_page"), "studio_update_page");
  assert.equal(toolMcpName("my-shop", "get"), "my-shop_get");
});

test("refuses a name that is not lowercase words joined by single underscores, or is taken", () => {
  for (const name of ["Update", "update-page", "_update", "update__page", "update_", "9lives", ""]) refusedWith(with_({ name }), /its name must be/);
  refusedWith([tool, { ...tool }], /another tool has this name/);
  refusedWith(with_({ name: `a${"b".repeat(TOOL_LIMITS.mcpName - "studio_a".length + 1)}` }), /longer than 64/);
  assert.deepEqual(refusals(with_({ name: `a${"b".repeat(TOOL_LIMITS.mcpName - "studio_a".length)}` })), []);
});

test("runs only the extension's own JSON routes, without :params", () => {
  refusedWith(with_({ route: "/draft/ops" }), /must be "<METHOD> <path>"/);
  refusedWith(with_({ route: "post /draft/ops" }), /must be "<METHOD> <path>"/);
  refusedWith(with_({ route: "GET /catalog" }), /must be a POST, PUT, PATCH/);
  refusedWith(with_({ route: "DELETE /draft/ops" }), /must be a POST, PUT, PATCH/);
  refusedWith(with_({ route: "POST /draft" }), /not one of this extension's routes/);
  refusedWith(with_({ route: "POST /api/orders" }), /not one of this extension's routes/);
  refusedWith(with_({ route: "POST /api/ext/other/run" }), /not one of this extension's routes/);
  refusedWith(with_({ route: "POST /pages/:key" }), /has :params/);
  refusedWith(with_({ route: "POST /upload" }), /must take a JSON body/);
  refusedWith(with_({ route: "POST /publish" }), /must take a JSON body/);
  assert.equal(toolRoute(tool, routes), routes[0]);
  assert.equal(toolRoute({ route: "POST /nowhere" }, routes), null);
});

test("refuses missing words, an unknown risk, flags that are not booleans and unknown fields", () => {
  refusedWith(with_({ title: "" }), /its title must be text/);
  refusedWith(with_({ title: " Update" }), /its title must not start or end with spaces/);
  refusedWith(with_({ title: "x".repeat(TOOL_LIMITS.title + 1) }), /its title must be at most 80/);
  refusedWith(with_({ description: undefined }), /its description must be text/);
  refusedWith(with_({ description: "x".repeat(TOOL_LIMITS.description + 1) }), /its description must be at most 1000/);
  refusedWith(with_({ risk: "safe" }), /its risk must be one of read, write, destructive/);
  refusedWith(with_({ idempotent: "yes" }), /its idempotent must be true or false/);
  refusedWith(with_({ openWorld: 1 }), /its openWorld must be true or false/);
  refusedWith(with_({ permission: "orders:delete" }), /"permission" is not part of a tool/);
  refusedWith(with_({ execute: () => ({}) }), /"execute" is not part of a tool/);
  assert.deepEqual(refusals("tools"), ['Extension "studio": its tools are a list']);
  assert.match(refusals([42])[0], /tool #1: must be an object/);
});

test(`refuses more than ${TOOL_LIMITS.tools} tools`, () => {
  const many = Array.from({ length: TOOL_LIMITS.tools + 1 }, (_, index) => ({ ...tool, name: `tool_${index}` }));
  assert.ok(refusals(many).some((line) => /declares 33 tools; at most 32/.test(line)));
  assert.deepEqual(refusals(many.slice(1)), []);
});

const schemaWith = (property) => ({ ...input, properties: { ...input.properties, extra: property } });

test("takes only a flat, closed JSON Schema an agent can follow", () => {
  refusedWith(with_({ input: { type: "string" } }), /its input must be an object schema/);
  refusedWith(with_({ input: { ...input, additionalProperties: true } }), /its input must say additionalProperties: false/);
  refusedWith(with_({ input: { type: "object", properties: {} } }), /its input must say additionalProperties: false/);
  refusedWith(with_({ input: { type: "object", additionalProperties: false } }), /must list its properties/);
  refusedWith(with_({ input: { ...input, required: ["revision", "missing"] } }), /requires "missing", which it does not list/);
  refusedWith(with_({ input: { ...input, required: ["ops", "ops"] } }), /lists a property twice/);
  refusedWith(with_({ input: schemaWith({ $ref: "#/x" }) }), /must have a type/);
  refusedWith(with_({ input: schemaWith({ type: "string", oneOf: [] }) }), /uses "oneOf"/);
  refusedWith(with_({ input: schemaWith({ type: "string", minimum: 1 }) }), /uses "minimum", which a string does not take/);
  refusedWith(with_({ input: schemaWith({ type: "null" }) }), /must have a type/);
  refusedWith(with_({ input: { ...input, properties: { ...input.properties, "bad-name": { type: "string" } } } }), /the property "bad-name"/);
});

test("checks every keyword's value, nested ones too", () => {
  refusedWith(with_({ input: schemaWith({ type: "string", minLength: 5, maxLength: 2 }) }), /minLength is above its maxLength/);
  refusedWith(with_({ input: schemaWith({ type: "string", maxLength: -1 }) }), /maxLength must be a whole number/);
  refusedWith(with_({ input: schemaWith({ type: "string", pattern: "(" }) }), /pattern is not a valid regular expression/);
  refusedWith(with_({ input: schemaWith({ type: "string", enum: [] }) }), /enum must be a list of text/);
  refusedWith(with_({ input: schemaWith({ type: "string", enum: ["a", "a"] }) }), /enum lists a value twice/);
  refusedWith(with_({ input: schemaWith({ type: "string", format: "phone" }) }), /format must be one of date, date-time, email, uri/);
  refusedWith(with_({ input: schemaWith({ type: "string", default: 3 }) }), /default must be text/);
  refusedWith(with_({ input: schemaWith({ type: "integer", default: 1.5 }) }), /default must be a whole number/);
  refusedWith(with_({ input: schemaWith({ type: "number", minimum: 3, maximum: 1 }) }), /minimum is above its maximum/);
  refusedWith(with_({ input: schemaWith({ type: "number", maximum: Infinity }) }), /maximum must be a number/);
  refusedWith(with_({ input: schemaWith({ type: "boolean", default: "true" }) }), /default must be true or false/);
  refusedWith(with_({ input: schemaWith({ type: "array", items: { type: "string" }, minItems: 3, maxItems: 1 }) }), /minItems is above its maxItems/);
  refusedWith(with_({ input: schemaWith({ type: "array", items: { type: "object", properties: { a: { type: "string", oneOf: [] } }, additionalProperties: false } }) }), /extra\.items\.a uses "oneOf"/);
  refusedWith(with_({ input: schemaWith({ type: "string", description: "" }) }), /its description must be text/);
  refusedWith(with_({ output: { type: "object", properties: {} } }), /its output must say additionalProperties: false/);
});

test(`refuses a schema deeper than ${TOOL_LIMITS.depth} levels or larger than ${TOOL_LIMITS.schema} characters`, () => {
  const nest = (levels) => (levels === 0 ? { type: "string" } : { type: "object", properties: { a: nest(levels - 1) }, additionalProperties: false });
  assert.deepEqual(refusals(with_({ input: nest(TOOL_LIMITS.depth) })), []);
  refusedWith(with_({ input: nest(TOOL_LIMITS.depth + 1) }), /nests deeper than 6 levels/);
  const list = (levels) => (levels === 0 ? { type: "string" } : { type: "array", items: list(levels - 1) });
  const inList = (levels) => ({ type: "object", properties: { a: list(levels) }, additionalProperties: false });
  assert.deepEqual(refusals(with_({ input: inList(TOOL_LIMITS.depth - 1) })), []);
  refusedWith(with_({ input: inList(TOOL_LIMITS.depth) }), /nests deeper than 6 levels/);
  const big = { type: "object", properties: Object.fromEntries(Array.from({ length: 400 }, (_, index) => [`p${index}`, { type: "string", description: "x".repeat(40) }])), additionalProperties: false };
  refusedWith(with_({ input: big }), /characters of JSON; at most 16384/);
});

test("fingerprints exactly what an owner consents to", async () => {
  const base = await toolsFingerprint(passport, routes, [tool, guide]);
  assert.match(base, /^sha256:[0-9a-f]{64}$/);
  assert.equal(await toolsFingerprint(passport, routes, [guide, tool]), base, "the order tools are listed in");
  const reordered = { ...tool, input: { additionalProperties: false, required: input.required, properties: input.properties, type: "object" } };
  assert.equal(await toolsFingerprint(passport, routes, [reordered, guide]), base, "the order of keys");
  assert.equal(await toolsFingerprint({ ...passport, version: "0.3.0" }, routes, [tool, guide]), base, "a new version that changes no tool");
  const changed = [
    [{ ...passport, key: "other" }, routes, [tool, guide]],
    [passport, routes, [{ ...tool, description: "Apply changes to every page." }, guide]],
    [passport, routes, [{ ...tool, title: "Change a page" }, guide]],
    [passport, routes, [{ ...tool, risk: "destructive" }, guide]],
    [passport, routes, [{ ...tool, idempotent: true }, guide]],
    [passport, routes, [{ ...tool, openWorld: true }, guide]],
    [passport, routes, [{ ...tool, input: schemaWith({ type: "string" }) }, guide]],
    [passport, routes, [{ ...tool, output: input }, guide]],
    [passport, routes, [{ ...tool, route: "POST /guide" }, guide]],
    [passport, routes.map((route) => (route.path === "/draft/ops" ? { ...route, permission: "studio:view" } : route)), [tool, guide]],
    [passport, routes, [tool]],
    [passport, routes, [tool, guide, { ...guide, name: "guide_two" }]],
  ];
  for (const [index, [ownPassport, ownRoutes, tools]] of changed.entries()) {
    assert.notEqual(await toolsFingerprint(ownPassport, ownRoutes, tools), base, `change ${index}`);
  }
});
