import { useEffect, useState } from "react";
import { applyPalette, applySidebar, applyTheme, detectCustomPalette, detectPalette, detectSidebar, detectTheme, type Palette, type Sidebar, type Theme } from "./config";
import type { CustomPalette } from "./generate";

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

/** The palette this device made from its own colour, kept up to date as it changes. */
export function useCustomPalette(): CustomPalette | null {
  const [custom, setCustom] = useState<CustomPalette | null>(() => detectCustomPalette());

  useEffect(() => {
    const sync = () => setCustom(detectCustomPalette());
    window.addEventListener("codflow:palette", sync);
    return () => window.removeEventListener("codflow:palette", sync);
  }, []);

  return custom;
}

export function useSidebar(): Sidebar {
  const [sidebar, setSidebar] = useState<Sidebar>(() => detectSidebar());

  useEffect(() => {
    const sync = () => setSidebar(detectSidebar());
    window.addEventListener("codflow:sidebar", sync);
    return () => window.removeEventListener("codflow:sidebar", sync);
  }, []);

  useEffect(() => {
    applySidebar(sidebar);
  }, [sidebar]);

  return sidebar;
}
