import { z } from "zod";

/** Below this, a search would match nearly everything. */
export const QUICK_SEARCH_MIN = 2;

export const quickSearchSchema = z.object({
  q: z.string().trim().min(QUICK_SEARCH_MIN).max(100).describe("What was typed: an order number, a tracking number, a name, a phone (with spaces or +213 too), an email or a SKU"),
});
