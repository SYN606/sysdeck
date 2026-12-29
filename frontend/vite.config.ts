import os from "node:os";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  cacheDir: path.join(os.tmpdir(), "sysdeck-vite-cache"),
  plugins: [react(), tailwindcss()],
  build: {
    target: "es2022",
    reportCompressedSize: false,
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 950,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("node_modules/react/") ||
            id.includes("node_modules/react-dom/") ||
            id.includes("node_modules/react-router-dom/")
          ) {
            return "react";
          }
          if (id.includes("node_modules/@xterm/")) return "xterm";
          if (id.includes("node_modules/lucide-react/")) return "icons";
          if (id.includes("node_modules/hls.js/")) return "hls";
          if (
            id.includes("node_modules/@codemirror/lang-") ||
            id.includes("node_modules/@codemirror/legacy-modes/")
          ) {
            return "codemirror-langs";
          }
          if (
            id.includes("node_modules/@codemirror/") ||
            id.includes("node_modules/@uiw/") ||
            id.includes("node_modules/@lezer/")
          ) {
            return "codemirror-core";
          }
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:9090",
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
