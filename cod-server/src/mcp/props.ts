import type { StaffActor } from "@/types";
import type { Acting } from "@/lib/acting";
import type { Author } from "../../../cod-shared/events/actor";

/**
 * McpProps — the per-request identity snapshot handed to the MCP server.
 *
 * Populated at OAuth `completeAuthorization` time by the
 * `@cloudflare/workers-oauth-provider` default handler and carried into the
 * stateless SDK v2 handler as the provider's application props, read via
 * `getMcpAuthContext()` inside `createCodMcpServer` (`./server-factory.ts`).
 * Every tool execution reads from these fields:
 *   • `scopes` — decides which tools got registered for this request
 *     (see `./registry.ts buildToolsForUser`), for admins too
 *   • `role`   — who may grant what: an admin may grant any scope
 *   • `userId` + `name` + `email` — audit-log attribution
 *
 * Stable shape intentional: changes here cascade to the registry, server
 * factory, activity log, and every ai-tools factory call site.
 */
export interface McpProps extends Record<string, unknown> {
  /** Better Auth user UUID. */
  userId: string;
  /** Admin or staff. An admin may grant any scope; the grant, not the role, bounds what its agent does. */
  role: "admin" | "staff";
  /** The scopes the member ticked when connecting the agent: all it may do. Never "*". */
  scopes: string[];
  /** Display name for audit log attribution. May be empty string if user row lacks it. */
  name: string;
  /** User email — useful for log correlation with the existing activity-log shape. */
  email: string;
}

/** The grant as the one acting: the member, holding only what they granted their agent. */
export function actorOf(props: McpProps): StaffActor {
  return { id: props.userId, name: props.name || props.email, role: props.role, scopes: props.scopes };
}

/** The grant as the Author of a change: an agent, acting for the staff member who connected it. */
export function agentAuthorOf(props: McpProps): Author {
  return { actor: { kind: "agent", id: props.userId, name: props.name || props.email }, origin: "agent" };
}

/** The grant at an entry point: the agent as Author, and the staff member it acts for. */
export function agentActingOf(props: McpProps): Acting & { staff: StaffActor } {
  return { author: agentAuthorOf(props), staff: actorOf(props) };
}
