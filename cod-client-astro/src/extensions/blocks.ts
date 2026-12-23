/** The storefront blocks of the extensions that are on: what an editor offers where a theme takes one. */
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

type Words = { ar: string; en: string; fr: string };

export interface StorefrontBlockChoice {
  /** What a theme's `extensionBlock` field keeps: `<extension>/<block>`. */
  readonly block: string;
  /** The extension's name. */
  readonly extension: string;
  readonly label: Words;
  readonly about: Words | null;
  /** It shows only on a page with a product. */
  readonly needsProduct: boolean;
}

/** Null until they are known, and while the store cannot say. */
export function useStorefrontBlocks(): readonly StorefrontBlockChoice[] | null {
  const [blocks, setBlocks] = useState<readonly StorefrontBlockChoice[] | null>(null);
  useEffect(() => {
    let alive = true;
    apiFetch<{ data: StorefrontBlockChoice[] }>("/api/extensions/blocks").then(
      ({ data }) => alive && setBlocks(data),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);
  return blocks;
}
