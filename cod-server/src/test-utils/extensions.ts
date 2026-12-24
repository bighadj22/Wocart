/** An extension as a store has it once its owner turned it on, for tests of what it then does. */
import { builtExtension, type GatedExtension, type OwnerValues } from "@/extensions/gate";
import { decideExtension } from "../../../cod-shared/extensions/state";

export const TURNED_ON_AT = new Date("2026-01-01T00:00:00.000Z");

export async function turnOn(d1: D1Database, ...extensions: readonly GatedExtension[]): Promise<void> {
  for (const extension of extensions) {
    await decideExtension(d1, { key: extension.passport.key, enabled: true, agreed: builtExtension(extension).grants, changedBy: "u-owner", at: TURNED_ON_AT });
  }
}

export const values = (given: Partial<{ settings: OwnerValues["settings"]; secrets: Record<string, string> }> = {}): OwnerValues => ({
  settings: given.settings ?? {},
  secrets: new Map(Object.entries(given.secrets ?? {})),
});
