/**
 * Where an extension's MCP tools join the store (experimental). A tool runs
 * one of its extension's JSON routes (`@wocart/extension`'s `checkTools`), so
 * an agent never does more than the route lets the member it acts for do.
 *
 * An agent sees an extension's tool only when all of these hold, read afresh
 * for every request:
 *   - the extension itself is on (`standingOf`);
 *   - the extension's tools are on (`toolsAreOn`): the owner turned them on
 *     for exactly this tool list, or the extension is verified and the owner
 *     did not turn them off;
 *   - the member who connected the agent is still active (`liveGrant`);
 *   - the grant holds the route's permission, admin or not.
 * A call sends the input, checked against the tool's schema and the route's
 * body limit, as the route's body: no header, cookie or token of the agent's
 * request reaches the extension.
 */
import { z } from "zod";
import type { ToolAnnotations } from "@modelcontextprotocol/server";
import type { Env } from "@/types/env";
import type { McpProps } from "@/mcp/props";
import { hasPermission } from "../../../cod-shared/rbac/utils";
import type { ExtensionPassport } from "../../../cod-shared/extensions/passport";
import type { ExtensionPackage } from "../../../cod-shared/extensions/verified";
import { toolsAreOn, type ToolSetting } from "../../../cod-shared/extensions/tool-settings";
import { checkTools, toolMcpName, toolRoute, toolsFingerprint, type ExtensionTool, type ToolObjectSchema } from "../../../wocart-extension/src/tools";
import { standingOf, NO_STATE, type ExtensionState } from "../../../cod-shared/extensions/state";
import type { EventHandlers } from "../../../wocart-extension/src/events";
import type { ExtensionSchedules } from "../../../wocart-extension/src/schedules";
import { builtExtension, type BuiltExtension } from "./gate";
import { bodyLimit, runRoute, type ExtensionRoute } from "./routes";

export { defineTool, type ExtensionTool, type ToolRisk } from "../../../wocart-extension/src/tools";

interface WithTools {
  readonly passport: ExtensionPassport;
  readonly routes?: readonly ExtensionRoute[];
  readonly tools?: readonly ExtensionTool[];
  readonly events?: EventHandlers;
  readonly schedules?: ExtensionSchedules;
}

/** The most of a route's answer an agent is given. */
export const TOOL_ANSWER_LIMIT = 256 * 1024;

/** Every reason these tools are refused; empty when the server accepts them. The platform's tool names have no underscore, so none is `<key>_…`. */
export const checkExtensionTools = (extensions: readonly WithTools[]): string[] =>
  extensions.flatMap(({ passport, routes = [], tools }) => checkTools(passport, routes, tools));

export function annotationsOf(tool: ExtensionTool): ToolAnnotations {
  const readOnly = tool.risk === "read";
  return {
    readOnlyHint: readOnly,
    destructiveHint: tool.risk === "destructive",
    idempotentHint: readOnly || tool.idempotent === true,
    openWorldHint: tool.openWorld === true,
  };
}

const schemaOf = (schema: ToolObjectSchema): z.ZodType => z.fromJSONSchema(schema as unknown as Parameters<typeof z.fromJSONSchema>[0]);

/** What a call answers: the route's JSON on success, else what went wrong. */
export type ToolAnswer = { readonly success: true; readonly result: unknown } | { readonly success: false; readonly error: string; readonly code?: string };

const outputOf = (tool: ExtensionTool): z.ZodType =>
  z.union([
    z.object({ success: z.literal(true).describe("The call succeeded"), result: tool.output ? schemaOf(tool.output) : z.unknown() }),
    z.object({
      success: z.literal(false).describe("The call failed"),
      error: z.string().describe("What went wrong; fix the input and retry when it says how"),
      code: z.string().optional(),
    }),
  ]);

/** One extension tool as the MCP server registers it. */
export interface AgentTool {
  readonly name: string;
  readonly extension: string;
  readonly title: string;
  readonly description: string;
  readonly annotations: ToolAnnotations;
  readonly risk: ExtensionTool["risk"];
  /** The route it runs, under `/api/ext/<key>`. */
  readonly method: string;
  readonly path: string;
  readonly input: z.ZodType;
  readonly output: z.ZodType;
  /** The route's permission, which the grant must hold. */
  readonly permission: string;
  readonly call: (args: unknown, env: Env, grant: McpProps) => Promise<ToolAnswer>;
}

export interface PreparedExtension {
  readonly passport: ExtensionPassport;
  readonly built: BuiltExtension;
  readonly tools: readonly AgentTool[];
  readonly fingerprint: () => Promise<string>;
}

const once = <T>(make: () => Promise<T>): (() => Promise<T>) => {
  let made: Promise<T> | undefined;
  return () => (made ??= make());
};

/** The member the route runs for, holding only what they granted their agent. */
export const memberOf = (grant: McpProps) => ({
  id: grant.userId,
  name: grant.name || grant.email,
  email: grant.email,
  role: grant.role,
  scopes: [...grant.scopes],
});

