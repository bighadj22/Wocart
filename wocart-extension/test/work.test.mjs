import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EVENT_SCOPES,
  EVENT_TYPES,
  SCHEDULE_LIMITS,
  SETTINGS_LIMITS,
  checkEventHandlers,
  checkSchedules,
  checkSettingsDeclaration,
  nextRun,
  resolveSettings,
  settingProblem,
  settingsOf,
} from "@wocart/extension";

const words = (text) => ({ ar: `${text} (ar)`, en: text, fr: `${text} (fr)` });
const one = (field) => checkSettingsDeclaration({ field });
const run = () => undefined;

test("accepts every kind of setting, and refuses a declaration a form could not show", () => {
  assert.deepEqual(checkSettingsDeclaration(undefined), []);
  assert.deepEqual(
    checkSettingsDeclaration({
      title: { type: "text", label: words("Title"), hint: words("Shown first"), default: "Points", maxLength: 40 },
      site: { type: "url", label: words("Site") },
      mail: { type: "email", label: words("Email") },
      perOrder: { type: "number", label: words("Points"), default: 10, min: 0, max: 100, integer: true },
      open: { type: "switch", label: words("Open"), default: false },
      way: { type: "choice", label: words("Way"), options: [{ value: "a", label: words("A") }, { value: "b", label: words("B") }], default: "b" },
    }),
    [],
  );
  for (const [settings, problem] of [
    [[], "its settings are { name: field }"],
    [{ Title: { type: "switch", label: words("x"), default: true } }, 'its setting "Title" must be 1–48 letters and digits, starting with a lowercase letter'],
    [{ key: { type: "password", label: words("x") } }, 'its setting "key" must have a type: text, url, email, number, switch, choice'],
    [{ key: null }, 'its setting "key" must have a type: text, url, email, number, switch, choice'],
  ]) assert.deepEqual(checkSettingsDeclaration(settings), [problem]);
  assert.deepEqual(one({ type: "switch", label: { en: "x", fr: " ", ar: "س" }, default: true }), ['its setting "field" has no fr text']);
  assert.deepEqual(one({ type: "switch", label: words("x"), hint: { en: "x", fr: "x" }, default: true }), ['its setting "field"\'s hint has no ar text']);
  assert.deepEqual(one({ type: "switch", label: words("x"), default: true, min: 3 }), ['its setting "field" has "min", which a switch setting does not take']);
  assert.deepEqual(one({ type: "switch", label: words("x") }), ['its setting "field"\'s default must be on or off']);
  assert.deepEqual(one({ type: "number", label: words("x"), default: 5, max: 4 }), ['its setting "field"\'s default must be at most 4']);
  assert.deepEqual(one({ type: "number", label: words("x"), default: 5, min: Number.NaN }), ['its setting "field"\'s min must be a number']);
  assert.deepEqual(one({ type: "text", label: words("x"), maxLength: SETTINGS_LIMITS.text + 1 }), ['its setting "field"\'s maxLength must be 1 to 5000']);
  assert.deepEqual(one({ type: "choice", label: words("x"), options: [], default: "" }), ['its setting "field" must have 1 to 50 options, each { value, label }']);
  assert.deepEqual(one({ type: "choice", label: words("x"), options: [{ value: "a", label: words("A") }, { value: "a", label: words("B") }], default: "a" }), ['its setting "field" has two options with one value']);
  assert.deepEqual(one({ type: "choice", label: words("x"), options: [{ value: "a", label: words("A") }], default: "c" }), ['its setting "field"\'s default must be one of its options']);
  const many = Object.fromEntries(Array.from({ length: SETTINGS_LIMITS.fields + 1 }, (_, index) => [`f${index}`, { type: "switch", label: words("x"), default: true }]));
  assert.deepEqual(checkSettingsDeclaration(many), ["it declares 33 settings; at most 32"]);
});

test("takes a value only of its own kind and within its limits", () => {
  const label = words("x");
  for (const [field, good, bad] of [
    [{ type: "text", label }, ["", "hello", "x".repeat(500)], ["x".repeat(501), 4, null]],
    [{ type: "url", label }, ["", "https://a.dz/x"], ["http://a.dz", "javascript:alert(1)", "a.dz"]],
    [{ type: "email", label }, ["", "a@b.dz"], ["a@b", "a b@c.dz"]],
    [{ type: "number", label, default: 1, min: 1, max: 9, integer: true }, [1, 9], [0, 10, 1.5, "3", Number.NaN, Infinity]],
    [{ type: "switch", label, default: true }, [true, false], ["true", 1]],
    [{ type: "choice", label, options: [{ value: "a", label }], default: "a" }, ["a"], ["b", ""]],
  ]) {
    for (const value of good) assert.equal(settingProblem(field, value), null, `${field.type} ${String(value).slice(0, 20)}`);
    for (const value of bad) assert.equal(typeof settingProblem(field, value), "string", `${field.type} ${String(value).slice(0, 20)}`);
  }
});

test("always gives every declared setting, a stored value only while its field still takes it, and nothing undeclared", () => {
  const passport = { settings: { rate: { type: "number", label: words("x"), default: 10, max: 50 }, name: { type: "text", label: words("x") } } };
  assert.deepEqual(resolveSettings(undefined, { rate: 3 }), {});
  assert.deepEqual(resolveSettings(passport.settings, {}), { rate: 10, name: "" });
  assert.deepEqual(resolveSettings(passport.settings, { rate: 20, name: "VIP", gone: 1 }), { rate: 20, name: "VIP" });
  assert.deepEqual(resolveSettings(passport.settings, { rate: 51, name: 4 }), { rate: 10, name: "" });
  assert.equal(resolveSettings({ toString: passport.settings.name }, {}).toString, "");
  const values = resolveSettings(passport.settings, {});
  assert.throws(() => { values.rate = 1; });
  assert.equal(settingsOf(passport, { settings: values }), values);
});

