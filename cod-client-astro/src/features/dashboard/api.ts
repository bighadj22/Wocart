import { apiFetch } from "@/lib/api";
import type { ActivityWindow, OrderActivity, StoreMoney, ToDo } from "@/features/dashboard/model";

interface DataEnvelope<T> {
  data: T;
}

export async function getOrderActivity(days: ActivityWindow) {
  return (await apiFetch<DataEnvelope<OrderActivity>>(`/api/analytics/order-activity?days=${days}`)).data;
}

export async function getStoreMoney(days: ActivityWindow) {
  return (await apiFetch<DataEnvelope<StoreMoney>>(`/api/analytics/money?days=${days}`)).data;
}

export async function getToDo() {
  return (await apiFetch<DataEnvelope<ToDo>>("/api/analytics/to-do")).data;
}
