import { useState } from "react";

/** The section an address opens a page on: `?section=cart`, or `#cart` in an older link; the first one otherwise. */
export function sectionOf<Id extends string>(ids: readonly [Id, ...Id[]], { search, hash }: { search: string; hash: string }): Id {
  const asked = new URLSearchParams(search).get("section") ?? hash.slice(1);
  return ids.find((id) => id === asked) ?? ids[0];
}

/** The open section of a page, kept in its address, so a reload or a shared link opens the same one. */
export function useSection<Id extends string>(ids: readonly [Id, ...Id[]]): [Id, (id: Id) => void] {
  const [open, setOpen] = useState(() => sectionOf(ids, window.location));
  return [
    open,
    (id) => {
      const url = new URL(window.location.href);
      url.hash = "";
      if (id === ids[0]) url.searchParams.delete("section");
      else url.searchParams.set("section", id);
      window.history.replaceState(window.history.state, "", url);
      setOpen(id);
    },
  ];
}
