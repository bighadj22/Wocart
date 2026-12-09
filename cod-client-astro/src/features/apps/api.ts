import { ApiError, apiFetch } from "@/lib/api";
import type { AppKey } from "../../../../cod-shared/apps/catalog";
import type { AppSummary, BuiltInExtension, ExtensionToolsSwitch } from "./types";

export interface DataEnvelope<T> {
  success: boolean;
  data: T;
}

/** A JSON request to one App's own API, under `/api/apps/<key>`. */
export async function appRequest<T>(key: AppKey, path: "" | `/${string}`, method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE", body?: unknown): Promise<T> {
  const url = `/api/apps/${key}${path}`;
  if (method === "GET") return (await apiFetch<DataEnvelope<T>>(url)).data;
  return (await apiFetch<DataEnvelope<T>>(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) })).data;
}

/** The Apps the signed-in member may see, in catalog order, each with its App Status. */
export async function listApps() {
  return (await apiFetch<DataEnvelope<AppSummary[]>>("/api/apps")).data;
}

/** What the store was built with, as its server lists it. */
export async function listBuiltInExtensions() {
  return (await apiFetch<DataEnvelope<BuiltInExtension[]>>("/api/extensions")).data;
}

/** The server refused to turn tools on because they changed since the admin read them. */
export const toolsChangedMeanwhile = (error: unknown) => error instanceof ApiError && error.code === "EXTENSION_TOOLS_CHANGED";

/** An admin turns an extension's AI tools on, for the tools they were shown (their fingerprint), or off. */
export async function switchExtensionTools(key: string, enabled: boolean, fingerprint: string) {
  const body = enabled ? { enabled, fingerprint } : { enabled };
  return (await apiFetch<DataEnvelope<ExtensionToolsSwitch>>(`/api/extensions/${encodeURIComponent(key)}/mcp`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).data;
}

/** Forget an App's setup and every key it holds. Whether the outside service it told stopped too, when the App had one to tell. */
export async function removeApp(key: AppKey): Promise<{ updatesStopped: boolean }> {
  const answer = await apiFetch<{ data?: { updatesStopped?: boolean } }>(`/api/apps/${key}`, { method: "DELETE" });
  return { updatesStopped: answer?.data?.updatesStopped ?? true };
}
