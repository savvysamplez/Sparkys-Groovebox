import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * The Milkdrop converter's libraries turn text into code to find the window and to name
 * their functions. The app's security rules don't allow that, so this does both another way.
 */
const noTextAsCode: Plugin = {
  name: "no-text-as-code",
  transform(code, id) {
    if (!/hlslparser-js|milkdrop-preset-utils/.test(id)) return;
    const safe = code
      .replace(/(new )?Function\("return this"\)\(\)/g, "globalThis")
      .replace(/new Function\("body",[^]*?return body\.apply\(this, arguments\);[^]*?\)\(/g, "(body=>function(){return body.apply(this,arguments)})(");
    return { code: safe, map: null };
  },
};

export default defineConfig({
  plugins: [noTextAsCode, react(), tailwindcss()],
  clearScreen: false,
  build: { chunkSizeWarningLimit: 1100 }, // the visuals, which only load when they're opened
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
});
