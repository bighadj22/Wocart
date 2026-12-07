import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineExtension } from "../../../cod-shared/extensions/passport";
import { TOOL_NAMES } from "@/mcp/schemas";
import { checkExtensionTools, defineExtensionTool, extensionToolTables, type ExtensionTool } from "./tools";

const words = (text: string) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const passport = defineExtension({
  key: "sales-reports",
  name: "Sales reports",
  version: "1.2.0",
  publisher: "A store's own developer",
  platform: ">=10.0.0 <11.0.0",
  about: words("Reports on sales"),
  permissions: { view: words("See the reports"), export: words("Export the reports") },
});

const getSummary = defineExtensionTool({
  name: "sales-reports_getSummary",
  title: "Get the sales summary",
  description: "The store's sales for a month.",
  requires: ["sales-reports:view"],
  risk: "read",
  input: { month: z.string().regex(/^\d{4}-\d{2}$/) },
  output: { total: z.number() },
  execute: async ({ month }) => ({ total: month.length }),
});

const withTool = (change: Partial<ExtensionTool>) => [{ passport, tools: [{ ...getSummary, ...change }] }];
const runnable = (built: unknown) => built as { execute: (args: unknown, options: unknown) => Promise<unknown> };

describe("checkExtensionTools", () => {
  it("accepts a well-formed tool, and no tool at all", () => {
    expect(checkExtensionTools([{ passport, tools: [getSummary] }])).toEqual([]);
    expect(checkExtensionTools([{ passport }])).toEqual([]);
  });

  it.each([
    ["without its key's prefix", "getSummary"],
    ["with another key's prefix", "orders_getSummary"],
    ["with nothing after the prefix", "sales-reports_"],
    ["with a hyphen after the prefix", "sales-reports_get-summary"],
  ])("refuses a name %s", (_, name) => {
    expect(checkExtensionTools(withTool({ name }))).toEqual([`Extension "sales-reports", tool ${name}: its name must be "sales-reports_" followed by letters and digits`]);
  });

  it("refuses two tools with one name; across extensions their keys keep them apart", () => {
    expect(checkExtensionTools([{ passport, tools: [getSummary, getSummary] }])).toEqual([expect.stringContaining("another tool has this name")]);
  });

  it("refuses a tool without a title or a description", () => {
    expect(checkExtensionTools(withTool({ title: " " }))).toEqual([expect.stringContaining("it has no title")]);
    expect(checkExtensionTools(withTool({ description: "" }))).toEqual([expect.stringContaining("it has no description")]);
  });

  it("refuses a risk it does not know", () => {
    expect(checkExtensionTools(withTool({ risk: "safe" as never }))).toEqual([expect.stringContaining("its risk must be read, write, destructive")]);
  });

  it("refuses a tool that requires no permission, or one neither the platform's nor its own", () => {
    expect(checkExtensionTools(withTool({ requires: [] }))).toEqual([expect.stringContaining("it must require at least one permission")]);
    expect(checkExtensionTools(withTool({ requires: ["sales-reports:view", "other:view"] }))).toEqual([expect.stringContaining('"other:view" is neither')]);
    expect(checkExtensionTools(withTool({ requires: ["orders:read"] }))).toEqual([]);
  });

  it("can never take a platform tool's name: the platform's names have no underscore", () => {
    expect(TOOL_NAMES.length).toBeGreaterThan(50);
    expect(TOOL_NAMES.filter((name) => !/^[a-z][A-Za-z0-9]*$/.test(name))).toEqual([]);
  });
});

describe("extensionToolTables", () => {
  const tables = (definition: ExtensionTool) => extensionToolTables([{ passport, tools: [definition] }]);

  it("gives nothing for no extension", () => {
    expect(extensionToolTables([])).toEqual({ registry: [], inputs: {}, outputs: {}, titles: {}, annotations: {} });
  });

  it("turns each risk into the hints AI clients frame their confirmations by", () => {
    expect(tables(getSummary).annotations[getSummary.name]).toEqual({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    expect(tables({ ...getSummary, risk: "write" }).annotations[getSummary.name]).toEqual({ readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
    expect(tables({ ...getSummary, risk: "write", idempotent: true, openWorld: true }).annotations[getSummary.name]).toEqual({ readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true });
    expect(tables({ ...getSummary, risk: "destructive" }).annotations[getSummary.name]).toEqual({ readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false });
  });

  it("advertises its title, input, and an output that accepts success and the failure envelope", () => {
    const { titles, inputs, outputs } = tables(getSummary);
    expect(titles).toEqual({ [getSummary.name]: "Get the sales summary" });
    expect(Object.keys(inputs[getSummary.name]!)).toEqual(["month"]);
    expect(outputs[getSummary.name]!.safeParse({ success: true, total: 7 }).success).toBe(true);
    expect(outputs[getSummary.name]!.safeParse({ success: true, total: "7" }).success).toBe(false);
    expect(outputs[getSummary.name]!.safeParse({ success: false, error: "No sales yet" }).success).toBe(true);
  });

  it("gates each tool by the permissions it requires", () => {
    expect(tables(getSummary).registry.map((entry) => entry.requires)).toEqual([["sales-reports:view"]]);
  });

  it("runs with validated input and answers success, a handled failure as given, or an invalid input as a failure", async () => {
    const run = async (definition: ExtensionTool, args: unknown) => {
      const built = runnable(tables(definition).registry[0]!.build({} as never, {} as never, {} as never)[definition.name]);
      return built.execute(args, { toolCallId: "" });
    };
    expect(await run(getSummary, { month: "2026-12" })).toEqual({ success: true, total: 7 });
    expect(await run({ ...getSummary, execute: async () => ({ success: false, error: "No sales yet" }) }, { month: "2026-12" })).toEqual({ success: false, error: "No sales yet" });
    expect(await run(getSummary, { month: "December" })).toEqual({ success: false, error: expect.stringMatching(/^Invalid input: month: /) });
  });

  it("hands the tool the store's database, bindings and the signed-in member", async () => {
    let seen: unknown;
    const spy = { ...getSummary, execute: async (_: unknown, context: unknown) => ((seen = context), {}) };
    const context = { db: { tag: "db" }, env: { tag: "env" }, props: { userId: "u-lina" } };
    const built = runnable(tables(spy).registry[0]!.build(context.db as never, context.env as never, context.props as never)[spy.name]);
    await built.execute({ month: "2026-12" }, { toolCallId: "" });
    expect(seen).toEqual(context);
  });
});
