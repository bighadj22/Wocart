/**
 * Migration 0089 on real D1: ads reporting. Every existing row stays as it
 * was and the new tables start empty; a number of Meta's is never negative;
 * one ad has one row per day and one region one row per campaign and day;
 * removing a connection keeps its ad accounts and their history; and the
 * reads the sync and the reports make use their indexes.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getTableConfig } from "drizzle-orm/sqlite-core";
import { createTestD1, type TestD1 } from "@/test-utils/d1";
import { marketingAccounts, marketingConnections, marketingDaily, marketingDailyRegions, marketingObjects, marketingSyncRuns } from "../../../cod-shared/db/schema";

let d1: TestD1;
const T = "2026-11-15T08:00:00.000Z";
const all = async <R = Record<string, unknown>>(sql: string, ...binds: unknown[]) => (await d1.raw.prepare(sql).bind(...binds).all<R>()).results;
const run = (sql: string, ...binds: unknown[]) => d1.raw.prepare(sql).bind(...binds).run();
const plan = async (sql: string) => (await all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`)).map((row) => row.detail).join(" | ");
let before: { orders: Array<Record<string, unknown>>; attribution: unknown[]; pixels: unknown[] };

const NEW_TABLES = ["marketing_connections", "marketing_accounts", "marketing_objects", "marketing_daily", "marketing_daily_regions", "marketing_sync_runs"];

const insert = (table: string, row: Record<string, unknown>) => {
  const columns = Object.keys(row);
  return run(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, ...Object.values(row));
};

const day = (over: Record<string, unknown> = {}) => ({
  platform: "meta", ad_id: "120003", day: "2026-11-14", account_id: "1588", campaign_id: "120001", adset_id: "120002", currency: "USD",
  attribution_setting: "1d_view_7d_click", spend_micros: 1_250_000, impressions: 300, reach: 280, clicks: 12, link_clicks: 9, outbound_clicks: 9,
  landing_page_views: 6, video_plays: 200, video_3s_views: 90, video_thruplays: 20, video_p25: 50, video_p50: 30, video_p75: 20, video_p95: 12, video_p100: 10,
  purchases: 1, purchase_value_micros: 29_000_000, leads: 0, checkouts: 2, adds_to_cart: 0, content_views: 8, messaging_started: 0, windows_json: null, fetched_at: T,
  ...over,
});

beforeAll(async () => {
  d1 = await createTestD1({ before: "0089_meta_ads_reporting.sql" });
  await d1.raw.batch(
    [
      `INSERT INTO customers (id, name, phone, wilaya, created_at) VALUES ('c1', 'Amel', '0551234567', 'Alger', '${T}')`,
      `INSERT INTO orders (id, order_number, customer_id, customer_name, phone, wilaya_id, commune_id, price, status, delivery_type, created_at, updated_at) VALUES ('o1', 'N-1', 'c1', 'Amel', '0551234567', 16, 'c-16-001', 5000, 'new', 'home', '${T}', '${T}')`,
      `INSERT INTO order_attribution (order_id, method, channel, platform, campaign_id, adset_id, ad_id, created_at, updated_at) VALUES ('o1', 'captured', 'paid_social', 'meta', '120001', '120002', '120003', '${T}', '${T}')`,
    ].map((sql) => d1.raw.prepare(sql)),
  );
  before = { orders: await all("SELECT * FROM orders"), attribution: await all("SELECT * FROM order_attribution"), pixels: await all("SELECT * FROM store_pixel_config") };
  await d1.applyRemaining();
}, 120_000);

afterAll(async () => {
  await d1?.dispose();
});

/** `rows` with only the columns of `like`: later migrations add their own. */
const withColumnsOf = (like: Record<string, unknown>, rows: Record<string, unknown>[]) => rows.map((row) => Object.fromEntries(Object.keys(like).map((column) => [column, row[column]])));

