import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  cacheDir: process.env.WEB_PORT
    ? "node_modules/.vite-" + Number(process.env.WEB_PORT)
    : undefined,
  server: {
    proxy: { "/api": "http://127.0.0.1:" + (process.env.API_PORT || 8080) },
  },
});
