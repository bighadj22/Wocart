import type { OAuthProviderOptions } from "@cloudflare/workers-oauth-provider";
import { PERMISSIONS } from "@/extensions";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The MCP resource's protected-resource metadata. The OAuth library accepts
 * only https issuers, so a local server on http names none and the library
 * answers with the address the request reached.
 */
export function mcpResourceMetadata(workerSelfUrl: string): NonNullable<OAuthProviderOptions<unknown>["resourceMetadata"]> {
  const origin = new URL(workerSelfUrl);
  const local = origin.protocol === "http:" && LOOPBACK_HOSTS.has(origin.hostname);
  return {
    resource: new URL("/mcp", origin).toString(),
    ...(local ? {} : { authorization_servers: [origin.origin] }),
    scopes_supported: PERMISSIONS,
    resource_name: "CodFlow MCP",
  };
}
