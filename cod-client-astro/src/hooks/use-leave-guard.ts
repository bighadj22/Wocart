import { useEffect } from "react";

/**
 * While `unsaved`, leaving the page asks first, in the browser's own words.
 * A link inside the dashboard changes the page without the browser asking, so
 * it is handed to the browser as an ordinary one.
 */
export function useLeaveGuard(unsaved: boolean): void {
  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: Event) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    document.addEventListener("astro:before-preparation", ask);
    return () => {
      window.removeEventListener("beforeunload", ask);
      document.removeEventListener("astro:before-preparation", ask);
    };
  }, [unsaved]);
}
