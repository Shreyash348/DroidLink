import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  // Relative base is required: production preloads via file:// in Electron,
  // so "/assets/..." would resolve outside the app and render a blank window.
  base: "./",
  root: "src/renderer",
  plugins: [react(), tailwindcss()],
  build: { outDir: "../../dist/renderer", emptyOutDir: true },
  server: { port: 5173, strictPort: true },
});
