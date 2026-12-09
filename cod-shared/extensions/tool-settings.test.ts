import { describe, expect, it } from "vitest";
import { toolsAreOn, toolsState } from "./tool-settings";

const now = `sha256:${"a".repeat(64)}`;
const before = `sha256:${"b".repeat(64)}`;

describe("toolsAreOn: the owner decides, a verified extension starts on", () => {
  it("keeps an unverified extension's tools off until the owner consents to the list it has now", () => {
    expect(toolsAreOn({ verified: false, setting: null, fingerprint: now })).toBe(false);
    expect(toolsAreOn({ verified: false, setting: { enabled: true, consent: now }, fingerprint: now })).toBe(true);
  });

  it("turns an unverified extension's tools off when its list changes after consent", () => {
    expect(toolsAreOn({ verified: false, setting: { enabled: true, consent: before }, fingerprint: now })).toBe(false);
    expect(toolsState({ verified: false, setting: { enabled: true, consent: before }, fingerprint: now })).toBe("changed");
  });

  it("starts a verified extension's tools on, and honours the owner turning them off", () => {
    expect(toolsAreOn({ verified: true, setting: null, fingerprint: now })).toBe(true);
    expect(toolsAreOn({ verified: true, setting: { enabled: true, consent: before }, fingerprint: now })).toBe(true);
    expect(toolsAreOn({ verified: true, setting: { enabled: false, consent: now }, fingerprint: now })).toBe(false);
    expect(toolsAreOn({ verified: false, setting: { enabled: false, consent: now }, fingerprint: now })).toBe(false);
  });

  it("says why tools are off", () => {
    expect(toolsState({ verified: false, setting: null, fingerprint: now })).toBe("not-turned-on");
    expect(toolsState({ verified: true, setting: { enabled: false, consent: null }, fingerprint: now })).toBe("off");
    expect(toolsState({ verified: true, setting: null, fingerprint: now })).toBe("on");
  });
});
