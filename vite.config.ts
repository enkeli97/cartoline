import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const api = `http://127.0.0.1:${process.env.API_PORT ?? 3000}`;

export default defineConfig({
  root: "src/web",
  plugins: [
    svelte(),
    // App shell only: no runtime caching, so /api, /health and other origins always go to the network.
    VitePWA({
      strategies: "generateSW",
      filename: "sw.js",
      manifest: false, // public/manifest.webmanifest, written by hand
      injectRegister: false, // src/web/lib/app-update.ts
      workbox: {
        globPatterns: ["**/*.{html,js,css,woff2,svg,png,webmanifest}"],
        navigateFallback: "/index.html",
        // The paths the server keeps for itself (src/server/http/static.ts).
        navigateFallbackDenylist: [/^\/(api|health|mcp|oauth|\.well-known)(\/|$)/],
        clientsClaim: true,
        skipWaiting: false, // app-update.ts decides when
        cleanupOutdatedCaches: true,
        inlineWorkboxRuntime: true,
        sourcemap: false,
      },
    }),
  ],
  build: { outDir: "../../dist/web", emptyOutDir: true },
  // Vite's string shorthand rewrites Host, and the API then refuses the page's writes as cross-origin
  // (src/server/http/same-origin.ts). Keeping Host leaves that check as it is.
  server: { port: 5173, proxy: { "/api": { target: api, changeOrigin: false }, "/health": api } },
});
