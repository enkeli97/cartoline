import { z } from "zod";
import { listRevisions, revertToRevision } from "../../trips/revisions.js";
import { DESTRUCTIVE, READ, TripId, defineTool, llmActor, requirePlan, type ToolContext } from "./common.js";

export function registerHistoryTools({ server, db, actor }: ToolContext): void {
  defineTool(
    server,
    "list_revisions",
    {
      description:
        "Plan revisions of a trip, newest first: id, time, actor, summary. Each revision holds the plan as it was before that change.",
      input: { tripId: TripId, limit: z.number().int().min(1).max(50).optional().describe("Default 10, max 50") },
      annotations: READ,
    },
    ({ tripId, limit }) => {
      requirePlan(db, tripId);
      return listRevisions(db, tripId).slice(0, limit ?? 10);
    },
  );

  defineTool(
    server,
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
