/**
 * An extension's MCP tools (experimental): what an AI agent connected to the
 * store can call. A tool points at one of the extension's own routes, which
 * takes a JSON body: the call runs that route, so a tool never does more than
 * the route lets a member do, and its permission is the route's. Each tool
 * says what it does, how risky it is, and the body it sends, as a flat JSON
 * Schema an agent can follow. The store owner turns an extension's tools on
 * and consents to the exact list: `toolsFingerprint` is what the consent
 * holds, so a list that changes is off again until the owner consents anew.
 */
import type { ExtensionPassport } from "./passport.js";
import type { ExtensionRoute, RouteMethod } from "./routes.js";

/** `read` changes nothing; `write` changes the store; `destructive` deletes or cannot be undone. */
export const TOOL_RISKS = ["read", "write", "destructive"] as const;
export type ToolRisk = (typeof TOOL_RISKS)[number];

/** The methods a tool's route may have: those that take a JSON body. */
export const TOOL_METHODS = ["POST", "PUT", "PATCH"] as const satisfies readonly RouteMethod[];
export type ToolMethod = (typeof TOOL_METHODS)[number];

export const TOOL_STRING_FORMATS = ["date", "date-time", "email", "uri"] as const;
export type ToolStringFormat = (typeof TOOL_STRING_FORMATS)[number];

export const TOOL_LIMITS = {
  tools: 32,
  /** The MCP name, `<key>_<name>`, at most. */
  mcpName: 64,
  title: 80,
  description: 1000,
  /** Characters of one schema as JSON. */
  schema: 16 * 1024,
  /** Levels of nesting below the top object. */
  depth: 6,
} as const;

interface SchemaBase {
  readonly description?: string;
}

export interface ToolStringSchema extends SchemaBase {
  readonly type: "string";
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
  readonly enum?: readonly string[];
  readonly format?: ToolStringFormat;
  readonly default?: string;
}

export interface ToolNumberSchema extends SchemaBase {
  readonly type: "number" | "integer";
  readonly minimum?: number;
  readonly maximum?: number;
  readonly default?: number;
}

export interface ToolBooleanSchema extends SchemaBase {
  readonly type: "boolean";
  readonly default?: boolean;
}

export interface ToolArraySchema extends SchemaBase {
  readonly type: "array";
  readonly items: ToolSchema;
  readonly minItems?: number;
  readonly maxItems?: number;
}

/** An object: its properties, which are required, and no others. */
export interface ToolObjectSchema extends SchemaBase {
  readonly type: "object";
  readonly properties: Readonly<Record<string, ToolSchema>>;
  readonly required?: readonly string[];
  readonly additionalProperties: false;
}

/** The JSON Schema a tool's input and output are written in: flat enough for a small model to follow. */
export type ToolSchema = ToolStringSchema | ToolNumberSchema | ToolBooleanSchema | ToolArraySchema | ToolObjectSchema;

export interface ExtensionTool {
  /** Lowercase letters, digits and underscores, starting with a letter; an agent sees `<key>_<name>`. */
  readonly name: string;
  readonly title: string;
  /** What it does and when an agent should use it. */
  readonly description: string;
  /** One of the extension's own routes that takes a JSON body, as `"<METHOD> <path>"`, without `:params`. */
  readonly route: `${ToolMethod} /${string}`;
  readonly risk: ToolRisk;
  /** Calling it twice with the same input changes nothing more. Read tools always are. */
  readonly idempotent?: boolean;
  /** It reaches outside the store: another service, the open internet. */
  readonly openWorld?: boolean;
  /** The JSON body the tool sends to its route. */
  readonly input: ToolObjectSchema;
  /** What its route answers with, when the tool promises a shape. */
  readonly output?: ToolObjectSchema;
}

export const defineTool = <const Tool extends ExtensionTool>(tool: Tool): Tool => tool;

/** The name an agent calls a tool by: `<key>_<name>`. Keys have no underscore and names no dash, so no two pairs give one name. */
export const toolMcpName = (key: string, name: string): string => `${key}_${name}`;

const NAME = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
const ROUTE = /^([A-Z]+) (\/\S*)$/;

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isCount = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;
const textProblem = (value: unknown, max: number) =>
  typeof value !== "string" || value.trim() === "" ? "must be text" : value !== value.trim() ? "must not start or end with spaces" : value.length > max ? `must be at most ${max} characters` : null;

const KEYWORDS: Readonly<Record<ToolSchema["type"], readonly string[]>> = {
  string: ["type", "description", "minLength", "maxLength", "pattern", "enum", "format", "default"],
  number: ["type", "description", "minimum", "maximum", "default"],
  integer: ["type", "description", "minimum", "maximum", "default"],
  boolean: ["type", "description", "default"],
  array: ["type", "description", "items", "minItems", "maxItems"],
  object: ["type", "description", "properties", "required", "additionalProperties"],
};

