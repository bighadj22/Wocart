import { describe, expect, it } from "vitest";
import { clarityProjectIdIn, parseClaritySetup, serializeClaritySetup, storefrontClarity, validateClarityInput } from "./clarity";
import { parsePostHogSetup, postHogRegionIn, serializePostHogSetup, storefrontPostHog, validatePostHogInput, type PostHogSetup } from "./posthog";
import { resolveStorefrontTags } from "./index";

const CLARITY_ID = "3t0wlogvdz";
const CLARITY_CODE = `<script type="text/javascript">
    (function(c,l,a,r,i,t,y){
        c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
        t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
        y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
    })(window, document, "clarity", "script", "${CLARITY_ID}");
</script>`;

const KEY = "phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdEF";
const snippet = (host: string, key = KEY) => `<script>
    !function(t,e){var o,n,p,r;e.__SV||(window.posthog && window.posthog.__loaded)||(window.posthog=e,e._i=[],e.init=function(i,s,a){}, e.__SV=1)}(document,window.posthog||[]);
    posthog.init('${key}', {
        api_host: '${host}',
        defaults: '2026-08-30'
    })
</script>`;

const codes = (result: { ok: boolean; issues?: { path: string; code: string }[] }) => (result.ok ? [] : result.issues!.map((issue) => `${issue.path}:${issue.code}`));

describe("the Clarity App's setup", () => {
  it("takes the id from the id, Clarity's tracking code or its tag address", () => {
    expect(clarityProjectIdIn(` ${CLARITY_ID}\n`)).toBe(CLARITY_ID);
    expect(clarityProjectIdIn(CLARITY_CODE)).toBe(CLARITY_ID);
    expect(clarityProjectIdIn(`https://www.clarity.ms/tag/${CLARITY_ID}`)).toBe(CLARITY_ID);
    expect(validateClarityInput({ projectId: CLARITY_CODE })).toEqual({ ok: true, setup: { enabled: true, projectId: CLARITY_ID } });
  });

  it("is on unless turned off", () => {
    expect(validateClarityInput({ projectId: CLARITY_ID, enabled: false })).toEqual({ ok: true, setup: { enabled: false, projectId: CLARITY_ID } });
  });

  it("refuses what is not a Clarity project id, with every problem at once", () => {
    for (const projectId of ["3T0WLOGVDZ", "abc12", "a".repeat(21), "3t0w-logvdz", "<script>x</script>", "https://example.com/tag/x"]) {
      expect(codes(validateClarityInput({ projectId })), projectId).toEqual(["projectId:INVALID_PROJECT_ID"]);
    }
    expect(codes(validateClarityInput({}))).toEqual(["projectId:PROJECT_ID_REQUIRED"]);
    expect(codes(validateClarityInput({ projectId: "  " }))).toEqual(["projectId:PROJECT_ID_REQUIRED"]);
    expect(codes(validateClarityInput({ projectId: 42 }))).toEqual(["projectId:INVALID_FIELD"]);
    expect(codes(validateClarityInput({ projectId: CLARITY_ID, enabled: "yes", masking: "strict" }))).toEqual(["masking:UNKNOWN_KEY", "enabled:INVALID_FIELD"]);
    expect(codes(validateClarityInput([CLARITY_ID]))).toEqual([":NOT_AN_OBJECT"]);
    expect(codes(validateClarityInput(null))).toEqual([":NOT_AN_OBJECT"]);
  });

  it("reads back what it wrote, and reads anything else as not set up", () => {
    const setup = { enabled: false, projectId: CLARITY_ID };
    expect(parseClaritySetup(serializeClaritySetup(setup))).toEqual(setup);
    expect(parseClaritySetup(JSON.stringify({ projectId: CLARITY_ID }))).toEqual({ enabled: true, projectId: CLARITY_ID });
    for (const json of [null, undefined, "", "{", "null", "[]", JSON.stringify({ projectId: "BAD ID" }), JSON.stringify({ enabled: true })]) {
      expect(parseClaritySetup(json), String(json)).toBeNull();
    }
  });

  it("reaches the storefront only when on, as the project id alone", () => {
    expect(storefrontClarity(serializeClaritySetup({ enabled: true, projectId: CLARITY_ID }))).toEqual({ projectId: CLARITY_ID });
    expect(storefrontClarity(serializeClaritySetup({ enabled: false, projectId: CLARITY_ID }))).toBeNull();
    expect(storefrontClarity(null)).toBeNull();
  });
});

