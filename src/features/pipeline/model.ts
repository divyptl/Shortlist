import { Bookmark, Send, ClipboardList, MessagesSquare, FileBadge, CircleCheck, CircleX, TimerOff, Undo2 } from "lucide-react";
import { z } from "zod";
import { ApplicationDetail, ListingView, Stage } from "../../contracts/types";

export type Row = z.infer<typeof ApplicationDetail>;
export type MatchRow = z.infer<typeof ListingView>;
export type StageName = z.infer<typeof Stage>;
export const stageIcons = { Saved: Bookmark, Applied: Send, "Online Assessment": ClipboardList, Interviewing: MessagesSquare,
  Offer: FileBadge, Accepted: CircleCheck, Rejected: CircleX, Ghosted: TimerOff, Withdrawn: Undo2 };
export const FilterSchema = z.object({ text: z.string(), company: z.string(), stage: z.union([Stage, z.literal("all")]),
  deadline: z.enum(["all", "7", "30"]) });
export type Filters = z.infer<typeof FilterSchema>;
export const emptyFilters: Filters = { text: "", company: "", stage: "all", deadline: "all" };
export const SavedFilters = z.array(z.object({ name: z.string(), filters: FilterSchema }));
export type Saved = z.infer<typeof SavedFilters>;
export type SortKey = "company" | "role" | "stage" | "movement" | "event";
export const stageOptions = Stage.options.map(value => ({ value, label: value }));

export function visibleRows(rows: Row[], filters: Filters, now: number) {
  const text = filters.text.trim().toLowerCase();
  const company = filters.company.trim().toLowerCase();
  return rows.filter(row => {
    if (filters.stage !== "all" && row.application.stage !== filters.stage) return false;
    if (!row.listing.company.toLowerCase().includes(company)) return false;
    if (text && ![row.listing.title, row.listing.company, row.listing.location, row.application.details.notes]
      .some(value => value?.toLowerCase().includes(text))) return false;
    return filters.deadline === "all" || row.events.some(event => event.kind === "deadline"
      && Date.parse(event.startsAt) >= now && Date.parse(event.startsAt) <= now + Number(filters.deadline) * 86_400_000);
  });
}

export const nextEvent = (row: Row, now: number) => row.events.find(event => Date.parse(event.startsAt) >= now);

export function sortedRows(rows: Row[], key: SortKey, ascending: boolean, now: number) {
  const value = (row: Row) => ({ company: row.listing.company, role: row.listing.title,
    stage: String(Stage.options.indexOf(row.application.stage)), movement: row.application.movedAt,
    event: nextEvent(row, now)?.startsAt ?? "" })[key];
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    if (!x || !y) return Number(!x) - Number(!y);
    return (ascending ? 1 : -1) * x.localeCompare(y) || a.application.id.localeCompare(b.application.id);
  });
}

export function readLocal(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function writeLocal(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* The view remains available in memory. */ }
}

export function shortDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(value));
}
export const errorMessage = (error: unknown) => error instanceof Error ? error.message : "Try again.";