describe("migration 0089", () => {
  it("keeps every order, its attribution and the pixel setup as they were, and starts with no ads data", async () => {
    expect(withColumnsOf(before.orders[0]!, await all("SELECT * FROM orders"))).toEqual(before.orders);
    expect(await all("SELECT * FROM order_attribution")).toEqual(before.attribution);
    expect(await all("SELECT * FROM store_pixel_config")).toEqual(before.pixels);
    for (const table of NEW_TABLES) expect(await all(`SELECT count(*) AS n FROM ${table}`), table).toEqual([{ n: 0 }]);
  });

  it("refuses a negative number of Meta's and keeps one row per ad and day", async () => {
    await expect(insert("marketing_daily", day({ spend_micros: -1 }))).rejects.toThrow(/CHECK/);
    await expect(insert("marketing_daily", day({ impressions: -5 }))).rejects.toThrow(/CHECK/);
    await insert("marketing_daily", day());
    await expect(insert("marketing_daily", day({ spend_micros: 9 }))).rejects.toThrow(/UNIQUE|PRIMARY/);
    await insert("marketing_daily", day({ day: "2026-11-15" }));
    expect(await all("SELECT day, spend_micros FROM marketing_daily ORDER BY day")).toEqual([
      { day: "2026-11-14", spend_micros: 1_250_000 },
      { day: "2026-11-15", spend_micros: 1_250_000 },
    ]);
  });

  it("keeps one region row per campaign and day, and allows a region Meta could not place", async () => {
    const region = { platform: "meta", campaign_id: "120001", day: "2026-11-14", region: "Algiers Province", account_id: "1588", currency: "USD", wilaya_id: 16, spend_micros: 260_000, impressions: 40, link_clicks: 1, fetched_at: T };
    await insert("marketing_daily_regions", region);
    await insert("marketing_daily_regions", { ...region, region: "Unknown", wilaya_id: null });
    await expect(insert("marketing_daily_regions", region)).rejects.toThrow(/UNIQUE|PRIMARY/);
    await expect(insert("marketing_daily_regions", { ...region, region: "Oran Province", spend_micros: -1 })).rejects.toThrow(/CHECK/);
  });

  it("keeps an ad account and its days when its connection is removed", async () => {
    await insert("marketing_connections", { id: "k1", platform: "meta", label: "Main", access_token: "secret", status: "ok", created_at: T, updated_at: T });
    await insert("marketing_accounts", { platform: "meta", account_id: "1588", connection_id: "k1", name: "Shop", currency: "USD", timezone_name: "Africa/Algiers", followed: 1, created_at: T, updated_at: T });
    await expect(insert("marketing_accounts", { platform: "meta", account_id: "9", connection_id: "k1", name: "X", currency: "DZD", timezone_name: "Africa/Algiers", followed: 2, created_at: T, updated_at: T })).rejects.toThrow(/CHECK/);
    await expect(insert("marketing_accounts", { platform: "meta", account_id: "8", connection_id: "nope", name: "X", currency: "DZD", timezone_name: "Africa/Algiers", created_at: T, updated_at: T })).rejects.toThrow(/FOREIGN KEY/);
    await run("DELETE FROM marketing_connections WHERE id = 'k1'");
    expect(await all("SELECT account_id, connection_id, followed FROM marketing_accounts")).toEqual([{ account_id: "1588", connection_id: null, followed: 1 }]);
    expect(await all("SELECT count(*) AS n FROM marketing_daily")).toEqual([{ n: 2 }]);
  });

  it("reads an account's days, objects and runs through their indexes", async () => {
    expect(await plan("SELECT * FROM marketing_daily WHERE platform = 'meta' AND account_id = '1588' AND day BETWEEN '2026-11-01' AND '2026-11-15'")).toMatch(/USING INDEX marketing_daily_account_day/);
    expect(await plan("SELECT * FROM marketing_daily WHERE platform = 'meta' AND ad_id IN ('1', '2') AND day >= '2026-11-01'")).toMatch(/USING (INDEX sqlite_autoindex_marketing_daily_1|PRIMARY KEY)/);
    expect(await plan("SELECT * FROM marketing_daily_regions WHERE platform = 'meta' AND account_id = '1588' AND day >= '2026-11-01'")).toMatch(/USING INDEX marketing_daily_regions_account_day/);
    expect(await plan("SELECT * FROM marketing_objects WHERE platform = 'meta' AND account_id = '1588' AND level = 'ad'")).toMatch(/USING INDEX marketing_objects_account/);
    expect(await plan("SELECT * FROM marketing_accounts WHERE connection_id = 'k1'")).toMatch(/USING (COVERING )?INDEX marketing_accounts_connection/);
    expect(await plan("DELETE FROM marketing_sync_runs WHERE started_at < '2026-10-01'")).toMatch(/USING (COVERING )?INDEX marketing_sync_runs_started/);
    expect(await plan("SELECT * FROM marketing_sync_runs WHERE platform = 'meta' AND account_id = '1588' ORDER BY started_at DESC LIMIT 5")).toMatch(/USING INDEX marketing_sync_runs_account/);
  });

  it("has exactly the columns the shared schema reads, in the same order", async () => {
    for (const table of [marketingConnections, marketingAccounts, marketingObjects, marketingDaily, marketingDailyRegions, marketingSyncRuns]) {
      const config = getTableConfig(table);
      const columns = (await all<{ name: string; notnull: number }>(`PRAGMA table_info(${config.name})`)).map((c) => [c.name, c.notnull === 1]);
      expect(columns, config.name).toEqual(config.columns.map((c) => [c.name, c.notNull]));
    }
  });
});
