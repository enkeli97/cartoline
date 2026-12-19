import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { z, ZodError } from "zod";
import type { Db } from "../../db/index.js";
import { BadRequestError, ConflictError, NotFoundError, RateLimitedError } from "../../errors.js";
import { logError } from "../../log.js";
import { loadPlan } from "../../trips/plan-store.js";
import type { Day, Stop, TripPlan } from "../../../shared/trip.js";
import { compact } from "../compact.js";

export { logError };

export type McpActor = { userId: string };
export type ToolContext = {
  db: Db;
  actor: McpActor;
  server: McpServer;
  /**
   * Runs before every write tool: throws `RateLimitedError` when the caller is over the write
   * throttle, and `BadRequestError` when `tripId` is given and the trip is over its revision budget.
   */
  guardWrite: (tripId?: string) => void;
};

/** Revision actor for MCP writes. */
export const llmActor = (actor: McpActor): string => `llm:${actor.userId}`;

export const READ: ToolAnnotations = { readOnlyHint: true, openWorldHint: false };
export const WRITE: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
export const DESTRUCTIVE: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

function errorText(err: unknown): string {
  if (
    err instanceof NotFoundError ||
    err instanceof BadRequestError ||
    err instanceof ConflictError ||
    err instanceof RateLimitedError
  )
    return err.message;
  if (err instanceof ZodError) {
    const issues = err.issues.slice(0, 3).map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message));
    return `Dati non validi: ${issues.join("; ")}`;
  }
  logError(err);
  return "Errore interno";
}

/** Runs a handler and turns its value into compact JSON text, or an Italian error result. */
export function respond(fn: () => unknown): CallToolResult {
  try {
    return { content: [{ type: "text", text: JSON.stringify(compact(fn())) }] };
  } catch (err) {
    return { isError: true, content: [{ type: "text", text: errorText(err) }] };
  }
}

/**
 * Registers a tool whose input is a Zod 4 object shape; the handler gets the parsed arguments.
 * Every tool that is not read-only calls `ctx.guardWrite` first, with the `tripId` argument when
 * the tool writes revisions (`revisions: false` for tools that never do, e.g. notes).
 */
export function defineTool<S extends z.ZodRawShape>(
  ctx: ToolContext,
  name: string,
  cfg: { description: string; input: S; annotations: ToolAnnotations; revisions?: false },
  handler: (args: z.infer<z.ZodObject<S>>) => unknown,
): void {
  const write = cfg.annotations.readOnlyHint !== true;
  ctx.server.registerTool(
    name,
    { description: cfg.description, inputSchema: z.object(cfg.input), annotations: cfg.annotations },
    async (args: unknown) =>
      respond(() => {
        const a = args as z.infer<z.ZodObject<S>>;
        if (write) {
          const tripId = (a as { tripId?: unknown }).tripId;
          ctx.guardWrite(cfg.revisions !== false && typeof tripId === "string" ? tripId : undefined);
        }
        return handler(a);
      }),
  );
}

// ---- lookups (Italian NotFound errors) ----

export function requirePlan(db: Db, tripId: string): TripPlan {
  const plan = loadPlan(db, tripId);
  if (!plan) throw new NotFoundError("Viaggio non trovato");
  return plan;
}

export function findDay(plan: TripPlan, dayId: string): Day {
  const day = plan.days.find((d) => d.id === dayId);
  if (!day) throw new NotFoundError("Giorno non trovato");
  return day;
}

export function findStop(plan: TripPlan, stopId: string): { day: Day; stop: Stop; index: number } {
  for (const day of plan.days) {
    const index = day.stops.findIndex((s) => s.id === stopId);
    if (index >= 0) return { day, stop: day.stops[index]!, index };
  }
  throw new NotFoundError("Tappa non trovata");
}

