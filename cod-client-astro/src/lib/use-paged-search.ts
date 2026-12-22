import { useCallback, useRef, useState } from "react";
import { useCursorPage, type CursorPage } from "@/hooks/use-cursor-page";
import { useSettled } from "@/hooks/use-settled";

export type FoundPage<Row, Cursor> = CursorPage<Row, Cursor>;

/** A list searched on the server and read page by page: a new search starts from its first page once typing pauses. */
export function usePagedSearch<Row, Cursor>(read: (query: string, from: Cursor | null) => Promise<FoundPage<Row, Cursor>>, enabled = true) {
  const [query, setQuery] = useState("");
  const asked = useSettled(query).trim();
  const latest = useRef(read);
  latest.current = read;

  const fetchPage = useCallback(async (from: Cursor | null) => ({ ...(await latest.current(asked, from)), answers: asked }), [asked]);
  const { last, ...list } = useCursorPage<Row, Cursor, { answers: string }>(enabled ? fetchPage : null);

  return {
    query,
    setQuery,
    ...list,
    /** The search `rows` answers: behind `query` while typing. */
    answered: last?.answers ?? "",
  };
}
