/**
 * What the followed ad accounts spent in some days, in dinars: the Ads
 * report's total (report.ts) without reading its ads, orders and creatives.
 */
import { and, eq, sql } from "drizzle-orm";
import type { AppDb } from "../db/client";
import { exchangeRates, marketingAccountRates, marketingAccounts, marketingDaily } from "../db/schema";
import { spendInDinars, type Period } from "./report";

export interface AdSpend {
  dinars: number;
  /** Currencies with spend left out, as no rate says what it cost. */
  unrated: string[];
}

export async function adSpendIn(db: AppDb, { from, to }: Period): Promise<AdSpend> {
  const [days, rates, accountRates] = await db.batch([
    db
      .select({ accountId: marketingDaily.accountId, currency: marketingDaily.currency, day: marketingDaily.day, spendMicros: sql<number>`sum(${marketingDaily.spendMicros})`.as("spent") })
      .from(marketingAccounts)
      .innerJoin(marketingDaily, and(eq(marketingDaily.platform, marketingAccounts.platform), eq(marketingDaily.accountId, marketingAccounts.accountId), sql`${marketingDaily.day} between ${from} and ${to}`))
      .where(and(eq(marketingAccounts.platform, "meta"), eq(marketingAccounts.followed, true)))
      .groupBy(marketingDaily.accountId, marketingDaily.currency, marketingDaily.day),
    db.select({ currency: exchangeRates.currency, centimesPerUnit: exchangeRates.centimesPerUnit, validFrom: exchangeRates.validFrom }).from(exchangeRates),
    db
      .select({ accountId: marketingAccountRates.accountId, validFrom: marketingAccountRates.validFrom, chargedMicros: marketingAccountRates.chargedMicros, paidCentimes: marketingAccountRates.paidCentimes })
      .from(marketingAccountRates)
      .where(eq(marketingAccountRates.platform, "meta")),
  ]);
  let dinars = 0;
  const unrated = new Set<string>();
  for (const day of days) {
    const cost = spendInDinars(day, rates, accountRates);
    if (cost !== null) dinars += cost;
    else if (day.spendMicros > 0) unrated.add(day.currency);
  }
  return { dinars, unrated: [...unrated] };
}
