import { useCallback, useEffect, useRef, useState } from "react";

export interface Loaded<T> {
  /** The last answer; null until the first one. It stays while the next is asked for. */
  data: T | null;
  loading: boolean;
  /** Whether what was asked for last could not be read. */
  failed: boolean;
  reload: () => void;
}

/**
 * One thing a part of a page reads, so each part shows, waits and fails on
 * its own. `load` changes when what it reads changes; an answer to an
 * earlier one is dropped. Null asks nothing.
 */
export function useLoaded<T>(load: (() => Promise<T>) | null): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const ticket = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++ticket.current;
    setFailed(false);
    setLoading(load !== null);
    if (!load) return;
    try {
      const answer = await load();
      if (mine === ticket.current) setData(answer);
    } catch {
      if (mine === ticket.current) setFailed(true);
    } finally {
      if (mine === ticket.current) setLoading(false);
    }
  }, [load]);

  useEffect(() => void reload(), [reload]);

  return { data, loading, failed, reload: () => void reload() };
}
