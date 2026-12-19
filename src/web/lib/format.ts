import type { Booking, Day, Stop, TripDoc } from "../../shared/trip.js";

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

const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

/** "22 – 25 apr 2026", "28 dic 2026 – 2 gen 2027"; shared month/year are written once. */
export function formatDateRange(start: string, end: string): string {
  const d = (s: string) => Number(s.slice(8, 10));
  const m = (s: string) => MONTHS[Number(s.slice(5, 7)) - 1];
  const y = (s: string) => s.slice(0, 4);
  if (start === end) return `${d(start)} ${m(start)} ${y(start)}`;
  if (y(start) !== y(end)) return `${d(start)} ${m(start)} ${y(start)} – ${d(end)} ${m(end)} ${y(end)}`;
  if (m(start) !== m(end)) return `${d(start)} ${m(start)} – ${d(end)} ${m(end)} ${y(end)}`;
  return `${d(start)} – ${d(end)} ${m(end)} ${y(end)}`;
}

export function progress(doc: Pick<TripDoc, "days" | "checks">): { done: number; total: number } {
  const ids = new Set(doc.days.flatMap((d) => d.stops.map((s) => s.id)));
  const done = new Set(doc.checks.map((c) => c.stopId).filter((id) => ids.has(id)));
  return { done: done.size, total: ids.size };
}

/** "Gio 10 · 10:00" from a local datetime, "Gio 10" from a date without a time; "" when null. */
export function formatBookingWhen(startsAt: string | null): string {
  if (!startsAt) return "";
  const { weekday, day } = parts(startsAt.slice(0, 10));
  const time = startsAt.slice(11, 16);
  return time ? `${weekday} ${day} · ${time}` : `${weekday} ${day}`;
}

/** By start: a date without a time comes before the timed bookings of that day, no date comes last. */
export function compareBookings(a: Pick<Booking, "startsAt">, b: Pick<Booking, "startsAt">): number {
  return (a.startsAt ?? "9999").localeCompare(b.startsAt ?? "9999");
}

export type MapMarker = { lat: number; lng: number; label: string; kind: "home" | "stop" };

/** Home marker first when present, then stops numbered from 1. */
export function stopMarkers(day: Pick<Day, "stops">, homeBase: TripDoc["homeBase"]): MapMarker[] {
  const out: MapMarker[] = [];
  if (homeBase) out.push({ lat: homeBase.lat, lng: homeBase.lng, label: "H", kind: "home" });
  day.stops.forEach((s, i) => out.push({ lat: s.lat, lng: s.lng, label: String(i + 1), kind: "stop" }));
  return out;
}

export function routeLatLngs(day: Pick<Day, "stops">, homeBase: TripDoc["homeBase"]): [number, number][] {
  const pts: [number, number][] = day.stops.map((s) => [s.lat, s.lng]);
  return homeBase ? [[homeBase.lat, homeBase.lng], ...pts] : pts;
}

export function markerState(stop: Pick<Stop, "id">, checks: { stopId: string }[]): "done" | "todo" {
  return checks.some((c) => c.stopId === stop.id) ? "done" : "todo";
}

/** Google Maps on a point, in the app where there is one; it works with the areas downloaded there. */
export function mapsPointUrl(p: { lat: number; lng: number }): string {
  return `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
}

/** Returns the URL only when it is an absolute http(s) URL, else null. */
export function safeHttpUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const p = new URL(u);
    return p.protocol === "http:" || p.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}
