import { useEffect, useState } from "react";
import { cachedStoreSummary, readStoreSummary, watchStoreSummary, type StoreSummary } from "./store-summary";

/** The store's name, domain, logo and language; null until they are known. */
export function useStoreSummary(): StoreSummary | null {
  const [store, setStore] = useState<StoreSummary | null>(cachedStoreSummary);
  useEffect(() => {
    readStoreSummary().then(setStore).catch(() => undefined);
    return watchStoreSummary(setStore);
  }, []);
  return store;
}
