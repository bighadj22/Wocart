import { useCallback, useEffect, useState } from "react";
import { imageUses, type MediaUse } from "./api";

export type ImageUses = { status: "loading" | "error" } | { status: "ready"; uses: MediaUse[]; more: boolean };

/** Where the store shows an image, read when it is opened and again when `refused` turns: the store has just said it still shows it. */
export function useImageUses(key: string, refused: boolean): ImageUses & { reload: () => void } {
  const [state, setState] = useState<ImageUses>({ status: "loading" });
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let current = true;
    setState({ status: "loading" });
    imageUses(key).then(
      (found) => current && setState({ status: "ready", ...found }),
      () => current && setState({ status: "error" }),
    );
    return () => void (current = false);
  }, [key, reads, refused]);

  return { ...state, reload: useCallback(() => setReads((count) => count + 1), []) };
}
