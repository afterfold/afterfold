import { createContext, createElement, type ReactNode } from "react";
import { Chart, defaults } from "chart.js/auto";

export const palette = { primary: "#3157d5", warn: "#c77700", error: "#c0362c", grid: "#e4e7ee" };

// Apply the palette to every chart.
defaults.color = "#1d2433";
defaults.borderColor = palette.grid;
Chart.defaults.font.family = "Inter, system-ui, sans-serif";

const ThemeContext = createContext(palette);

export function ThemeProvider({ children }: { children: ReactNode }) {
  return createElement(ThemeContext.Provider, { value: palette }, children);
}
