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
import type { ExtensionRoute } from "./routes.js";
/** `read` changes nothing; `write` changes the store; `destructive` deletes or cannot be undone. */
export declare const TOOL_RISKS: readonly ["read", "write", "destructive"];
export type ToolRisk = (typeof TOOL_RISKS)[number];
/** The methods a tool's route may have: those that take a JSON body. */
export declare const TOOL_METHODS: readonly ["POST", "PUT", "PATCH"];
export type ToolMethod = (typeof TOOL_METHODS)[number];
export declare const TOOL_STRING_FORMATS: readonly ["date", "date-time", "email", "uri"];
export type ToolStringFormat = (typeof TOOL_STRING_FORMATS)[number];
export declare const TOOL_LIMITS: {
    readonly tools: 32;
    /** The MCP name, `<key>_<name>`, at most. */
    readonly mcpName: 64;
    readonly title: 80;
    readonly description: 1000;
    /** Characters of one schema as JSON. */
    readonly schema: number;
    /** Levels of nesting below the top object. */
    readonly depth: 6;
};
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
export declare const defineTool: <const Tool extends ExtensionTool>(tool: Tool) => Tool;
/** The name an agent calls a tool by: `<key>_<name>`. Keys have no underscore and names no dash, so no two pairs give one name. */
export declare const toolMcpName: (key: string, name: string) => string;
/** Every problem with a tool's input or output schema; empty when it is accepted. */
export declare function toolSchemaProblems(schema: unknown, at: string): string[];
/** The route a tool runs, when it names one of the extension's routes; else null. */
export declare function toolRoute(tool: Pick<ExtensionTool, "route">, routes: readonly ExtensionRoute[]): ExtensionRoute | null;
/**
 * Every reason these tools are refused, each naming the extension and the
 * tool; empty when they are accepted. A tool must run one of the extension's
 * own routes that takes a JSON body and has no `:params`.
 */
export declare function checkTools(passport: ExtensionPassport, routes: readonly ExtensionRoute[], tools: unknown): string[];
/**
 * What an owner consents to when turning an extension's tools on: every
 * tool's name, words, route, the route's permission, risk and schemas, in a
 * fixed order, as `sha256:<hex>`. Any change to any of it gives another
 * fingerprint; a new version of the extension that changes none gives the same.
 */
export declare function toolsFingerprint(passport: ExtensionPassport, routes: readonly ExtensionRoute[], tools: readonly ExtensionTool[]): Promise<string>;
export {};
