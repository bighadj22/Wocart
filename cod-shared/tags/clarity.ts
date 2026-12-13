/**
 * The Clarity App's setup: Microsoft Clarity's session recordings and
 * heatmaps on the storefront, a Storefront Tag. One JSON blob on
 * `stores.clarity_json`; NULL is "not set up".
 *
 * The project id is the only thing Clarity needs, and it is public: it is in
 * every page Clarity records. The merchant pastes whatever Clarity showed
 * them (the id, the whole tracking code or the tag's address) and the id is
 * taken from it. Masking is Clarity's own setting, chosen in Clarity: it
 * always hides what shoppers type.
 *
 * Reading never throws (a bad blob is "not set up"); writing refuses what it
 * does not understand, with every problem at once.
 */

import { isRecord, issue, type TagIssue, type TagValidation } from "./issues";

export interface ClaritySetup {
  enabled: boolean;
  projectId: string;
}

/** What `/store/config` hands the storefront when Clarity is on. */
export interface StorefrontClarity {
  projectId: string;
}

/** A Clarity project id, as Clarity writes it into its tracking code. */
export const CLARITY_PROJECT_ID = /^[a-z0-9]{6,20}$/;

const INPUT_KEYS = new Set(["enabled", "projectId"]);

/**
 * The id in what the merchant pasted: the id itself, the tracking code
 * (`… "script", "<id>");`) or its address (`clarity.ms/tag/<id>`).
 */
export function clarityProjectIdIn(pasted: string): string {
  const text = pasted.trim();
  const fromAddress = /clarity\.ms\/tag\/([A-Za-z0-9]+)/.exec(text);
  if (fromAddress) return fromAddress[1]!;
  const fromCode = /["']script["']\s*,\s*["']([A-Za-z0-9]+)["']\s*\)/.exec(text);
  if (fromCode) return fromCode[1]!;
  return text;
}

export function parseClaritySetup(json: string | null | undefined): ClaritySetup | null {
  if (json == null) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.projectId !== "string" || !CLARITY_PROJECT_ID.test(value.projectId)) return null;
  return { enabled: value.enabled !== false, projectId: value.projectId };
}

export function serializeClaritySetup(setup: ClaritySetup): string {
  return JSON.stringify({ enabled: setup.enabled, projectId: setup.projectId });
}

/** The tag the storefront gets: null unless it is set up and on. */
export function storefrontClarity(json: string | null | undefined): StorefrontClarity | null {
  const setup = parseClaritySetup(json);
  return setup?.enabled ? { projectId: setup.projectId } : null;
}

export function validateClarityInput(input: unknown): TagValidation<ClaritySetup> {
  if (!isRecord(input)) return { ok: false, issues: [issue("", "NOT_AN_OBJECT", "The setup must be an object")] };
  const issues: TagIssue[] = [];
  for (const key of Object.keys(input)) if (!INPUT_KEYS.has(key)) issues.push(issue(key, "UNKNOWN_KEY", `Unknown key "${key}"`));

  const enabled = input.enabled ?? true;
  if (typeof enabled !== "boolean") issues.push(issue("enabled", "INVALID_FIELD", "enabled must be true or false"));

  let projectId = "";
  if (input.projectId === undefined || input.projectId === null || (typeof input.projectId === "string" && input.projectId.trim() === "")) {
    issues.push(issue("projectId", "PROJECT_ID_REQUIRED", "The Clarity project id is required"));
  } else if (typeof input.projectId !== "string") {
    issues.push(issue("projectId", "INVALID_FIELD", "projectId must be a string"));
  } else {
    projectId = clarityProjectIdIn(input.projectId);
    if (!CLARITY_PROJECT_ID.test(projectId)) {
      issues.push(issue("projectId", "INVALID_PROJECT_ID", "This is not a Clarity project id: 6 to 20 lowercase letters and digits, from Clarity's Settings → Overview"));
    }
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, setup: { enabled: enabled as boolean, projectId } };
}
