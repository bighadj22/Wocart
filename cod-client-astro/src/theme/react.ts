import { useEffect, useState } from "react";
import { applyPalette, applyTheme, detectPalette, detectTheme, type Palette, type Theme } from "./config";

export function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(() => detectTheme());

  useEffect(() => {
    const sync = () => setTheme(detectTheme());
    window.addEventListener("codflow:theme", sync);
    return () => window.removeEventListener("codflow:theme", sync);
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  return theme;
}

export function usePalette(): Palette {
  const [palette, setPalette] = useState<Palette>(() => detectPalette());

  useEffect(() => {
    const sync = () => setPalette(detectPalette());
    window.addEventListener("codflow:palette", sync);
    return () => window.removeEventListener("codflow:palette", sync);
  }, []);

  useEffect(() => {
    applyPalette(palette);
  }, [palette]);

  return palette;
}
