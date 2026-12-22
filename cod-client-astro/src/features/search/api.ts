import { apiFetch } from "@/lib/api";
import type { QuickSearchAnswer } from "../../../../cod-shared/queries/quick-search";

export type { FoundCustomer, FoundOrder, FoundProduct, QuickSearchAnswer } from "../../../../cod-shared/queries/quick-search";

/** A few orders, customers and products that match, of the kinds the member may read. */
export async function quickSearch(typed: string): Promise<QuickSearchAnswer> {
  return (await apiFetch<{ data: QuickSearchAnswer }>(`/api/search?q=${encodeURIComponent(typed)}`)).data;
}
