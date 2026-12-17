import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { BadRequestError, RateLimitedError } from "../errors.js";
import { securityLog } from "../log.js";
import { INSTRUCTIONS } from "./instructions.js";
import { revisionBudget, type WriteThrottle } from "./throttle.js";
import type { McpActor, ToolContext } from "./tools/common.js";
import { registerReadTools } from "./tools/read.js";
import { registerTripTools } from "./tools/trip.js";
import { registerContentTools } from "./tools/content.js";
import { registerHistoryTools } from "./tools/history.js";

// Tool-input validation messages reach Claude and the users: Italian. Zod config is process-wide;
// shared schemas with explicit messages keep them.
z.config(z.locales.it());

export type McpServerOptions = {
  /** Process-wide write throttle (no throttling without it). */
  throttle?: WriteThrottle;
  /** Throttle key: the OAuth grant id. Default `dev:<userId>`. */
  throttleKey?: string;
};

const BUDGET_EXCEEDED = "Questo viaggio ha troppe revisioni: chiedi ad Antonio di fare pulizia";

/** One server per request (stateless); every write is attributed to `llm:<actor.userId>`. */
export function createMcpServer(db: Db, actor: McpActor, opts: McpServerOptions = {}): McpServer {
  const server = new McpServer({ name: "cartoline", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  const key = opts.throttleKey ?? `dev:${actor.userId}`;
  const guardWrite = (tripId?: string): void => {
    // Budget first: a refused write must not use a throttle slot.
    if (tripId !== undefined && !revisionBudget(db, tripId).ok) throw new BadRequestError(BUDGET_EXCEEDED);
    if (opts.throttle) {
      const r = opts.throttle.take(key);
      if (!r.ok) {
        if (opts.throttle.firstRefusal(key)) securityLog("rate_limited", { userId: actor.userId, reason: "mcp_writes" });
        throw new RateLimitedError(r.retryAfterS);
      }
    }
  };
  registerAllTools({ db, actor, server, guardWrite });
  return server;
}

/** Registers every tool on `ctx.server` (exported for the write-guard coverage test). */
export function registerAllTools(ctx: ToolContext): void {
  registerReadTools(ctx);
  registerTripTools(ctx);
  registerContentTools(ctx);
  registerHistoryTools(ctx);
}
