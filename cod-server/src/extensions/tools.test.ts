import { describe, expect, it } from "vitest";
import { TOOL_NAMES } from "@/mcp/schemas";
import { TOOL_ANSWER_LIMIT, annotationsOf, answerOf, grantHolds, memberOf, type ExtensionTool } from "./tools";
import type { McpProps } from "@/mcp/props";

const tool = (change: Partial<ExtensionTool> = {}): ExtensionTool => ({
  name: "summary",
  title: "Sales summary",
  description: "The store's sales for a month.",
  route: "POST /summary",
  risk: "read",
  input: { type: "object", properties: {}, additionalProperties: false },
  ...change,
});

const grant = (change: Partial<McpProps> = {}): McpProps => ({ userId: "u1", role: "staff", scopes: [], name: "", email: "lina@shop.dz", ...change });

const json = (body: unknown, status = 200, type = "application/json; charset=utf-8") => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": type } });

describe("the platform's tool names", () => {
  it("can never be an extension's: they have no underscore, and every extension tool is <key>_<name>", () => {
    expect(TOOL_NAMES.length).toBeGreaterThan(50);
    expect(TOOL_NAMES.filter((name) => !/^[a-z][A-Za-z0-9]*$/.test(name))).toEqual([]);
  });
});

describe("annotationsOf", () => {
  it("tells a client how risky the tool is, idempotent only when it reads or says so, open-world only when it says so", () => {
    expect(annotationsOf(tool())).toEqual({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    expect(annotationsOf(tool({ risk: "write" }))).toEqual({ readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
    expect(annotationsOf(tool({ risk: "write", idempotent: true, openWorld: true }))).toEqual({ readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true });
    expect(annotationsOf(tool({ risk: "destructive" }))).toEqual({ readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false });
  });
});

describe("memberOf and grantHolds", () => {
  it("give an admin exactly what the grant names, never every permission", () => {
    expect(memberOf(grant({ role: "admin" })).scopes).toEqual([]);
    expect(grantHolds(grant({ role: "admin" }), "sales-reports:export")).toBe(false);
    expect(memberOf(grant({ role: "admin", scopes: ["sales-reports:view"] })).scopes).toEqual(["sales-reports:view"]);
    expect(grantHolds(grant({ role: "admin", scopes: ["sales-reports:view"] }), "sales-reports:export")).toBe(false);
    expect(grantHolds(grant({ role: "admin", scopes: ["sales-reports:export"] }), "sales-reports:export")).toBe(true);
  });

  it("give staff exactly what the grant names, never every permission", () => {
    expect(memberOf(grant()).scopes).toEqual([]);
    expect(grantHolds(grant(), "sales-reports:view")).toBe(false);
    expect(grantHolds(grant({ scopes: ["sales-reports:view"] }), "sales-reports:view")).toBe(true);
  });

  it("name the member by name, else by email", () => {
    expect(memberOf(grant()).name).toBe("lina@shop.dz");
    expect(memberOf(grant({ name: "Lina" })).name).toBe("Lina");
  });
});

describe("answerOf", () => {
  it("passes a JSON answer on as the result, and no body as null", async () => {
    expect(await answerOf(json({ total: 3 }))).toEqual({ success: true, result: { total: 3 } });
    expect(await answerOf(new Response(null, { status: 204 }))).toEqual({ success: true, result: null });
  });

  it("tells the agent an error's message and code, and only the status when it has none", async () => {
    expect(await answerOf(json({ success: false, error: "Already taken", code: "TAKEN" }, 409))).toEqual({ success: false, error: "Already taken", code: "TAKEN" });
    expect(await answerOf(json({ success: false, error: "" }, 422))).toEqual({ success: false, error: "The extension answered 422" });
    expect(await answerOf(json([1], 400))).toEqual({ success: false, error: "The extension answered 400" });
    expect(await answerOf(json("<html>", 502, "text/html"))).toEqual({ success: false, error: "The extension answered 502" });
  });

  it("refuses an answer that is not JSON, or says it is and is not", async () => {
    expect(await answerOf(json("plain", 200, "text/plain"))).toEqual({ success: false, error: "The extension did not answer JSON" });
    expect(await answerOf(json("{oops", 200))).toEqual({ success: false, error: "The extension did not answer JSON" });
  });

  it("stops reading past the limit, whatever the answer claims", async () => {
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(64 * 1024).fill(32));
      },
    });
    const answer = await answerOf(new Response(endless, { headers: { "content-type": "application/json" } }));
    expect(answer).toEqual({ success: false, error: `The extension answered more than ${TOOL_ANSWER_LIMIT} bytes` });
    expect(pulled).toBeLessThan(10);
    const exact = `"${"a".repeat(TOOL_ANSWER_LIMIT - 2)}"`;
    expect((await answerOf(json(exact))).success).toBe(true);
  });
});