/** Every id currently used inside the plan (for collision-free id generation). */
export function planIds(plan: TripPlan): Set<string> {
  const ids = new Set<string>([plan.id]);
  for (const d of plan.days) {
    ids.add(d.id);
    for (const s of d.stops) {
      ids.add(s.id);
      for (const p of s.places) ids.add(p.id);
    }
  }
  for (const g of plan.guide) ids.add(g.id);
  for (const b of plan.bookings) ids.add(b.id);
  return ids;
}

/** Insert `item` at `position` (clamped; default end). */
export function insertAt<T>(list: T[], item: T, position?: number): T[] {
  const out = [...list];
  const at = position === undefined ? out.length : Math.max(0, Math.min(position, out.length));
  out.splice(at, 0, item);
  return out;
}

export function formatTime(s: Pick<Stop, "startTime" | "endTime" | "timeLabel">): string {
  if (s.startTime && s.endTime) return `${s.startTime}–${s.endTime}`;
  if (s.timeLabel) return s.timeLabel;
  return s.startTime ?? "";
}

// ---- input schemas (handoff hardening; messages in Italian) ----

export const TripId = z.string().min(1).max(100).describe("Trip id, e.g. dublino-2026");
export const Id = z.string().min(1).max(100);
export const Title = z.string().trim().min(1).max(200);
export const LongText = z.string().max(10000);

/** Kind-specific guide extras: plain JSON, strings ≤ 5000 chars, nesting depth ≤ 3. */
const Scalar = z.union([z.string().max(5000), z.number(), z.boolean(), z.null()]);
const Key = z.string().max(100);
const Extra2 = z.union([Scalar, z.array(Scalar).max(50), z.record(Key, Scalar)]);
const Extra1 = z.union([Scalar, z.array(Extra2).max(50), z.record(Key, Extra2)]);
export const Extra = z.record(Key, Extra1);

export const TIME_ORDER = "L'orario di fine non può precedere quello di inizio";
export const DATE_ORDER = "La data di fine non può precedere quella di inizio";

export function checkTimes(s: { startTime: string | null; endTime: string | null }): void {
  if (s.startTime && s.endTime && s.endTime < s.startTime) throw new BadRequestError(TIME_ORDER);
}
export function checkDates(p: { startDate: string; endDate: string }): void {
  if (p.endDate < p.startDate) throw new BadRequestError(DATE_ORDER);
}
export const Summary = z
  .string()
  .trim()
  .min(1, "Il riepilogo non può essere vuoto")
  .max(200, "Il riepilogo può avere al massimo 200 caratteri")
  .describe("Revision summary in Italian: what this change does (1–200 chars)");

function isCalendarDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export const CalendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data attesa nel formato AAAA-MM-GG")
  .refine(isCalendarDate, "Data inesistente")
  .describe("YYYY-MM-DD");

export const LocalDateOrDateTimeInput = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T([01]\d|2[0-3]):[0-5]\d)?$/, "Data attesa nel formato AAAA-MM-GG, oppure AAAA-MM-GGTHH:MM con l'orario")
  .refine((s) => isCalendarDate(s.slice(0, 10)), "Data inesistente")
  .describe("YYYY-MM-DDTHH:MM local time, or YYYY-MM-DD when the time is unknown (never a made-up 00:00)");

export const HHMMInput = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Ora attesa nel formato HH:MM")
  .describe("HH:MM, 24h");

export const Timezone = z
  .string()
  .min(1)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Fuso orario IANA non valido")
  .describe("IANA timezone, e.g. Europe/Lisbon");

export const HttpUrl = z
  .string()
  .max(2000)
  .regex(/^https?:\/\/\S+$/i, "Sono ammessi solo indirizzi http(s)://");

/** Wikipedia/Commons page title, never a URL (stored values are rendered as links). */
export const PageTitle = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine(
    (s) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(s) && !/^(javascript|data|vbscript):/i.test(s),
    "Indica il titolo della pagina, non un URL",
  );

export const Lat = z.number().min(-90).max(90);
export const Lng = z.number().min(-180).max(180);
export const Position = z.number().int().min(0).describe("0-based position; default: end");
