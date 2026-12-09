import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const django = "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: django },
      "/admin": { target: django },
      "/static": { target: django },
    },
  },
});
