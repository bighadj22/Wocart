import {
  McpServer,
  type StandardSchemaWithJSON,
  type ToolAnnotations,
} from "@modelcontextprotocol/server";
import {
  createMcpHandler,
  getMcpAuthContext,
  type CreateMcpHandlerOptions,
} from "agents/mcp/server";
import { z } from "zod";
import { tool as aiTool, type Tool } from "ai";
import type { Env } from "@/types/env";
import { actorOf, type McpProps } from "./props";
import { buildToolsForUser } from "./registry";
import { TOOL_SCHEMAS, TOOL_META, TOOL_OUTPUT_SCHEMAS } from "./schemas";
import { TOOL_ANNOTATIONS } from "./annotations";
import { TOOL_TITLES } from "./tool-titles";
import { checkMcpRateLimit, readClientMeta, type ClientMeta } from "./request-context";
import { executeMcpTool, redactForAudit, type McpActor } from "./execute-tool";
import { getDb } from "@/db";
import { ACTIONS, logActivity } from "@/lib/activity";
import { EXTENSION_AGENT_TOOLS, EXTENSION_PACKAGES } from "@/extensions";
import { agentToolsFor, type AgentTool, type PreparedExtension } from "@/extensions/tools";
import type { ExtensionPackage } from "../../../cod-shared/extensions/verified";
import { readToolSettings } from "../../../cod-shared/extensions/tool-settings";
import { liveGrant } from "./live-grant";

interface ToolRegistration {
  db: ReturnType<typeof getDb>;
  actor: McpActor;
  name: string;
  tool: Tool;
  /** Worker env — reaches the RATE_LIMIT KV binding for the call-rate guard. */
  env: Env;
  /** Rate-limit fallback identity when the client sends no subject hint. */
  fallbackSubject: string;
  /** How a tool outside the platform's tables is described (an extension's). */
  descriptor?: {
    title: string;
    description: string;
    annotations: ToolAnnotations;
    inputSchema: StandardSchemaWithJSON;
    outputSchema: z.ZodType;
  };
  /** More fields for every audit row of this tool. */
  audit?: Record<string, unknown>;
}

/** The extensions' tools this server may offer, and where their packages came from. */
export interface ExtensionTools {
  readonly prepared: readonly PreparedExtension[];
  readonly packages: ReadonlyMap<string, ExtensionPackage>;
}

const BUILT_IN: ExtensionTools = { prepared: EXTENSION_AGENT_TOOLS, packages: EXTENSION_PACKAGES };

/**
 * Build a fresh stateless MCP server for one request, registering exactly the
 * tools the verified identity's OAuth scopes allow (registration-time gating —
 * the client's model never sees a tool it cannot run).
 *
 * Identity is read from `getMcpAuthContext().props`, populated by the
 * `@cloudflare/workers-oauth-provider` verified context (the props set at
 * `completeAuthorization`). When no verified identity is present the server
 * registers zero tools — fail closed by construction.
 *
 * The grant is read against the member as they stand now (`liveGrant`): a
 * member turned off or removed gets zero tools, and a permission taken away
 * leaves the grant, though its token lives on until it expires.
 *
 * Extensions' tools join behind the store owner's switch, read once per
 * request, and only those whose route permission the grant holds.
 */
export async function createCodMcpServer(env: Env, extensions: ExtensionTools = BUILT_IN): Promise<McpServer> {
  const server = new McpServer({ name: "CodFlow CRM", version: "1.0.0" });

  const verified = getMcpAuthContext()?.props as McpProps | undefined;
  if (!verified) {
    return server;
  }
  const props = await liveGrant(env.DB, verified);
  if (!props) {
    return server;
  }

  const db = getDb(env.DB);
  const { id, name, role } = actorOf(props);
  const actor: McpActor = { id, name, role };

  const tools = buildToolsForUser(env, props);
  for (const [name, tool] of Object.entries(tools)) {
    registerTool(server, {
      db,
      actor,
      name,
      tool,
      env,
      fallbackSubject: props.userId,
    });
  }

  const agentTools =
    extensions.prepared.length === 0
      ? []
      : await agentToolsFor({
          prepared: extensions.prepared,
          settings: await readToolSettings(env.DB),
          packages: extensions.packages,
          grant: props,
        });
  for (const entry of agentTools) {
    registerTool(server, {
      db,
      actor,
      name: entry.name,
      tool: extensionTool(entry, env, props),
      env,
      fallbackSubject: props.userId,
      descriptor: {
        title: entry.title,
        description: entry.description,
        annotations: entry.annotations,
        inputSchema: entry.input as StandardSchemaWithJSON,
        outputSchema: entry.output,
      },
      audit: { extension: entry.extension },
    });
  }

  return server;
}

