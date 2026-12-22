import { apiFetch } from "@/lib/api";
import type { PushDeviceView, PushEvent } from "../../../../cod-shared/push/model";
import type { Locale } from "@/i18n/config";
import type { BrowserSubscription } from "./browser";

export type { PushDeviceView, PushEvent };

export interface MyDevices {
  publicKey: string;
  devices: PushDeviceView[];
}

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const init: RequestInit = body === undefined ? { method } : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  return (await apiFetch<{ data: T }>(`/api/push/devices${path}`, init)).data;
}

const at = (id: string) => `/${encodeURIComponent(id)}`;

export const myDevices = () => call<MyDevices>("");

export const registerDevice = ({ endpoint, keys }: BrowserSubscription, name: string, language: Locale, replaces?: string) =>
  call<PushDeviceView>("", "POST", { endpoint, keys, name, language, replaces });

export const chooseEvents = (id: string, events: PushEvent[]) => call<PushDeviceView>(`${at(id)}/events`, "PUT", { events });

export const removeDevice = (id: string) => call<void>(at(id), "DELETE");

export const sendTest = (id: string) => call<{ sent: boolean; ended: boolean; tag: string }>(`${at(id)}/test`, "POST");
