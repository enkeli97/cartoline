import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Db } from "../db/index.js";
import { INSTRUCTIONS } from "./instructions.js";
import type { McpActor, ToolContext } from "./tools/common.js";
import { registerReadTools } from "./tools/read.js";
import { registerTripTools } from "./tools/trip.js";
import { registerContentTools } from "./tools/content.js";
import { registerHistoryTools } from "./tools/history.js";

/** One server per request (stateless); every write is attributed to `llm:<actor.userId>`. */
export function createMcpServer(db: Db, actor: McpActor): McpServer {
  const server = new McpServer({ name: "viaggi", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  const ctx: ToolContext = { db, actor, server };
  registerReadTools(ctx);
  registerTripTools(ctx);
  registerContentTools(ctx);
  registerHistoryTools(ctx);
  return server;
}