function extensionTool(entry: AgentTool, env: Env, grant: McpProps): Tool {
  return aiTool({
    description: entry.description,
    inputSchema: entry.input,
    execute: (args: unknown) => entry.call(args, env, grant),
  }) as Tool;
}

/** Client hints as audit-row fields — short anonymized ids, correlation only. */
function clientMetaAuditFields(clientMeta: ClientMeta): Record<string, string> {
  return {
    ...(clientMeta.subject !== undefined ? { clientSubject: clientMeta.subject } : {}),
    ...(clientMeta.session !== undefined ? { clientSession: clientMeta.session } : {}),
  };
}

function registerTool(server: McpServer, registration: ToolRegistration): void {
  const { db, actor, name, tool, env, fallbackSubject, descriptor, audit } = registration;
  const description =
    descriptor?.description ?? (typeof tool.description === "string" ? tool.description : `Tool: ${name}`);
  const inputSchema = descriptor?.inputSchema ?? z.object(TOOL_SCHEMAS[name] ?? {});
  // Client-specific tool-descriptor extensions (e.g. ChatGPT's
  // openai/fileParams) — absent for tools without an entry in TOOL_META.
  const toolMeta = descriptor ? undefined : TOOL_META[name];
  // Advertised output contract — structuredContent on every result is
  // validated against this in executeMcpTool.
  const outputSchema = descriptor?.outputSchema ?? TOOL_OUTPUT_SCHEMAS[name];

  server.registerTool(
    name,
    {
      description,
      // Human-readable name shown in client UIs; behavior hints that drive
      // client confirmation/safety framing (derived in ./annotations.ts).
      title: descriptor?.title ?? TOOL_TITLES[name] ?? name,
      annotations: descriptor?.annotations ?? TOOL_ANNOTATIONS[name],
      inputSchema,
      ...(outputSchema ? { outputSchema } : {}),
      ...(toolMeta ? { _meta: toolMeta } : {}),
    },
    async (args, ctx) => {
      // Client hints (openai/subject, openai/session) — correlation only,
      // never authorization. Subject keys the per-user rate counter.
      const clientMeta = readClientMeta(ctx);
      const rate = await checkMcpRateLimit(env.RATE_LIMIT, clientMeta.subject ?? fallbackSubject);
      if (!rate.allowed) {
        await logActivity(
          db,
          actor,
          ACTIONS.MCP_TOOL_CALLED,
          { type: "tool", id: name, label: name },
          {
            ...audit,
            via: "mcp",
            args: redactForAudit(args),
            ok: false,
            error: `rate_limited (retry in ${rate.retryAfterSeconds}s)`,
            ...clientMetaAuditFields(clientMeta),
          },
        );
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                success: false,
                error:
                  `Rate limit exceeded — too many tool calls for this user. ` +
                  `Wait ${rate.retryAfterSeconds} seconds, then retry.`,
              }),
            },
          ],
          isError: true,
        };
      }

      // Every tool executes through the shared wrapper — destructive ones
      // included. Human confirmation is the CLIENT's documented job: ChatGPT
      // (and comparable clients) require merchant approval before write
      // actions, framed by our destructiveHint annotations; the server's
      // safety surface is scope gating + validation + the audit trail.
      return executeMcpTool({
        db,
        actor,
        name,
        tool,
        args,
        ...(Object.keys(clientMeta).length > 0 ? { clientMeta } : {}),
        ...(descriptor ? { outputSchema: descriptor.outputSchema } : {}),
        ...(audit ? { audit } : {}),
      });
    },
  );
}

/**
 * Create the stateless SDK v2 handler for this Worker.
 *
 * Identity is supplied by the OAuthProvider's verified context on each request
 * (`ctx.props` → `getMcpAuthContext()`); the handler is built per request to
 * capture `env`. `legacy: "stateless"` also serves clients that still open
 * with the 2025 `initialize` handshake (Manus): "reject" answered them 400.
 * That lane cannot send server-to-client requests, and no tool makes one.
 */
export function createCodMcpHandler(env: Env) {
  return createMcpHandler(
    () => createCodMcpServer(env),
    {
      route: "/mcp",
      legacy: "stateless",
      // Browser Origin validation is wired in Slice 9.
      allowedOriginHostnames: "*",
    } satisfies CreateMcpHandlerOptions,
  );
}
