import { useEffect, type RefObject } from "react";

/**
 * Keeps the chosen item of a strip that scrolls sideways in its middle: when
 * the choice changes, when the strip gets its width (only once its page is
 * revealed), and when its items grow, such as by their counts.
 */
export function useChosenInSight(strip: RefObject<HTMLElement | null>, chosen: string, choice: string) {
  useEffect(() => {
    const row = strip.current;
    if (!row) return;
    const center = () => {
      const item = row.querySelector(chosen);
      if (!item || row.scrollWidth <= row.clientWidth) return;
      const [frame, box] = [row.getBoundingClientRect(), item.getBoundingClientRect()];
      row.scrollLeft += box.left + box.width / 2 - (frame.left + frame.width / 2);
    };
    center();
    const watch = new ResizeObserver(center);
    for (const one of [row, ...row.children]) watch.observe(one);
    return () => watch.disconnect();
  }, [strip, chosen, choice]);
}
