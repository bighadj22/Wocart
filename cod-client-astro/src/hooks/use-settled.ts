import { useEffect, useState } from "react";

/** How long typing must stop before a list asks the server again. */
export const TYPING_PAUSE_MS = 250;

/** What was typed, once the typing pauses: a search asks the server once, not at every letter. */
export function useSettled(typed: string, pause = TYPING_PAUSE_MS): string {
  const [settled, setSettled] = useState(typed);
  useEffect(() => {
    if (typed === settled) return;
    const timer = window.setTimeout(() => setSettled(typed), pause);
    return () => window.clearTimeout(timer);
  }, [typed, settled, pause]);
  return settled;
}
