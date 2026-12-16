import { z } from "zod";
import { listRevisions, revertToRevision } from "../../trips/revisions.js";
import { DESTRUCTIVE, READ, TripId, defineTool, llmActor, requirePlan, type ToolContext } from "./common.js";

/** Truncates by code points, ending with "…" when cut. */
function truncate(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

export function registerHistoryTools(ctx: ToolContext): void {
  const { db, actor } = ctx;
  defineTool(
    ctx,
    "list_revisions",
    {
      description:
        "Plan revisions of a trip, newest first: id, time, actor, summary (truncated to 120 chars). Each revision holds the plan as it was before that change.",
      input: { tripId: TripId, limit: z.number().int().min(1).max(15).optional().describe("Default 10, max 15") },
      annotations: READ,
    },
    ({ tripId, limit }) => {
      requirePlan(db, tripId);
      return listRevisions(db, tripId)
        .slice(0, limit ?? 10)
        .map((r) => ({ ...r, summary: truncate(r.summary, 120) }));
    },
  );

  defineTool(
    ctx,
    "revert_to_revision",
    {
      description:
        "Undo: restore the plan as it was before revision revisionId (checks and notes are untouched). The restore itself is a new revision. Ask the user first.",
      input: { tripId: TripId, revisionId: z.number().int().min(1) },
      annotations: DESTRUCTIVE,
    },
    ({ tripId, revisionId }) => {
      revertToRevision(db, tripId, revisionId, llmActor(actor));
      return { ok: true, summary: listRevisions(db, tripId)[0]!.summary };
    },
  );
}
