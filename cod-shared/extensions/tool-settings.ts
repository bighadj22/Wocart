/**
 * The store owner's decision about each extension's MCP tools (migration
 * 0096): on or off, and the fingerprint of the tool list consented to.
 * Written only by the platform, never through an extension's `ctx` or storage.
 *
 * The rule (`toolsAreOn`): a switch the owner turned off is off. A verified
 * extension (installed from the npm registry under a publisher's own scope)
 * is on until then. Any other extension is on only once the owner turned it
 * on for exactly the tool list it has now: a list that changes is off until
 * the owner consents again.
 */

export interface ToolSetting {
  readonly enabled: boolean;
  /** `sha256:<hex>` of the tool list consented to; null when never consented. */
  readonly consent: string | null;
}

export interface ToolSwitch {
  readonly verified: boolean;
  /** The owner's decision, or null when never made. */
  readonly setting: ToolSetting | null;
  /** The fingerprint of the extension's tools as built now. */
  readonly fingerprint: string;
}

export function toolsAreOn({ verified, setting, fingerprint }: ToolSwitch): boolean {
  if (setting && !setting.enabled) return false;
  if (verified) return true;
  return setting !== null && setting.enabled && setting.consent === fingerprint;
}

/** Why an extension's tools are off, for the owner: none to show, turned off, never turned on, or changed since consent. */
export type ToolsState = "on" | "off" | "not-turned-on" | "changed";

export function toolsState(input: ToolSwitch): ToolsState {
  if (toolsAreOn(input)) return "on";
  if (input.setting && !input.setting.enabled) return "off";
  return input.setting?.consent ? "changed" : "not-turned-on";
}

/** Every decision the owner made, by extension key: one small read of a table with a row per extension at most. */
export async function readToolSettings(d1: D1Database): Promise<ReadonlyMap<string, ToolSetting>> {
  const { results } = await d1
    .prepare("SELECT extension_key AS key, mcp_tools_enabled AS enabled, mcp_tools_consent AS consent FROM extension_settings")
    .all<{ key: string; enabled: number; consent: string | null }>();
  return new Map(results.map((row) => [row.key, { enabled: row.enabled === 1, consent: row.consent }]));
}

export interface ToolDecision {
  readonly key: string;
  readonly enabled: boolean;
  /** Required to turn tools on: the fingerprint the owner saw. Kept when turning them off, so turning them back on needs no new consent for an unchanged list. */
  readonly consent: string | null;
  readonly changedBy: string;
  readonly at?: Date;
}

/** Records the owner's decision; the table refuses tools on without a consent. */
export async function writeToolSetting(d1: D1Database, decision: ToolDecision): Promise<void> {
  await d1
    .prepare(
      "INSERT INTO extension_settings (extension_key, mcp_tools_enabled, mcp_tools_consent, changed_by, changed_at) VALUES (?1, ?2, ?3, ?4, ?5) " +
        "ON CONFLICT(extension_key) DO UPDATE SET mcp_tools_enabled = excluded.mcp_tools_enabled, mcp_tools_consent = excluded.mcp_tools_consent, changed_by = excluded.changed_by, changed_at = excluded.changed_at",
    )
    .bind(decision.key, decision.enabled ? 1 : 0, decision.consent, decision.changedBy, (decision.at ?? new Date()).toISOString())
    .run();
}
