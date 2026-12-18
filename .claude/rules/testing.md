---
paths:
  - "tests/**"
  - "vitest.config.ts"
---
# Tests

- Test first: write the failing test, run it and see it fail for the expected reason, then implement.
- Every bug fix comes with a test that reproduces it.
- Server tests use a fresh SQLite database per test; never the developer's database.
- Web logic lives in pure functions under `src/web/lib/` with unit tests; Svelte components stay thin.
- Component tests (`tests/web/components/`, Vitest project `components`: jsdom plus the Svelte plugin) mount the real app, only for behaviour that depends on mounting or live props; everything else runs in the `node` project.
- MCP tools are tested through a real `Client` connected with `InMemoryTransport`.
- Before a commit: `npm run typecheck`, `npm run check:web`, `npm test`, `npm run build` all clean.
