import { useCallback, useEffect, useRef, useState } from "react";
import type { UploadFolder } from "../../../../cod-shared/media/keys";
import type { MediaImage } from "../../../../cod-shared/media/model";
import { listImages, RELEASE_LIMIT, releaseImages, type LibraryImage } from "./api";

export type LibraryFolder = "all" | UploadFolder;

interface LibraryState {
  images: LibraryImage[];
  next: string | null;
  status: "loading" | "ready" | "error";
}

const LOADING: LibraryState = { images: [], next: null, status: "loading" };

/** The store's images as one list that grows a page at a time, and follows what is added to it and deleted from it. */
export function useMediaLibrary() {
  const [folder, setFolder] = useState<LibraryFolder>("all");
  const [state, setState] = useState<LibraryState>(LOADING);
  const [loadingMore, setLoadingMore] = useState(false);
  /** The list on screen: an answer to an earlier one is dropped. */
  const list = useRef(0);
  const open = useRef(folder);
  open.current = folder;

  const load = useCallback(async () => {
    const mine = ++list.current;
    setState(LOADING);
    setLoadingMore(false);
    try {
      const page = await listImages({ folder: folder === "all" ? undefined : folder });
      if (mine === list.current) setState({ ...page, status: "ready" });
    } catch {
      if (mine === list.current) setState({ ...LOADING, status: "error" });
    }
  }, [folder]);

  useEffect(() => {
    void load();
    return () => void (list.current += 1);
  }, [load]);

  const loadMore = useCallback(async () => {
    if (state.next === null || loadingMore) return;
    const mine = list.current;
    setLoadingMore(true);
    try {
      const page = await listImages({ folder: folder === "all" ? undefined : folder, after: state.next });
      if (mine !== list.current) return;
      setState((current) => {
        const held = new Set(current.images.map((image) => image.key));
        return { ...current, images: [...current.images, ...page.images.filter((image) => !held.has(image.key))], next: page.next };
      });
    } finally {
      if (mine === list.current) setLoadingMore(false);
    }
  }, [folder, loadingMore, state.next]);

  /** An image just uploaded, first in the list; not when the merchant has opened another folder since. */
  const add = useCallback((image: MediaImage) => {
    if (open.current !== "all" && !image.key.startsWith(`${open.current}/`)) return;
    const added = { ...image, thumbUrl: image.url, createdAt: new Date().toISOString() };
    setState((current) => ({ ...current, images: [added, ...current.images.filter((held) => held.key !== image.key)] }));
  }, []);

  /** Deletes images; the ones the store still shows stay in the list and are answered. */
  const remove = useCallback(async (keys: readonly string[]): Promise<{ deleted: number; shown: string[] }> => {
    const shown: string[] = [];
    const deleted = new Set<string>();
    for (let i = 0; i < keys.length; i += RELEASE_LIMIT) {
      const part = keys.slice(i, i + RELEASE_LIMIT);
      const result = await releaseImages(part);
      const kept = new Set(result.shown);
      for (const key of part) if (!kept.has(key)) deleted.add(key);
      setState((current) => ({ ...current, images: current.images.filter((image) => !deleted.has(image.key)) }));
      shown.push(...result.shown);
    }
    if (state.next !== null && state.images.every((image) => deleted.has(image.key))) void load();
    return { deleted: deleted.size, shown };
  }, [load, state.images, state.next]);

  return { ...state, folder, setFolder, loadingMore, reload: load, loadMore, add, remove };
}

export type MediaLibraryView = ReturnType<typeof useMediaLibrary>;
