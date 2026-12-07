import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // Hosted at https://hofsnake.github.io/practice-tracker/
  base: "/practice-tracker/",
  plugins: [react()],
  server: { port: 5173, strictPort: true },
});