function rangeProblem(schema: Record<string, unknown>, low: string, high: string, count: boolean): string[] {
  const problems: string[] = [];
  for (const key of [low, high]) {
    const value = schema[key];
    if (value === undefined) continue;
    if (count ? !isCount(value) : typeof value !== "number" || !Number.isFinite(value)) problems.push(`its ${key} must be ${count ? "a whole number, 0 or more" : "a number"}`);
  }
  if (typeof schema[low] === "number" && typeof schema[high] === "number" && (schema[low] as number) > (schema[high] as number)) problems.push(`its ${low} is above its ${high}`);
  return problems;
}

function nodeProblems(schema: unknown, at: string, depth: number): string[] {
  if (!isRecord(schema)) return [`${at} must be a schema object`];
  const type = schema.type;
  if (typeof type !== "string" || !Object.hasOwn(KEYWORDS, type)) return [`${at} must have a type: ${Object.keys(KEYWORDS).join(", ")}`];
  const known = KEYWORDS[type as ToolSchema["type"]];
  const problems = Object.keys(schema)
    .filter((keyword) => !known.includes(keyword))
    .map((keyword) => `${at} uses "${keyword}", which a ${type} does not take here`);
  const say = (problem: string) => problems.push(`${at}: ${problem}`);
  if (schema.description !== undefined) {
    const problem = textProblem(schema.description, TOOL_LIMITS.description);
    if (problem) say(`its description ${problem}`);
  }
  switch (type) {
    case "string": {
      rangeProblem(schema, "minLength", "maxLength", true).forEach(say);
      if (schema.pattern !== undefined) {
        if (typeof schema.pattern !== "string") say("its pattern must be text");
        else {
          try {
            new RegExp(schema.pattern, "u");
          } catch {
            say("its pattern is not a valid regular expression");
          }
        }
      }
      if (schema.enum !== undefined) {
        if (!Array.isArray(schema.enum) || schema.enum.length === 0 || !schema.enum.every((value) => typeof value === "string")) say("its enum must be a list of text");
        else if (new Set(schema.enum).size !== schema.enum.length) say("its enum lists a value twice");
      }
      if (schema.format !== undefined && !(TOOL_STRING_FORMATS as readonly unknown[]).includes(schema.format)) say(`its format must be one of ${TOOL_STRING_FORMATS.join(", ")}`);
      if (schema.default !== undefined && typeof schema.default !== "string") say("its default must be text");
      break;
    }
    case "number":
    case "integer": {
      rangeProblem(schema, "minimum", "maximum", false).forEach(say);
      if (schema.default !== undefined && (typeof schema.default !== "number" || (type === "integer" && !Number.isInteger(schema.default)))) say(`its default must be ${type === "integer" ? "a whole number" : "a number"}`);
      break;
    }
    case "boolean":
      if (schema.default !== undefined && typeof schema.default !== "boolean") say("its default must be true or false");
      break;
    case "array":
      rangeProblem(schema, "minItems", "maxItems", true).forEach(say);
      if (depth >= TOOL_LIMITS.depth) say(`it nests deeper than ${TOOL_LIMITS.depth} levels`);
      else problems.push(...nodeProblems(schema.items, `${at}.items`, depth + 1));
      break;
    case "object":
      problems.push(...objectProblems(schema, at, depth));
      break;
  }
  return problems;
}

function objectProblems(schema: Record<string, unknown>, at: string, depth: number): string[] {
  const problems: string[] = [];
  if (schema.additionalProperties !== false) problems.push(`${at} must say additionalProperties: false`);
  if (!isRecord(schema.properties)) return [...problems, `${at} must list its properties`];
  const names = Object.keys(schema.properties);
  if (schema.required !== undefined) {
    if (!Array.isArray(schema.required) || !schema.required.every((name) => typeof name === "string")) problems.push(`${at}: its required must be a list of property names`);
    else {
      for (const name of schema.required) if (!names.includes(name)) problems.push(`${at}: it requires "${name}", which it does not list`);
      if (new Set(schema.required).size !== schema.required.length) problems.push(`${at}: its required lists a property twice`);
    }
  }
  if (depth >= TOOL_LIMITS.depth && names.length > 0) return [...problems, `${at} nests deeper than ${TOOL_LIMITS.depth} levels`];
  for (const name of names) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) problems.push(`${at}: the property "${name}" must be letters, digits and underscores, starting with a letter`);
    problems.push(...nodeProblems(schema.properties[name], `${at}.${name}`, depth + 1));
  }
  return problems;
}

/** Every problem with a tool's input or output schema; empty when it is accepted. */
export function toolSchemaProblems(schema: unknown, at: string): string[] {
  if (!isRecord(schema) || schema.type !== "object") return [`${at} must be an object schema`];
  let size: number;
  try {
    size = JSON.stringify(schema).length;
  } catch {
    return [`${at} must be plain JSON`];
  }
  if (size > TOOL_LIMITS.schema) return [`${at} is ${size} characters of JSON; at most ${TOOL_LIMITS.schema}`];
  return objectProblems(schema, at, 0);
}

