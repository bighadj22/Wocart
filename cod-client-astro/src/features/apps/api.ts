import { ApiError, apiFetch } from "@/lib/api";
import type { AppKey } from "../../../../cod-shared/apps/catalog";
import type { AppSummary, BuiltInExtension, ExtensionSetting, ExtensionState, ExtensionToolsSwitch } from "./types";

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

const extensionRequest = async <T>(key: string, path: "state" | "settings" | "data", method: "PUT" | "DELETE", body?: unknown) =>
  (await apiFetch<DataEnvelope<T>>(`/api/extensions/${encodeURIComponent(key)}/${path}`, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) })).data;

/** An admin turns an extension on, agreeing to exactly the access they were shown, or off. */
export const switchExtension = (key: string, change: { enabled: true; grants: string[] } | { enabled: false }) => extensionRequest<ExtensionState>(key, "state", "PUT", change);

/** The server refused to turn it on because it asks for something else than the admin read. */
export const accessChangedMeanwhile = (error: unknown) => error instanceof ApiError && error.code === "EXTENSION_ACCESS_CHANGED";

/** Saves the settings and secrets given and keeps the others; a null secret is removed. */
export const saveExtensionForm = (key: string, form: { settings?: Record<string, string | number | boolean>; secrets?: Record<string, string | null> }) =>
  extensionRequest<{ settings: ExtensionSetting[] }>(key, "settings", "PUT", form);

/** Deletes everything the extension kept in the store, for good; it must be off. */
export const deleteExtensionData = (key: string) => extensionRequest<{ documents: number }>(key, "data", "DELETE");

/** Forget an App's setup and every key it holds. Whether the outside service it told stopped too, when the App had one to tell. */
export async function removeApp(key: AppKey): Promise<{ updatesStopped: boolean }> {
  const answer = await apiFetch<{ data?: { updatesStopped?: boolean } }>(`/api/apps/${key}`, { method: "DELETE" });
  return { updatesStopped: answer?.data?.updatesStopped ?? true };
}
