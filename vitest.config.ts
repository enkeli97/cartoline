import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

// scrypt (N=2^17) makes login flow tests slow on a loaded CI runner.
const timeouts = { testTimeout: 30_000, hookTimeout: 30_000 };

export default defineConfig({
  test: {
    projects: [
      { test: { name: "node", include: ["tests/**/*.test.ts"], exclude: ["tests/web/components/**"], ...timeouts } },
      {
        // Real Svelte components in jsdom: only for behaviour that depends on mounting and live props.
        plugins: [svelte()],
        resolve: { conditions: ["browser"] },
        test: { name: "components", environment: "jsdom", include: ["tests/web/components/**/*.test.ts"], ...timeouts },
      },
    ],
  },
});
