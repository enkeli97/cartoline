import { defineConfig } from "vitest/config";

export default defineConfig({
  // scrypt (N=2^17) makes login flow tests slow on a loaded CI runner.
  test: { include: ["tests/**/*.test.ts"], testTimeout: 30_000, hookTimeout: 30_000 },
});