/** The route a tool runs, when it names one of the extension's routes; else null. */
export function toolRoute(tool: Pick<ExtensionTool, "route">, routes: readonly ExtensionRoute[]): ExtensionRoute | null {
  const match = typeof tool.route === "string" ? ROUTE.exec(tool.route) : null;
  if (!match) return null;
  return routes.find((route) => route.method === match[1] && route.path === match[2]) ?? null;
}

/**
 * Every reason these tools are refused, each naming the extension and the
 * tool; empty when they are accepted. A tool must run one of the extension's
 * own routes that takes a JSON body and has no `:params`.
 */
export function checkTools(passport: ExtensionPassport, routes: readonly ExtensionRoute[], tools: unknown): string[] {
  if (tools === undefined) return [];
  if (!Array.isArray(tools)) return [`Extension "${passport.key}": its tools are a list`];
  const refusals: string[] = [];
  if (tools.length > TOOL_LIMITS.tools) refusals.push(`Extension "${passport.key}": it declares ${tools.length} tools; at most ${TOOL_LIMITS.tools}`);
  const seen = new Set<string>();
  tools.forEach((tool: unknown, index) => {
    const entry = isRecord(tool) ? tool : {};
    const label = typeof entry.name === "string" ? entry.name : `#${index + 1}`;
    const refuse = (problem: string) => refusals.push(`Extension "${passport.key}", tool ${label}: ${problem}`);
    if (!isRecord(tool)) return refuse("must be an object");
    const known = ["name", "title", "description", "route", "risk", "idempotent", "openWorld", "input", "output"];
    for (const field of Object.keys(tool).filter((field) => !known.includes(field))) refuse(`"${field}" is not part of a tool`);
    if (typeof tool.name !== "string" || !NAME.test(tool.name)) refuse("its name must be lowercase letters, digits and single underscores, starting with a letter");
    else {
      const mcpName = toolMcpName(passport.key, tool.name);
      if (mcpName.length > TOOL_LIMITS.mcpName) refuse(`its agent name "${mcpName}" is longer than ${TOOL_LIMITS.mcpName} characters`);
      if (seen.has(tool.name)) refuse("another tool has this name");
      seen.add(tool.name);
    }
    const title = textProblem(tool.title, TOOL_LIMITS.title);
    if (title) refuse(`its title ${title}`);
    const description = textProblem(tool.description, TOOL_LIMITS.description);
    if (description) refuse(`its description ${description}`);
    if (!(TOOL_RISKS as readonly unknown[]).includes(tool.risk)) refuse(`its risk must be one of ${TOOL_RISKS.join(", ")}`);
    for (const flag of ["idempotent", "openWorld"]) if (tool[flag] !== undefined && typeof tool[flag] !== "boolean") refuse(`its ${flag} must be true or false`);
    const match = typeof tool.route === "string" ? ROUTE.exec(tool.route) : null;
    if (!match) refuse('its route must be "<METHOD> <path>", e.g. "POST /draft/ops"');
    else if (!(TOOL_METHODS as readonly string[]).includes(match[1]!)) refuse(`its route must be a ${TOOL_METHODS.join(", ")}: a tool sends a JSON body`);
    else {
      const route = toolRoute(tool as Pick<ExtensionTool, "route">, routes);
      if (!route) refuse(`it names ${tool.route}, which is not one of this extension's routes`);
      else {
        if (route.path.includes(":")) refuse(`its route ${tool.route} has :params; a tool's input is its body alone`);
        if (route.body !== "json") refuse(`its route ${tool.route} must take a JSON body`);
      }
    }
    refusals.push(...toolSchemaProblems(tool.input, "its input").map((problem) => `Extension "${passport.key}", tool ${label}: ${problem}`));
    if (tool.output !== undefined) refusals.push(...toolSchemaProblems(tool.output, "its output").map((problem) => `Extension "${passport.key}", tool ${label}: ${problem}`));
  });
  return refusals;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((key) => value[key] !== undefined)
        .map((key) => [key, canonical(value[key])]),
    );
  }
  return value;
}

/**
 * What an owner consents to when turning an extension's tools on: every
 * tool's name, words, route, the route's permission, risk and schemas, in a
 * fixed order, as `sha256:<hex>`. Any change to any of it gives another
 * fingerprint; a new version of the extension that changes none gives the same.
 */
export async function toolsFingerprint(passport: ExtensionPassport, routes: readonly ExtensionRoute[], tools: readonly ExtensionTool[]): Promise<string> {
  const listed = [...tools]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      route: tool.route,
      permission: toolRoute(tool, routes)?.permission ?? null,
      risk: tool.risk,
      idempotent: tool.idempotent === true,
      openWorld: tool.openWorld === true,
      input: tool.input,
      output: tool.output ?? null,
    }));
  const text = JSON.stringify(canonical({ key: passport.key, tools: listed }));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return `sha256:${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
