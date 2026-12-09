/**
 * Where an extension's MCP tools join the store's (experimental). A tool is
 * named `<key>_<name>`, requires at least one permission (the platform's or
 * its extension's own), and declares its risk; it reaches an AI agent only
 * when the signed-in member holds every permission it requires, through the
 * same registry, validation, rate limit and audit trail as the platform's tools.
 * It runs with the extension's `ctx`, acting for that member as their agent.
 */
import { tool } from "ai";
import { z } from "zod";
import type { ToolAnnotations } from "@modelcontextprotocol/server";
import type { AppDb } from "@/db";
import type { Env } from "@/types/env";
import { actorOf, type McpProps } from "@/mcp/props";
import { toolOutput } from "@/lib/tool-output-schema";
import { ALL_SCOPES } from "../../../cod-shared/rbac/scopes";
import { permissionsOf, type ExtensionPassport } from "../../../cod-shared/extensions/passport";
import { extensionContext, redactSecrets, type ExtensionContext } from "./context";
import { extensionFailure } from "./routes";

/** `read` changes nothing; `write` changes the store; `destructive` deletes or cannot be undone. */
export type ToolRisk = "read" | "write" | "destructive";

export interface ExtensionTool<Input extends z.ZodRawShape = z.ZodRawShape> {
  /** `<key>_<name>`: letters and digits after the underscore. */
  readonly name: string;
  readonly title: string;
  /** What the tool does and when an agent should use it. */
  readonly description: string;
  /** Every permission a member needs for an agent to see the tool. */
  readonly requires: readonly string[];
  readonly risk: ToolRisk;
  /** Safe to repeat with the same input. Read tools always are. */
  readonly idempotent?: boolean;
  /** Reaches outside the store (another service, the open internet). */
  readonly openWorld?: boolean;
  readonly input: Input;
  /** What a successful call returns besides `success: true`. */
  readonly output?: z.ZodRawShape;
  /** Gets the input already validated; returns `{ ...payload }`, or `{ success: false, error }` for a failure the agent can act on. */
  readonly execute: (input: z.infer<z.ZodObject<Input>>, ctx: ExtensionContext) => Promise<Record<string, unknown>>;
}

export const defineExtensionTool = <Input extends z.ZodRawShape>(definition: ExtensionTool<Input>): ExtensionTool => definition as unknown as ExtensionTool;

interface WithTools {
  readonly passport: ExtensionPassport;
  readonly tools?: readonly ExtensionTool[];
}

const NAME_AFTER_KEY = /^[A-Za-z][A-Za-z0-9]*$/;
const RISKS: readonly ToolRisk[] = ["read", "write", "destructive"];

/** Every reason these tools are refused; empty when the server accepts them. The platform's own tool names have no underscore, so none can clash with `<key>_…`. */
export function checkExtensionTools(extensions: readonly WithTools[]): string[] {
  const refusals: string[] = [];
  const taken = new Set<string>();
  for (const { passport, tools = [] } of extensions) {
    const allowed = new Set<string>([...ALL_SCOPES, ...permissionsOf(passport)]);
    const prefix = `${passport.key}_`;
    for (const definition of tools) {
      const name = `Extension "${passport.key}", tool ${definition.name}`;
      const refuse = (problem: string) => refusals.push(`${name}: ${problem}`);
      if (!definition.name.startsWith(prefix) || !NAME_AFTER_KEY.test(definition.name.slice(prefix.length))) refuse(`its name must be "${prefix}" followed by letters and digits`);
      if (taken.has(definition.name)) refuse("another tool has this name");
      taken.add(definition.name);
      if (!definition.title?.trim()) refuse("it has no title");
      if (!definition.description?.trim()) refuse("it has no description");
      if (!RISKS.includes(definition.risk)) refuse(`its risk must be ${RISKS.join(", ")}`);
      if (definition.requires.length === 0) refuse("it must require at least one permission");
      for (const permission of definition.requires.filter((permission) => !allowed.has(permission))) {
        refuse(`"${permission}" is neither the platform's nor one this extension declares`);
      }
    }
  }
  return refusals;
}

function annotationsOf(definition: ExtensionTool): ToolAnnotations {
  const readOnly = definition.risk === "read";
  return {
    readOnlyHint: readOnly,
    destructiveHint: definition.risk === "destructive",
    idempotentHint: readOnly || definition.idempotent === true,
    openWorldHint: definition.openWorld === true,
  };
}

/** The `ctx` a tool runs with: the extension's, for the member who connected the agent. */
export function toolContext(passport: ExtensionPassport, env: Env, props: McpProps): Promise<ExtensionContext> {
  const actor = actorOf(props);
  return extensionContext({ passport, env, origin: "agent", member: { id: actor.id, name: actor.name, email: props.email, role: actor.role, scopes: actor.scopes } });
}

function asAgentTool(definition: ExtensionTool, passport: ExtensionPassport, env: Env, props: McpProps) {
  const input = z.object(definition.input);
  return tool({
    description: definition.description,
    inputSchema: input,
    execute: async (args: unknown) => {
      const parsed = input.safeParse(args);
      if (!parsed.success) return { success: false, error: `Invalid input: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ")}` };
      try {
        const result = await definition.execute(parsed.data, await toolContext(passport, env, props));
        if (result?.success === false) return { success: false, error: redactSecrets(passport, env, String(result.error)) };
        return { success: true, ...result };
      } catch (error) {
        return { success: false, error: extensionFailure(passport, env, error, `tool ${definition.name}`).message };
      }
    },
  });
}

/** The extensions' share of each table the MCP server reads by tool name. */
export function extensionToolTables(extensions: readonly WithTools[]) {
  const owned = extensions.flatMap(({ passport, tools = [] }) => tools.map((definition) => ({ passport, definition })));
  const definitions = owned.map(({ definition }) => definition);
  return {
    registry: owned.map(({ passport, definition }) => ({
      requires: [...definition.requires],
      build: (_db: AppDb, env: Env, props: McpProps) => ({ [definition.name]: asAgentTool(definition, passport, env, props) }),
    })),
    inputs: Object.fromEntries(definitions.map((definition) => [definition.name, definition.input])) as Record<string, z.ZodRawShape>,
    outputs: Object.fromEntries(definitions.map((definition) => [definition.name, toolOutput(definition.output ?? {})])) as Record<string, z.ZodType>,
    titles: Object.fromEntries(definitions.map((definition) => [definition.name, definition.title])) as Record<string, string>,
    annotations: Object.fromEntries(definitions.map((definition) => [definition.name, annotationsOf(definition)])) as Record<string, ToolAnnotations>,
  };
}
