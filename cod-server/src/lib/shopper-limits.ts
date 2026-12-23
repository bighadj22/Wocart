import type { Context } from "hono";
import type { AppContext } from "@/types";
import { storefrontClientIp } from "@/lib/storefront-client-ip";

/** Seconds the shopper limiter counts over (`REVIEW_RATE_LIMITER`). */
export const SHOPPER_LIMIT_SECONDS = 60;

/** Whether a shopper may try again now: each key counts on its own, and one over its limit refuses. A limiter that is absent or fails lets them through. */
export async function shopperMay(c: Context<AppContext>, keys: readonly string[]): Promise<boolean> {
  const limiter = c.env.REVIEW_RATE_LIMITER;
  if (!limiter) return true;
  for (const key of keys) {
    try {
      if (!(await limiter.limit({ key })).success) return false;
    } catch {
      continue;
    }
  }
  return true;
}

/** Tries at an order's number and phone are counted together wherever they are made, per order and per shopper, so neither can be guessed. */
export function orderProofKeys(c: Context<AppContext>, orderNumber: string): string[] {
  const ip = storefrontClientIp(c);
  return [`order-status:${orderNumber.trim().toUpperCase()}`, ...(ip ? [`order-status-ip:${ip}`] : [])];
}
