import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { defineConfig, type Plugin } from "vite";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";

const require = createRequire(import.meta.url);

/**
 * MapLibre GL JS v6 loads its Web Worker as a sibling `./maplibre-gl-worker.mjs`
 * relative to `import.meta.url`, which 404s under Vite's `/node_modules/.vite/deps/`
 * and hashed production `/assets/` bundles. Syncing the pre-built worker into `public/`
 * lets Vite serve it untouched (no `/@vite/client` injection inside the worker thread)
 * in both dev and production builds.
 */
function syncMaplibreWorker() {
  const src = require.resolve("maplibre-gl/dist/maplibre-gl-worker.mjs");
  const destDir = path.resolve(import.meta.dirname, "public");
  const dest = path.join(destDir, "maplibre-gl-worker.mjs");
  fs.mkdirSync(destDir, { recursive: true });
  const srcStat = fs.statSync(src);
  const destStat = fs.existsSync(dest) ? fs.statSync(dest) : null;
  if (!destStat || destStat.size !== srcStat.size || destStat.mtimeMs < srcStat.mtimeMs) {
    fs.copyFileSync(src, dest);
  }
}

function maplibreWorkerPlugin(): Plugin {
  return {
    name: "festita-maplibre-worker",
    buildStart() {
      syncMaplibreWorker();
    },
    configureServer() {
      syncMaplibreWorker();
    },
  };
}

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  server: {
    port: 3000,
  },
  plugins: [
    maplibreWorkerPlugin(),
    tailwindcss(),
    tanstackStart(),
    nitro({
      preset: "node-server",
    }),
    viteReact(),
  ],
});
