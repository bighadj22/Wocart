import { useCallback, useEffect, useRef, useState } from "react";
import { isUploadFolder } from "../../../../cod-shared/media/keys";
import type { MediaImage } from "../../../../cod-shared/media/model";
import { IMAGES_PER_CHANGE, nameOfFile } from "../../../../cod-shared/media/names";
import * as api from "./api";
import type { LibraryImage, MediaFolderInfo } from "./api";

/** Every image; the two folders images are uploaded into; or the id of a folder the merchant made. */
export type LibraryFolder = string;
export const EVERY_IMAGE = "all";

const SEARCH_PAUSE_MS = 300;

interface LibraryState {
  images: LibraryImage[];
  next: string | null;
  status: "loading" | "ready" | "error";
}

const LOADING: LibraryState = { images: [], next: null, status: "loading" };

/** The merchant's folder `folder` names; null for the ones every store has. */
export const ownFolder = (folder: LibraryFolder): string | null => (folder === EVERY_IMAGE || isUploadFolder(folder) ? null : folder);

function shownIn(folder: LibraryFolder, image: Pick<LibraryImage, "key" | "folderId">): boolean {
  if (folder === EVERY_IMAGE) return true;
  return isUploadFolder(folder) ? image.folderId === null && image.key.startsWith(`${folder}/`) : image.folderId === folder;
}

/** The store's images as one list that grows a page at a time, and follows what is added to it, moved and deleted; and the merchant's folders. */
export function useMediaLibrary() {
  const [folder, setFolder] = useState<LibraryFolder>(EVERY_IMAGE);
  const [folders, setFolders] = useState<MediaFolderInfo[] | null>(null);
  const [search, setSearch] = useState("");
  /** What the list was searched for: `search` once the merchant stops typing. */
  const [query, setQuery] = useState("");
  const [state, setState] = useState<LibraryState>(LOADING);
  const [loadingMore, setLoadingMore] = useState(false);
  /** The list on screen: an answer to an earlier one is dropped. */
  const list = useRef(0);
  const open = useRef(folder);
  open.current = folder;
  const foldersRead = useRef(false);

  useEffect(() => {
    const wanted = search.trim();
    if (wanted === query) return;
    const timer = window.setTimeout(() => setQuery(wanted), wanted ? SEARCH_PAUSE_MS : 0);
    return () => window.clearTimeout(timer);
  }, [query, search]);

  const read = useCallback((after?: string | null) => api.listImages({ folder: folder === EVERY_IMAGE ? undefined : folder, search: query, after }), [folder, query]);

  const readFolders = useCallback(async () => {
    setFolders(await api.listFolders());
    foldersRead.current = true;
  }, []);

  const load = useCallback(async () => {
    const mine = ++list.current;
    setState(LOADING);
    setLoadingMore(false);
    try {
      const [page] = await Promise.all([read(), foldersRead.current ? undefined : readFolders()]);
      if (mine === list.current) setState({ ...page, status: "ready" });
    } catch {
      if (mine === list.current) setState({ ...LOADING, status: "error" });
    }
  }, [read, readFolders]);

  useEffect(() => {
    void load();
    return () => void (list.current += 1);
  }, [load]);

  const loadMore = useCallback(async () => {
    if (state.next === null || loadingMore) return;
    const mine = list.current;
    setLoadingMore(true);
    try {
      const page = await read(state.next);
      if (mine !== list.current) return;
      setState((current) => {
        const held = new Set(current.images.map((image) => image.key));
        return { ...current, images: [...current.images, ...page.images.filter((image) => !held.has(image.key))], next: page.next };
      });
    } finally {
      if (mine === list.current) setLoadingMore(false);
    }
  }, [loadingMore, read, state.next]);

  /** An image just uploaded from `file` into `folderId`, first in the list; not when the merchant has opened another folder since. */
  const add = useCallback((image: MediaImage, file: File, folderId: string | null) => {
    const added = { ...image, thumbUrl: image.url, name: nameOfFile(file.name), folderId, createdAt: new Date().toISOString() };
    if (!shownIn(open.current, added)) return;
    setState((current) => ({ ...current, images: [added, ...current.images.filter((held) => held.key !== image.key)] }));
  }, []);

  /** Runs a change on images a request at a time, and reads on when nothing is left of the page on screen. */
  const change = useCallback(
    async (keys: readonly string[], request: (part: string[]) => Promise<(image: LibraryImage) => LibraryImage | null>) => {
      const gone = new Set<string>();
      for (let i = 0; i < keys.length; i += IMAGES_PER_CHANGE) {
        const part = keys.slice(i, i + IMAGES_PER_CHANGE);
        const changed = await request(part);
        const inPart = new Set(part);
        const next = (image: LibraryImage) => (inPart.has(image.key) ? changed(image) : image);
        for (const image of state.images) if (next(image) === null) gone.add(image.key);
        setState((current) => ({ ...current, images: current.images.flatMap((image) => next(image) ?? []) }));
      }
      if (state.next !== null && state.images.every((image) => gone.has(image.key))) void load();
    },
    [load, state.images, state.next],
  );

  /** Deletes images; the ones the store still shows stay in the list and are answered. */
  const remove = useCallback(
    async (keys: readonly string[]): Promise<{ deleted: number; shown: string[] }> => {
      const shown: string[] = [];
      await change(keys, async (part) => {
        const kept = new Set((await api.releaseImages(part)).shown);
        shown.push(...kept);
        return (image) => (kept.has(image.key) ? image : null);
      });
      return { deleted: keys.length - shown.length, shown };
    },
    [change],
  );

  /** Puts images in a folder of the merchant's, or in none. */
  const move = useCallback(
    (keys: readonly string[], folderId: string | null) =>
      change(keys, async (part) => {
        await api.moveImages(part, folderId);
        return (image) => {
          const moved = { ...image, folderId };
          return shownIn(open.current, moved) ? moved : null;
        };
      }).catch((cause: unknown) => {
        void readFolders().catch(() => undefined);
        throw cause;
      }),
    [change, readFolders],
  );

  const rename = useCallback(async (key: string, name: string) => {
    const renamed = await api.renameImage(key, name);
    setState((current) => ({ ...current, images: current.images.map((image) => (image.key === key ? { ...image, name: renamed.name } : image)) }));
    return renamed;
  }, []);

  const createFolder = useCallback(
    async (name: string) => {
      const made = await api.createFolder(name);
      await readFolders();
      return made;
    },
    [readFolders],
  );

  const renameFolder = useCallback(
    async (id: string, name: string) => {
      await api.renameFolder(id, name);
      await readFolders();
    },
    [readFolders],
  );

  /** Deletes a folder, and shows every image: its own are kept, in no folder. */
  const deleteFolder = useCallback(
    async (id: string) => {
      await api.deleteFolder(id);
      setFolder(EVERY_IMAGE);
      await readFolders();
    },
    [readFolders],
  );

  return { ...state, folder, setFolder, folders: folders ?? [], search, setSearch, searching: query !== "", loadingMore, reload: load, loadMore, add, remove, move, rename, createFolder, renameFolder, deleteFolder };
}

export type MediaLibraryView = ReturnType<typeof useMediaLibrary>;