/** Whether a grant lets its agent use a route's permission. */
export const grantHolds = (grant: McpProps, permission: string): boolean =>
  hasPermission(memberOf(grant).scopes, permission);

async function readAnswer(response: Response): Promise<{ ok: true; text: string } | { ok: false }> {
  const reader = response.body?.getReader();
  if (!reader) return { ok: true, text: "" };
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > TOOL_ANSWER_LIMIT) {
      await reader.cancel();
      return { ok: false };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(bytes) };
}

/** The route's answer as the agent is told it. */
export async function answerOf(response: Response): Promise<ToolAnswer> {
  const read = await readAnswer(response);
  if (!read.ok) return { success: false, error: `The extension answered more than ${TOOL_ANSWER_LIMIT} bytes` };
  let body: unknown = null;
  if (read.text !== "") {
    if (!/^application\/json\b/i.test(response.headers.get("content-type") ?? "")) {
      return response.ok ? { success: false, error: "The extension did not answer JSON" } : { success: false, error: `The extension answered ${response.status}` };
    }
    try {
      body = JSON.parse(read.text);
    } catch {
      return { success: false, error: "The extension did not answer JSON" };
    }
  }
  if (response.ok) return { success: true, result: body };
  const shaped = body && typeof body === "object" && !Array.isArray(body) ? (body as { error?: unknown; code?: unknown }) : {};
  return {
    success: false,
    error: typeof shaped.error === "string" && shaped.error !== "" ? shaped.error : `The extension answered ${response.status}`,
    ...(typeof shaped.code === "string" ? { code: shaped.code } : {}),
  };
}

const issuesOf = (error: z.ZodError) => error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ");

function prepareTool(built: BuiltExtension, routes: readonly ExtensionRoute[], tool: ExtensionTool): AgentTool {
  const { passport } = built;
  const route = toolRoute(tool, routes);
  if (!route) throw new Error(`Extension "${passport.key}", tool ${tool.name}: its route is not one of the extension's`);
  const input = schemaOf(tool.input);
  const limit = bodyLimit(route);
  return {
    name: toolMcpName(passport.key, tool.name),
    extension: passport.key,
    title: tool.title,
    description: tool.description,
    annotations: annotationsOf(tool),
    risk: tool.risk,
    method: route.method,
    path: route.path,
    input,
    output: outputOf(tool),
    permission: route.permission,
    call: async (args, env, grant) => {
      if (!grantHolds(grant, route.permission)) return { success: false, error: "This connection may not use this tool" };
      const parsed = input.safeParse(args ?? {});
      if (!parsed.success) return { success: false, error: `Invalid input: ${issuesOf(parsed.error)}` };
      const text = JSON.stringify(parsed.data);
      if (new TextEncoder().encode(text).byteLength > limit) return { success: false, error: `The input is larger than ${limit} bytes` };
      const response = await runRoute({
        built,
        route,
        env,
        member: memberOf(grant),
        origin: "agent",
        url: new URL(`/api/ext/${passport.key}${route.path}`, URL.canParse(env.WORKER_SELF_URL ?? "") ? env.WORKER_SELF_URL : "http://localhost"),
        params: {},
        headers: new Headers({ "content-type": "application/json" }),
        body: JSON.parse(text),
      });
      return answerOf(response);
    },
  };
}

/** Each extension's tools, ready to register, and the fingerprint its owner consents to (worked out on first use). */
export function prepareExtensionTools(extensions: readonly WithTools[], packages: ReadonlyMap<string, ExtensionPackage> = new Map()): readonly PreparedExtension[] {
  return extensions
    .filter(({ tools }) => (tools?.length ?? 0) > 0)
    .map((extension) => {
      const { passport, routes = [], tools = [] } = extension;
      const built = builtExtension(extension, packages.get(passport.key));
      return { passport, built, tools: tools.map((tool) => prepareTool(built, routes, tool)), fingerprint: once(() => toolsFingerprint(passport, routes, tools)) };
    });
}

export interface ToolsForInput {
  readonly prepared: readonly PreparedExtension[];
  readonly settings: ReadonlyMap<string, ToolSetting>;
  /** Each extension's own state: one that is off offers no tool. */
  readonly states: ReadonlyMap<string, ExtensionState>;
  readonly grant: McpProps;
}

/** The extension tools this grant's agent may see and call now. */
export async function agentToolsFor({ prepared, settings, states, grant }: ToolsForInput): Promise<AgentTool[]> {
  const visible: AgentTool[] = [];
  for (const extension of prepared) {
    const { verified, grants } = extension.built;
    if (standingOf(states.get(extension.passport.key) ?? NO_STATE, verified, grants) !== "on") continue;
    const on = toolsAreOn({
      verified,
      setting: settings.get(extension.passport.key) ?? null,
      fingerprint: await extension.fingerprint(),
    });
    if (!on) continue;
    visible.push(...extension.tools.filter((tool) => grantHolds(grant, tool.permission)));
  }
  return visible;
}
