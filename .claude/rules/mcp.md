---
paths:
  - "src/server/mcp/**"
  - "tests/server/mcp/**"
---
# MCP server (`src/server/mcp`)

- **Writes.** Every plan change goes through `changePlan`, `createTrip` or `revertToRevision` with the caller's `summary` (1–200 chars) and actor `llm:<userId>`. `add_note` writes a note, never a revision. Lookups that can fail run inside the `changePlan` callback, so a failed call writes nothing.
- **Write guard.** `defineTool` calls `ctx.guardWrite(tripId)` before every tool that is not read-only: per-grant throttle (20/min, 200/h; one process-wide `WriteThrottle` in `createMcpApp`) and the per-trip revision budget (2000 revisions / 200 MB). Tools that write no revision (`add_note`) pass `revisions: false`: throttle only. The budget is checked before the throttle, so a budget refusal uses no slot; a write whose handler then fails still uses one. A test walks every registered tool and checks the guard.
- **Logging.** Only `logError` and `securityLog` (fields `event`, `userId`, `clientId`, `ip`, `reason`, `suppressed` (count)). Lines that a single request can trigger go through `SecurityLogThrottle` (one a minute per reason and IP, with `suppressed`).
- **Ids.** New ids are `<trip-slug>-<8 random [a-z0-9]>` from `crypto.randomInt`, generated on the server, never derived from positions or counters, never reused.
- **Schemas.** The theme schema is `TripPlanBase.shape.theme` from `src/shared/trip.ts`; never redefine shared schemas here. Inputs have size caps (ids ≤ 100, titles ≤ 200, long texts ≤ 10000, `extra` depth ≤ 3).
- **Token budget.** Read results are compact JSON without null, empty or default fields. Every result stays ≤ 4096 bytes except `get_day`, `get_stop` and `get_guide`; a test pins the budget on an MCP-created trip at Dublin density.
- **Annotations.** Read tools `readOnlyHint: true`; `delete_*` and `revert_to_revision` `destructiveHint: true`.
- **Errors.** Italian messages with `isError: true`; `logError` logs only the error, never request bodies, headers or tokens.
- **HTTP.** Stateless Streamable HTTP, one server per request, listener on 127.0.0.1 only. JSON-RPC batches are rejected. Auth runs before the body is read: in production only `Authorization: Bearer` (`src/server/oauth/bearer.ts`), actor from the token's grant, never from `Tailscale-*` headers. OAuth routes are mounted only on this app. Host and Origin are checked against an allow-list.
- **Dev actor.** `CARTOLINE_MCP_DEV_USER` works only when `NODE_ENV !== "production"` and the request Host is loopback. Production never sets it. Any change here goes through the `security-reviewer` agent.
