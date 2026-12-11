import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const buildId = Date.now().toString(36);

export default defineConfig({
  plugins: [
    react(),
    {
      name: "cyber-gestion-versioned-service-worker",
      apply: "build",
      closeBundle() {
        const source = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
        writeFileSync(resolve(process.cwd(), "dist/sw.js"), source.replace("__CYBER_BUILD_ID__", buildId));
      },
    },
  ],
});
