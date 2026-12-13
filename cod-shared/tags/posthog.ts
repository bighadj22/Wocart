/**
 * The PostHog App's setup: PostHog's product analytics and session
 * recordings on the storefront, a Storefront Tag. One JSON blob on
 * `stores.posthog_json`; NULL is "not set up".
 *
 * The merchant chooses everything PostHog does: where the data is kept (the
 * region their PostHog project lives in, EU or US, never assumed), whether
 * visits are recorded and what share of them, whether what shoppers type is
 * shown in recordings, and whether clicks are captured. The project key is
 * public by design: PostHog puts it in every page. The merchant may paste
 * the key or PostHog's whole install snippet; the key, and the region when
 * the snippet names it, are taken from it.
 *
 * Reading never throws (a bad blob is "not set up"); writing refuses what it
 * does not understand, with every problem at once.
 */

import { isRecord, issue, type TagIssue, type TagValidation } from "./issues";

/** Where a PostHog project's data is kept: PostHog Cloud EU or US. */
export const POSTHOG_REGIONS = ["eu", "us"] as const;
export type PostHogRegion = (typeof POSTHOG_REGIONS)[number];

/** The shares of visits a store can record: all, half, a quarter, a tenth. */
export const POSTHOG_RECORD_SHARES = [1, 0.5, 0.25, 0.1] as const;
export type PostHogRecordShare = (typeof POSTHOG_RECORD_SHARES)[number];

/** A PostHog project's public key. */
export const POSTHOG_PROJECT_KEY = /^phc_[A-Za-z0-9]{20,64}$/;

export interface PostHogSetup {
  enabled: boolean;
  projectKey: string;
  region: PostHogRegion;
  /** Session recordings. */
  recordSessions: boolean;
  /** The share of visits recorded, when recordings are on. */
  recordShare: PostHogRecordShare;
  /** Whether recordings show what shoppers type; off, PostHog masks every field. */
  recordTypedText: boolean;
  /** PostHog's autocapture of clicks and form changes. */
  captureClicks: boolean;
}

/** What `/store/config` hands the storefront when PostHog is on. */
export type StorefrontPostHog = Omit<PostHogSetup, "enabled">;

/** What a new setup starts with, beyond the key and the region the merchant gives. */
export const POSTHOG_DEFAULTS = {
  enabled: true,
  recordSessions: true,
  recordShare: 1,
  recordTypedText: true,
  captureClicks: true,
} as const satisfies Omit<PostHogSetup, "projectKey" | "region">;

const SWITCHES = ["enabled", "recordSessions", "recordTypedText", "captureClicks"] as const;
const INPUT_KEYS = new Set(["projectKey", "region", "recordShare", ...SWITCHES]);

const isRegion = (value: unknown): value is PostHogRegion => (POSTHOG_REGIONS as readonly unknown[]).includes(value);
const isShare = (value: unknown): value is PostHogRecordShare => (POSTHOG_RECORD_SHARES as readonly unknown[]).includes(value);

/** The key in what the merchant pasted: the key itself or PostHog's snippet. */
export function postHogProjectKeyIn(pasted: string): string {
  const text = pasted.trim();
  return /phc_[A-Za-z0-9]+/.exec(text)?.[0] ?? text;
}

/** The region a pasted snippet's `api_host` names, if it names one of PostHog Cloud's. */
export function postHogRegionIn(pasted: string): PostHogRegion | null {
  const host = /api_host\s*:\s*["'`]https:\/\/([a-z.]+)\/?["'`]/.exec(pasted)?.[1];
  if (host === "eu.i.posthog.com" || host === "eu.posthog.com") return "eu";
  if (host === "us.i.posthog.com" || host === "us.posthog.com" || host === "app.posthog.com") return "us";
  return null;
}

export function parsePostHogSetup(json: string | null | undefined): PostHogSetup | null {
  if (json == null) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.projectKey !== "string" || !POSTHOG_PROJECT_KEY.test(value.projectKey) || !isRegion(value.region)) return null;
  const flag = (key: (typeof SWITCHES)[number]) => (typeof value[key] === "boolean" ? (value[key] as boolean) : POSTHOG_DEFAULTS[key]);
  return {
    enabled: flag("enabled"),
    projectKey: value.projectKey,
    region: value.region,
    recordSessions: flag("recordSessions"),
    recordShare: isShare(value.recordShare) ? value.recordShare : POSTHOG_DEFAULTS.recordShare,
    recordTypedText: flag("recordTypedText"),
    captureClicks: flag("captureClicks"),
  };
}

