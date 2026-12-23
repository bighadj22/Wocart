import { useCallback, useEffect, useRef, useState } from "react";

export interface CursorPage<Row, Cursor> {
  rows: Row[];
  /** Where the next page starts; null after the last one. */
  next: Cursor | null;
}

/**
 * A list the server pages by cursor: `more` adds the next page under what is
 * shown. `fetchPage` changes when what it lists changes (its search, its
 * filters); the list then starts again at its first page, the rows it had
 * staying until the answer. An answer for a list no longer asked for is
 * dropped. Null asks nothing.
 */
export function useCursorPage<Row, Cursor, More = unknown>(fetchPage: ((from: Cursor | null) => Promise<CursorPage<Row, Cursor> & More>) | null) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [last, setLast] = useState<{ page: CursorPage<Row, Cursor> & More; of: typeof fetchPage } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const ticket = useRef(0);
  const from = useRef<Cursor | null>(null);

  const load = useCallback(
    async (start: Cursor | null) => {
      if (!fetchPage) return;
      const mine = ++ticket.current;
      from.current = start;
      setLoading(true);
      setError(null);
      try {
        const page = await fetchPage(start);
        if (mine !== ticket.current) return;
        setRows((current) => (start === null ? page.rows : [...(current ?? []), ...page.rows]));
        setLast({ page, of: fetchPage });
      } catch (cause) {
        if (mine === ticket.current) setError(cause);
      } finally {
        if (mine === ticket.current) setLoading(false);
      }
    },
    [fetchPage],
  );

  useEffect(() => void load(null), [load]);

  const next = last && last.of === fetchPage ? last.page.next : null;
  return {
    /** What was read so far; null until the first answer. */
    rows,
    /** The page answered last. */
    last: last?.page ?? null,
    loading,
    error,
    /** Reads the next page; null when there is none, or when the rows shown answer an older question. */
    more: next === null ? null : () => void load(next),
    /** Asks again for the page that failed. */
    retry: () => void load(from.current),
  };
}
