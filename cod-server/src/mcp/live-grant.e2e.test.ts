/**
 * An agent's grant as the member stands now, on real D1: what the member
 * consented to, narrowed by who they are today, never widened.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import * as schema from "@/db/schema";
import { liveGrant } from "./live-grant";
import type { McpProps } from "./props";

const T = "2026-12-09T08:00:00.000Z";
let d1: TestD1;

const grant = (userId: string, role: "admin" | "staff", scopes: string[]): McpProps => ({ userId, role, scopes, name: "Old name", email: "old@shop.dz" });

beforeAll(async () => {
  d1 = await createTestD1();
  await d1.db.insert(schema.users).values([
    { id: "u-owner", name: "Bilal", email: "bilal@shop.dz", role: "admin", status: "active", apiKey: "cod_owner" },
    { id: "u-lina", name: "Lina", email: "lina@shop.dz", role: "staff", status: "active", apiKey: "cod_lina" },
    { id: "u-gone", name: "Gone", email: "gone@shop.dz", role: "staff", status: "inactive", apiKey: "cod_gone" },
    { id: "u-former", name: "Former", email: "former@shop.dz", role: "staff", status: "active", apiKey: "cod_former" },
  ]);
  await d1.db.insert(schema.userScopes).values([
    { id: "s1", userId: "u-lina", scope: "orders:read", grantedBy: "u-owner", grantedAt: T },
    { id: "s2", userId: "u-lina", scope: "customers:read", grantedBy: "u-owner", grantedAt: T },
    { id: "s3", userId: "u-former", scope: "orders:read", grantedBy: "u-owner", grantedAt: T },
  ]);
}, 120_000);
afterAll(async () => d1?.dispose());

describe("liveGrant", () => {
  it("keeps what an active member consented to and still holds, with their name and email as they are now", async () => {
    expect(await liveGrant(d1.raw, grant("u-lina", "staff", ["orders:read"]))).toEqual({ userId: "u-lina", role: "staff", scopes: ["orders:read"], name: "Lina", email: "lina@shop.dz" });
  });

  it("drops a permission taken away since, and never adds one they hold but did not grant", async () => {
    expect((await liveGrant(d1.raw, grant("u-lina", "staff", ["orders:read", "orders:update"])))!.scopes).toEqual(["orders:read"]);
  });

  it("gives nothing for a member turned off or removed", async () => {
    expect(await liveGrant(d1.raw, grant("u-gone", "staff", []))).toBeNull();
    expect(await liveGrant(d1.raw, grant("u-nobody", "admin", []))).toBeNull();
  });

  it("keeps an admin's grant as granted, and makes a former admin staff with only what they still hold", async () => {
    expect((await liveGrant(d1.raw, grant("u-owner", "admin", [])))).toMatchObject({ role: "admin", scopes: [] });
    expect((await liveGrant(d1.raw, grant("u-owner", "admin", ["orders:read"])))).toMatchObject({ role: "admin", scopes: ["orders:read"] });
    expect(await liveGrant(d1.raw, grant("u-former", "admin", []))).toMatchObject({ role: "staff", scopes: [], name: "Former", email: "former@shop.dz" });
    expect((await liveGrant(d1.raw, grant("u-former", "admin", ["orders:read", "settings:view"])))!.scopes).toEqual(["orders:read"]);
  });

  it("never makes a staff grant an admin's, even for a member promoted since", async () => {
    expect((await liveGrant(d1.raw, grant("u-owner", "staff", ["orders:read"])))).toMatchObject({ role: "staff", scopes: ["orders:read"] });
  });
});