test("handles only the store's events, each with the scopes that open what it carries", () => {
  assert.equal(EVENT_TYPES.length, 27);
  assert.deepEqual(checkEventHandlers(undefined, new Set()), []);
  assert.deepEqual(checkEventHandlers({ "order.confirmed": run }, new Set(["orders:read"])), []);
  assert.deepEqual(checkEventHandlers([], new Set()), ["its events are { type: handler }"]);
  assert.deepEqual(checkEventHandlers({ "order.confirmed": 1 }, new Set(["orders:read"])), ['its handler of "order.confirmed" is not a function']);
  assert.deepEqual(checkEventHandlers({ "order.sold": run, toString: run }, new Set(["orders:read"])), ['it handles "order.sold", which is not one of the store\'s events', 'it handles "toString", which is not one of the store\'s events']);
  assert.deepEqual(checkEventHandlers({ "review.submitted": run }, new Set()), ['it handles "review.submitted", which needs the scopes "orders:read" and "reviews:read"']);
  assert.deepEqual(checkEventHandlers({ "review.submitted": run }, new Set(["orders:read"])), ['it handles "review.submitted", which needs the scope "reviews:read"']);
  for (const type of EVENT_TYPES) {
    assert.ok(EVENT_SCOPES[type].length > 0, type);
    assert.deepEqual(checkEventHandlers({ [type]: run }, new Set(EVENT_SCOPES[type])), [], type);
    for (const scope of EVENT_SCOPES[type]) assert.equal(checkEventHandlers({ [type]: run }, new Set(EVENT_SCOPES[type].filter((other) => other !== scope))).length, 1, `${type} without ${scope}`);
  }
});

test("accepts jobs that say when they run, and refuses the rest", () => {
  assert.deepEqual(checkSchedules(undefined), []);
  assert.deepEqual(checkSchedules({ sync: { every: "15m", run }, "daily-report": { every: "day", at: "20:00", run }, weekly: { every: "week", on: "sunday", at: "08:30", run } }), []);
  assert.deepEqual(checkSchedules([]), ["its schedules are { name: job }"]);
  assert.deepEqual(checkSchedules({ Sync: { every: "1h", run } }), ['its schedule "Sync" must be 1–64 lowercase letters, digits and single hyphens, starting with a letter']);
  assert.deepEqual(checkSchedules({ sync: { every: "1m", run } }), ['its schedule "sync" must run every 5m, 15m, 30m, 1h, 6h, 12h, day or week']);
  for (const at of [undefined, "8:00", "24:00", "20:60"]) assert.deepEqual(checkSchedules({ sync: { every: "day", at, run } }), ['its schedule "sync" needs the time it runs at, as "HH:MM"'], String(at));
  assert.deepEqual(checkSchedules({ sync: { every: "week", on: "Sunday", at: "08:00", run } }), ['its schedule "sync" needs the day it runs on, such as "sunday"']);
  assert.deepEqual(checkSchedules({ sync: { every: "1h" } }), ['its schedule "sync" has no run function']);
  assert.deepEqual(checkSchedules({ sync: null }).length, 2);
  const many = Object.fromEntries(Array.from({ length: SCHEDULE_LIMITS.schedules + 1 }, (_, index) => [`job${index}`, { every: "1h", run }]));
  assert.deepEqual(checkSchedules(many), ["it declares 9 schedules; at most 8"]);
});

test("finds the next time a job runs, always later than now, in Algeria's time", () => {
  const next = (timing, after) => nextRun(timing, new Date(after)).toISOString();
  assert.equal(next({ every: "5m" }, "2026-12-23T10:02:10.000Z"), "2026-12-23T10:05:00.000Z");
  assert.equal(next({ every: "5m" }, "2026-12-23T10:05:00.000Z"), "2026-12-23T10:10:00.000Z");
  assert.equal(next({ every: "6h" }, "2026-12-23T23:59:59.000Z"), "2026-12-24T00:00:00.000Z");
  assert.equal(next({ every: "day", at: "20:00" }, "2026-12-23T18:59:00.000Z"), "2026-12-23T19:00:00.000Z");
  assert.equal(next({ every: "day", at: "20:00" }, "2026-12-23T19:00:00.000Z"), "2026-12-24T19:00:00.000Z");
  assert.equal(next({ every: "day", at: "00:30" }, "2026-12-23T23:10:00.000Z"), "2026-12-23T23:30:00.000Z");
  assert.equal(next({ every: "day", at: "00:30" }, "2026-12-23T23:30:00.000Z"), "2026-12-24T23:30:00.000Z");
  assert.equal(next({ every: "week", on: "sunday", at: "08:00" }, "2026-12-23T10:00:00.000Z"), "2026-12-27T07:00:00.000Z");
  assert.equal(next({ every: "week", on: "sunday", at: "08:00" }, "2026-12-27T07:00:00.000Z"), "2027-01-03T07:00:00.000Z");
  assert.equal(next({ every: "week", on: "thursday", at: "00:15" }, "2026-12-23T22:00:00.000Z"), "2026-12-23T23:15:00.000Z");
});
