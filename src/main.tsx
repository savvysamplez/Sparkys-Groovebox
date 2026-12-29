import { getCurrentWindow } from "@tauri-apps/api/window";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { MathsWindow } from "./MathsWindow";
import { VisualsWindow } from "./VisualsWindow";
import { startTheme } from "./themed";
import { startTurning } from "./turning";
import "./styles.css";

startTheme();
startTurning();

const { label } = getCurrentWindow();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {label === "visuals" ? <VisualsWindow /> : label === "maths" ? <MathsWindow /> : <App />}
  </StrictMode>,
);
