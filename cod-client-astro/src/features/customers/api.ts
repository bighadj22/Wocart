import { apiFetch } from "@/lib/api";
import { exportPage, type ExportPage } from "@/lib/export";
import type { CustomerSort } from "../../../../cod-shared/customers/sorts";
import type {
  Customer,
  CustomerGroupMembership,
  CustomerOrderSummary,
  CustomerTagMembership,
} from "./types";

interface ListEnvelope<T> {
  success: boolean;
  data: T[];
  count?: number;
}

interface DataEnvelope<T> {
  success: boolean;
  data: T;
  message?: string;
}

function json(init: RequestInit = {}): RequestInit {
  return {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  };
}

export interface CustomerListParams {
  limit?: number;
  offset?: number;
  search?: string;
  wilayaId?: number;
  groupId?: string;
  tagId?: string;
  /** Leaves out the customers of this group. */
  exceptGroupId?: string;
  /** Leaves out the customers with this tag. */
  exceptTagId?: string;
  /** Only the customers who often send parcels back. */
  risky?: boolean;
  sort?: CustomerSort;
  direction?: "asc" | "desc";
}

const FILTERS = ["search", "wilayaId", "groupId", "tagId", "exceptGroupId", "exceptTagId", "risky"] as const;

function searchOf(params: Record<string, string | number | boolean | null | undefined>): URLSearchParams {
  return new URLSearchParams(Object.entries(params).flatMap(([key, value]) => (value == null || value === "" || value === false ? [] : [[key, String(value)]])));
}
const filtersOf = (params: CustomerListParams) => Object.fromEntries(FILTERS.map((key) => [key, params[key]]));

export async function listCustomers(params: CustomerListParams = {}) {
  const query = searchOf({ limit: params.limit ?? 100, offset: params.offset ?? 0, ...filtersOf(params), sort: params.sort, direction: params.direction });
  return apiFetch<ListEnvelope<Customer> & { total: number }>(`/api/customers?${query}`);
}

/** The next customers of a file, the newest first whatever the list is ordered by. */
export async function exportCustomers(params: CustomerListParams, cursor: string | null): Promise<ExportPage<Customer>> {
  return exportPage(await apiFetch(`/api/customers/export?${searchOf({ ...filtersOf(params), cursor })}`));
}

export async function getCustomer(id: string) {
  return (await apiFetch<DataEnvelope<Customer>>(`/api/customers/${encodeURIComponent(id)}`)).data;
}

export async function getCustomerOrders(id: string) {
  return (await apiFetch<ListEnvelope<CustomerOrderSummary>>(`/api/customers/${encodeURIComponent(id)}/orders`)).data;
}

export async function createCustomer(body: {
  name: string;
  phone: string;
  phone2?: string | null;
  email?: string;
  wilayaId: number;
  communeId: string;
  address?: string;
}) {
  return (await apiFetch<DataEnvelope<Customer>>("/api/customers", json({ method: "POST", body: JSON.stringify(body) }))).data;
}

export async function updateCustomer(id: string, body: Partial<{
  name: string;
  phone: string;
  phone2: string | null;
  email: string | null;
  wilayaId: number;
  communeId: string | null;
  address: string | null;
}>) {
  return (await apiFetch<DataEnvelope<Customer>>(`/api/customers/${encodeURIComponent(id)}`, json({ method: "PATCH", body: JSON.stringify(body) }))).data;
}

export function deleteCustomer(id: string) {
  return apiFetch<DataEnvelope<null>>(`/api/customers/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function getCustomerGroups(id: string) {
  return (await apiFetch<ListEnvelope<CustomerGroupMembership>>(`/api/customers/${encodeURIComponent(id)}/groups`)).data;
}

export async function getCustomerTags(id: string) {
  return (await apiFetch<ListEnvelope<CustomerTagMembership>>(`/api/customers/${encodeURIComponent(id)}/tags`)).data;
}

export function addCustomerToGroup(groupId: string, customerId: string) {
  return apiFetch<DataEnvelope<null>>(`/api/customer-groups/${encodeURIComponent(groupId)}/members`, json({ method: "POST", body: JSON.stringify({ customerId }) }));
}

export function removeCustomerFromGroup(groupId: string, customerId: string) {
  return apiFetch<DataEnvelope<null>>(`/api/customer-groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(customerId)}`, { method: "DELETE" });
}

export function assignCustomerTag(tagId: string, customerId: string) {
  return apiFetch<DataEnvelope<null>>(`/api/customer-tags/${encodeURIComponent(tagId)}/assignments`, json({ method: "POST", body: JSON.stringify({ customerId }) }));
}

export function unassignCustomerTag(tagId: string, customerId: string) {
  return apiFetch<DataEnvelope<null>>(`/api/customer-tags/${encodeURIComponent(tagId)}/assignments/${encodeURIComponent(customerId)}`, { method: "DELETE" });
}

