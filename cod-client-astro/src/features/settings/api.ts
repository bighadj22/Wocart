import { apiFetch } from "@/lib/api";
import type { PaymentChoice, StoreConfig, UpdateStoreData } from "./types";
import type { StoreSummary } from "./store-summary";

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

export async function getMyStore() {
  return (await apiFetch<DataEnvelope<StoreConfig>>("/api/stores/me")).data;
}

/** The store's name, domain, logo and language, which every signed-in member may read. */
export async function getStoreSummary() {
  return (await apiFetch<DataEnvelope<StoreSummary>>("/api/stores/me/summary")).data;
}

export async function updateMyStore(data: UpdateStoreData) {
  return (await apiFetch<DataEnvelope<StoreConfig>>("/api/stores/me", json({ method: "PATCH", body: JSON.stringify(data) }))).data;
}

export async function getPaymentChoice() {
  return (await apiFetch<DataEnvelope<PaymentChoice>>("/api/stores/me/payment-choice")).data;
}

/** `uncheckedStorefront`: the merchant goes on although the store's site did not say what its theme can do. */
export async function savePaymentChoice(input: { cashOnDelivery: boolean; uncheckedStorefront?: true }) {
  return (await apiFetch<DataEnvelope<PaymentChoice>>("/api/stores/me/payment-choice", json({ method: "PUT", body: JSON.stringify(input) }))).data;
}