describe("the PostHog App's setup", () => {
  const ON: PostHogSetup = { enabled: true, projectKey: KEY, region: "eu", recordSessions: true, recordShare: 1, recordTypedText: true, captureClicks: true };

  it("takes the key and the region from PostHog's install snippet", () => {
    expect(validatePostHogInput({ projectKey: snippet("https://eu.i.posthog.com") })).toEqual({ ok: true, setup: ON });
    expect(validatePostHogInput({ projectKey: snippet("https://us.i.posthog.com") })).toEqual({ ok: true, setup: { ...ON, region: "us" } });
    expect(postHogRegionIn(snippet("https://app.posthog.com"))).toBe("us");
    expect(postHogRegionIn(snippet("https://eu.posthog.com/"))).toBe("eu");
    expect(postHogRegionIn(snippet("https://t.my-store.dz"))).toBeNull();
  });

  it("never assumes the region: a bare key, or a snippet through a proxy, needs one chosen", () => {
    expect(codes(validatePostHogInput({ projectKey: KEY }))).toEqual(["region:REGION_REQUIRED"]);
    expect(codes(validatePostHogInput({ projectKey: snippet("https://t.my-store.dz") }))).toEqual(["region:REGION_REQUIRED"]);
    expect(validatePostHogInput({ projectKey: KEY, region: "us" })).toEqual({ ok: true, setup: { ...ON, region: "us" } });
    expect(validatePostHogInput({ projectKey: snippet("https://t.my-store.dz"), region: "eu" })).toEqual({ ok: true, setup: ON });
  });

  it("refuses a region the pasted snippet contradicts, and any other region", () => {
    expect(codes(validatePostHogInput({ projectKey: snippet("https://eu.i.posthog.com"), region: "us" }))).toEqual(["region:REGION_MISMATCH"]);
    expect(validatePostHogInput({ projectKey: snippet("https://eu.i.posthog.com"), region: "eu" })).toEqual({ ok: true, setup: ON });
    for (const region of ["EU", "asia", 1, true]) expect(codes(validatePostHogInput({ projectKey: KEY, region })), String(region)).toEqual(["region:INVALID_CHOICE"]);
  });

  it("keeps the merchant's switches, and gives an omitted one its default", () => {
    const chosen = { projectKey: KEY, region: "eu", enabled: false, recordSessions: false, recordShare: 0.1, recordTypedText: false, captureClicks: false };
    expect(validatePostHogInput(chosen)).toEqual({ ok: true, setup: { ...chosen } });
    for (const recordShare of [1, 0.5, 0.25, 0.1]) {
      expect(validatePostHogInput({ projectKey: KEY, region: "eu", recordShare })).toEqual({ ok: true, setup: { ...ON, recordShare } });
    }
  });

  it("refuses what it does not understand, with every problem at once", () => {
    for (const projectKey of ["phx_" + KEY.slice(4), "phc_short", KEY.slice(0, 12) + "-" + KEY.slice(12), "phc_" + "a".repeat(65), "sk_live_123"]) {
      expect(codes(validatePostHogInput({ projectKey, region: "eu" })), projectKey).toEqual(["projectKey:INVALID_PROJECT_KEY"]);
    }
    expect(validatePostHogInput({ projectKey: `"${KEY}",`, region: "eu" })).toEqual({ ok: true, setup: ON });
    expect(codes(validatePostHogInput({ region: "eu" }))).toEqual(["projectKey:PROJECT_KEY_REQUIRED"]);
    expect(codes(validatePostHogInput({ projectKey: 7, region: "eu" }))).toEqual(["projectKey:INVALID_FIELD"]);
    expect(codes(validatePostHogInput({ projectKey: KEY, region: "eu", recordShare: 0.3 }))).toEqual(["recordShare:INVALID_CHOICE"]);
    expect(codes(validatePostHogInput({ projectKey: KEY, region: "eu", recordShare: "0.5" }))).toEqual(["recordShare:INVALID_CHOICE"]);
    expect(codes(validatePostHogInput({ projectKey: KEY, region: "eu", recordSessions: "on", api_host: "https://x" }))).toEqual(["api_host:UNKNOWN_KEY", "recordSessions:INVALID_FIELD"]);
    expect(codes(validatePostHogInput({}))).toEqual(["projectKey:PROJECT_KEY_REQUIRED", "region:REGION_REQUIRED"]);
    expect(codes(validatePostHogInput("phc_x"))).toEqual([":NOT_AN_OBJECT"]);
  });

  it("reads back what it wrote, and reads a blob it cannot use as not set up", () => {
    const setup: PostHogSetup = { ...ON, enabled: false, region: "us", recordShare: 0.25, recordTypedText: false };
    expect(parsePostHogSetup(serializePostHogSetup(setup))).toEqual(setup);
    expect(parsePostHogSetup(JSON.stringify({ projectKey: KEY, region: "eu", recordShare: 0.3, captureClicks: "no" }))).toEqual(ON);
    for (const json of [null, "", "{", "[]", JSON.stringify({ projectKey: KEY }), JSON.stringify({ projectKey: "phc_x", region: "eu" }), JSON.stringify({ projectKey: KEY, region: "asia" })]) {
      expect(parsePostHogSetup(json), String(json)).toBeNull();
    }
  });

  it("reaches the storefront only when on, without its on switch", () => {
    const tag = storefrontPostHog(serializePostHogSetup(ON));
    expect(tag).toEqual({ projectKey: KEY, region: "eu", recordSessions: true, recordShare: 1, recordTypedText: true, captureClicks: true });
    expect(Object.keys(tag!).sort()).toEqual(["captureClicks", "projectKey", "recordSessions", "recordShare", "recordTypedText", "region"]);
    expect(storefrontPostHog(serializePostHogSetup({ ...ON, enabled: false }))).toBeNull();
    expect(storefrontPostHog(null)).toBeNull();
  });
});

describe("the storefront's tags", () => {
  it("carry each App that is on, and null for the rest", () => {
    const clarityJson = serializeClaritySetup({ enabled: true, projectId: CLARITY_ID });
    const posthogOff = serializePostHogSetup({ enabled: false, projectKey: KEY, region: "eu", recordSessions: true, recordShare: 1, recordTypedText: true, captureClicks: true });
    expect(resolveStorefrontTags({ clarityJson, posthogJson: posthogOff })).toEqual({ clarity: { projectId: CLARITY_ID }, posthog: null });
    expect(resolveStorefrontTags({ clarityJson: null, posthogJson: null })).toEqual({ clarity: null, posthog: null });
  });
});
