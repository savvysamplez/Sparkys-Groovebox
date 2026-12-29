// Puts the theme on this window. Each window keeps a note of the last one, so it opens in the right
// colours, and the other windows hear when that note changes.

import { useSyncExternalStore } from "react";
import { drawingsOf, fromText, GROOVEBOX, isDark, namesOf, toText, type Drawings, type Theme } from "./theme";

const NOTE = "theme";
let worn = GROOVEBOX;
let drawn: Drawings = drawingsOf(worn);
const waiting = new Set<() => void>();
const listen = (again: () => void) => (waiting.add(again), () => void waiting.delete(again));

/** The colours for drawing with, now. It's a new one each time the theme changes. */
export const drawings = () => drawn;
/** The same, for something that has to be drawn again when they change. */
export const useDrawings = () => useSyncExternalStore(listen, drawings);

function put(theme: Theme) {
  worn = theme;
  drawn = drawingsOf(theme);
  const { style } = document.documentElement;
  style.colorScheme = isDark(drawn.ground) ? "dark" : "light";
  for (const [name, value] of Object.entries(namesOf(theme))) style.setProperty(name, value);
  waiting.forEach((again) => again());
}

/** Changes every window at once. */
export function wear(theme: Theme) {
  const text = toText(theme);
  if (text !== toText(worn)) put(theme);
  if (localStorage.getItem(NOTE) !== text) localStorage.setItem(NOTE, text);
}

export function startTheme() {
  put(fromText(localStorage.getItem(NOTE) ?? "") ?? GROOVEBOX);
  window.addEventListener("storage", (e) => {
    const theme = e.key === NOTE && fromText(e.newValue ?? "");
    if (theme) put(theme);
  });
}
