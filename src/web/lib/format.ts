import type { Day, Stop, TripDoc } from "../../shared/trip.js";

const WEEKDAYS = ["Dom", "Lun", "Mar", "Mer", "Gio", "Ven", "Sab"];

export function formatStopTime(stop: Pick<Stop, "startTime" | "endTime" | "timeLabel">): string {
  if (stop.startTime && stop.endTime) return `${stop.startTime} – ${stop.endTime}`;
  if (stop.timeLabel) return stop.timeLabel;
  return stop.startTime ?? "";
}

function parts(date: string): { weekday: string; day: number } {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return { weekday: WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!, day: d };
}

export function formatDayChip(day: Pick<Day, "date">): string {
  const { weekday, day: d } = parts(day.date);
  return `${weekday} ${d}`;
}

export function formatDateRange(start: string, end: string): string {
  const months = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
  const f = (s: string) => {
    const d = Number(s.slice(8, 10));
    return `${d} ${months[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
  };
  return start === end ? f(start) : `${f(start)} – ${f(end)}`;
}

export function progress(doc: Pick<TripDoc, "days" | "checks">): { done: number; total: number } {
  const ids = new Set(doc.days.flatMap((d) => d.stops.map((s) => s.id)));
  const done = new Set(doc.checks.map((c) => c.stopId).filter((id) => ids.has(id)));
  return { done: done.size, total: ids.size };
}

/** "Gio 10 · 10:00" from a local datetime; "" when null. */
export function formatBookingWhen(startsAt: string | null): string {
  if (!startsAt) return "";
  const { weekday, day } = parts(startsAt.slice(0, 10));
  return `${weekday} ${day} · ${startsAt.slice(11, 16)}`;
}
