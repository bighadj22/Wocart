/** What a customer list is ordered by: when they joined, their name, how many orders they placed, what they spent. */
export const CUSTOMER_SORTS = ["created", "name", "orders", "spent"] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number];
