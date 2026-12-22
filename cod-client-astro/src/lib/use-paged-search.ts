import { useEffect, useRef, useState } from "react";

const TYPING_PAUSE_MS = 250;

export interface FoundPage<Row, Cursor> {
  rows: Row[];
  /** Where the next page starts; null after the last one. */
  next: Cursor | null;
}

/**
 * A list searched on the server and read page by page: a new search starts
 * from its first page once typing pauses, `more` adds the next one, and an
 * answer that arrives after a newer question is dropped.
 */
export function usePagedSearch<Row, Cursor>(read: (query: string, from: Cursor | null) => Promise<FoundPage<Row, Cursor>>, enabled = true) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [next, setNext] = useState<Cursor | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [answered, setAnswered] = useState("");
  const ticket = useRef(0);
  const asked = useRef(query);
  const from = useRef<Cursor | null>(null);

  async function load(start: Cursor | null) {
    const mine = ++ticket.current;
    from.current = start;
    setLoading(true);
    setError(null);
    try {
      const page = await read(query.trim(), start);
      if (mine !== ticket.current) return;
      setRows((current) => (start === null ? page.rows : [...(current ?? []), ...page.rows]));
      setNext(page.next);
      setAnswered(query.trim());
    } catch (cause) {
      if (mine === ticket.current) setError(cause);
    } finally {
      if (mine === ticket.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (!enabled) return;
    const typing = asked.current !== query;
    asked.current = query;
    const timer = window.setTimeout(() => void load(null), typing ? TYPING_PAUSE_MS : 0);
    return () => window.clearTimeout(timer);
  }, [query, enabled]);

  return {
    query,
    setQuery,
    /** What was found so far; null until the first answer. */
    rows,
    /** The search `rows` answers: behind `query` while typing. */
    answered,
    loading,
    error,
    /** Reads the next page; null when there is none. */
    more: next === null ? null : () => void load(next),
    /** Asks again for the page that failed. */
    retry: () => void load(from.current),
  };
}
