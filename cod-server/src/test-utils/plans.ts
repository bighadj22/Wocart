/**
 * The query plan of every statement a piece of work prepares, as D1 would run
 * it: what a test reads to prove that a list walks its index and never a
 * whole table.
 */
import { drizzle } from "drizzle-orm/d1";
import * as schema from "@/db/schema";
import type { TestD1 } from "./d1";

export async function plansOf(d1: TestD1, work: (db: TestD1["db"]) => Promise<unknown>): Promise<string[]> {
  const texts: string[] = [];
  const recording = new Proxy(d1.raw, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (key === "prepare") return (text: string) => (texts.push(text), target.prepare(text));
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  await work(drizzle(recording, { schema }) as never);
  return Promise.all(
    texts.map(async (text) => {
      const nothing = (text.match(/\?/g) ?? []).map(() => null);
      const { results } = await d1.raw.prepare(`EXPLAIN QUERY PLAN ${text}`).bind(...nothing).all<{ detail: string }>();
      return results.map((row) => row.detail).join(" | ");
    }),
  );
}
