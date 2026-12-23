import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { visiPatch } from "./visi-patch.ts";

export default defineConfig({
  plugins: [visiPatch(), react()],
  server: { port: 5173, open: false },
});