export function serializePostHogSetup(setup: PostHogSetup): string {
  const { enabled, projectKey, region, recordSessions, recordShare, recordTypedText, captureClicks } = setup;
  return JSON.stringify({ enabled, projectKey, region, recordSessions, recordShare, recordTypedText, captureClicks });
}

/** The tag the storefront gets: null unless it is set up and on. */
export function storefrontPostHog(json: string | null | undefined): StorefrontPostHog | null {
  const setup = parsePostHogSetup(json);
  if (!setup?.enabled) return null;
  const { enabled: _enabled, ...tag } = setup;
  return tag;
}

/**
 * The write path. PUT semantics: a switch the caller omits takes its
 * default, so what the screen sends is what the store gets. The key and the
 * region are always required.
 */
export function validatePostHogInput(input: unknown): TagValidation<PostHogSetup> {
  if (!isRecord(input)) return { ok: false, issues: [issue("", "NOT_AN_OBJECT", "The setup must be an object")] };
  const issues: TagIssue[] = [];
  for (const key of Object.keys(input)) if (!INPUT_KEYS.has(key)) issues.push(issue(key, "UNKNOWN_KEY", `Unknown key "${key}"`));

  const flags = {} as Record<(typeof SWITCHES)[number], boolean>;
  for (const key of SWITCHES) {
    const value = input[key] ?? POSTHOG_DEFAULTS[key];
    if (typeof value !== "boolean") issues.push(issue(key, "INVALID_FIELD", `${key} must be true or false`));
    flags[key] = value === true;
  }

  const recordShare = input.recordShare ?? POSTHOG_DEFAULTS.recordShare;
  if (!isShare(recordShare)) issues.push(issue("recordShare", "INVALID_CHOICE", `recordShare must be one of ${POSTHOG_RECORD_SHARES.join(", ")}`));

  let projectKey = "";
  let pastedRegion: PostHogRegion | null = null;
  const rawKey = input.projectKey;
  if (rawKey === undefined || rawKey === null || (typeof rawKey === "string" && rawKey.trim() === "")) {
    issues.push(issue("projectKey", "PROJECT_KEY_REQUIRED", "The PostHog project key is required"));
  } else if (typeof rawKey !== "string") {
    issues.push(issue("projectKey", "INVALID_FIELD", "projectKey must be a string"));
  } else {
    projectKey = postHogProjectKeyIn(rawKey);
    pastedRegion = postHogRegionIn(rawKey);
    if (!POSTHOG_PROJECT_KEY.test(projectKey)) {
      issues.push(issue("projectKey", "INVALID_PROJECT_KEY", "This is not a PostHog project key: it starts with phc_, from PostHog's Project settings"));
    }
  }

  let region: PostHogRegion | null = null;
  if (input.region === undefined || input.region === null || input.region === "") {
    region = pastedRegion;
    if (region === null) issues.push(issue("region", "REGION_REQUIRED", "Choose where your PostHog project keeps its data: EU or US"));
  } else if (!isRegion(input.region)) {
    issues.push(issue("region", "INVALID_CHOICE", `region must be one of ${POSTHOG_REGIONS.join(", ")}`));
  } else if (pastedRegion !== null && pastedRegion !== input.region) {
    issues.push(issue("region", "REGION_MISMATCH", `The pasted snippet sends data to PostHog ${pastedRegion.toUpperCase()}, not ${input.region.toUpperCase()}`));
  } else {
    region = input.region;
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    setup: {
      enabled: flags.enabled,
      projectKey,
      region: region!,
      recordSessions: flags.recordSessions,
      recordShare: recordShare as PostHogRecordShare,
      recordTypedText: flags.recordTypedText,
      captureClicks: flags.captureClicks,
    },
  };
}
