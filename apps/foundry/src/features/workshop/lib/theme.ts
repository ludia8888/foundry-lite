import type { CSSProperties } from "react";
import type { AppThemePreset } from "./app-model";

export function themeVariables(preset: AppThemePreset): CSSProperties {
  const palettes = {
    ocean: ["#087f8c", "#e7f6f7", "#102d35"],
    indigo: ["#4f46e5", "#efefff", "#202044"],
    emerald: ["#087f5b", "#e8f7f0", "#12352a"],
    amber: ["#b45309", "#fff4df", "#3f2615"],
    graphite: ["#475569", "#eef2f6", "#172033"],
  } as const;
  const [accent, accentSoft, nav] = palettes[preset];
  return {
    "--workshop-accent": accent,
    "--workshop-accent-soft": accentSoft,
    "--workshop-nav": nav,
    "--workshop-ink": "#162033",
    "--workshop-canvas": "#f3f5f7",
    "--workshop-subtle": "#f7f9fb",
    "--workshop-line": "#e1e6eb",
  } as CSSProperties;
}
