import type { ProfileData } from "../contracts/types";
export type Prefs = ProfileData["preferences"];
export const DAY = 86_400_000;
const formatters = new Map<string, Intl.DateTimeFormat>();

export function local(iso: string, timezone: string) {
  let fmt = formatters.get(timezone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    formatters.set(timezone, fmt);
  }
  const value = fmt.format(new Date(iso));
  return { date: value.slice(0, 10), clock: value.slice(-5) };
}

export function quiet(clock: string, hours: Prefs["quietHours"]) {
  if (!hours) return false;
  return hours.start < hours.end ? clock >= hours.start && clock < hours.end : clock >= hours.start || clock < hours.end;
}

export function nextPermitted(ms: number, p: Prefs) {
  let at = ms;
  while (quiet(local(new Date(at).toISOString(), p.timezone).clock, p.quietHours)) {
    at = (Math.floor(at / 60_000) + 1) * 60_000;
  }
  return new Date(at).toISOString();
}

export function digestDate(now: string, timezone: string, weekly: boolean) {
  const { date, clock } = local(now, timezone);
  const day = new Date(Date.parse(date) - (clock < "09:00" ? DAY : 0));
  if (weekly) day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
  return day.toISOString().slice(0, 10);
}

export function beforeSlot(instant: string, slot: string, timezone: string) {
  const { date, clock } = local(instant, timezone);
  return date < slot || (date === slot && clock <= "09:00");
}

export function eventWindow(kind: string, starts: string, now: string, timezone: string) {
  const ms = Date.parse(starts) - Date.parse(now);
  if (ms <= 0) return null;
  if (kind !== "deadline") return ms <= DAY ? "24h" : null;
  const days = (Date.parse(local(starts, timezone).date) - Date.parse(local(now, timezone).date)) / DAY;
  return [1, 3, 7].find(window => days <= window)?.toString() ?? null;
}

/** The instant a local calendar date starts in the time zone: midnight, or the first minute after a gap that skips it. */
export function startOfLocalDay(date: string, timezone: string) {
  const target = Date.parse(date + "T00:00:00.000Z");
  const offset = (at: number) => { const l = local(new Date(at).toISOString(), timezone); return Date.parse(l.date + "T" + l.clock + ":00.000Z") - at; };
  const first = target - offset(target), second = target - offset(first);
  // Across a daylight-saving change the two guesses differ; the earlier one still on the date is the start.
  return new Date([first, second].filter(at => local(new Date(at).toISOString(), timezone).date === date).sort((a, b) => a - b)[0] ?? Math.max(first, second)).toISOString();
}

/** The monthly report slot: the first of the month that holds today's digest slot. */
export const monthSlot = (now: string, timezone: string) => digestDate(now, timezone, false).slice(0, 8) + "01";
