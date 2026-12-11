import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { z } from "zod";
import { Application, CalendarEvent, Id, Listing, Opportunity, Profile, Stage } from "../../contracts/types";
import { defaultPreferences } from "../../shared/preferences";
import { canonicalKey } from "../../sources";
import { issue, type Portable, type Preview } from "./backup";

const columns = ["id", "profile", "company", "title", "stage", "url", "notes", "resume", "amount", "currency", "period", "deadline"] as const;
type Column = typeof columns[number];
type Row = Record<Column, string>;
const dangerous = /^(?:'|\s*[=+@-]|[\t\r\n])/;
const protect = (s: string) => dangerous.test(s) ? "'" + s : s;
const restore = (s: string) => s.startsWith("'") && dangerous.test(s.slice(1)) ? s.slice(1) : s;
const uuidFor = (...parts: string[]) => {
  const hex = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16), "8" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
};

function indexes(data: Portable) {
  const deadlines = new Map<string, string>();
  for (const event of data.events) {
    if (event.kind === "deadline" && event.startsAt < (deadlines.get(event.applicationId) ?? "~")) {
      deadlines.set(event.applicationId, event.startsAt);
    }
  }
  return { deadlines, profiles: new Map(data.profiles.map(p => [p.id, p.name])),
    listings: new Map(data.listings.map(l => [l.id, l])) };
}

function rowFor(app: z.infer<typeof Application>, ix: ReturnType<typeof indexes>): Row {
  const listing = ix.listings.get(app.listingId)!;
  const pay = app.details.pay ?? listing.pay;
  return { id: app.id, profile: ix.profiles.get(app.profileId)!, company: listing.company,
    title: listing.title, stage: app.stage, url: listing.url ?? "", notes: app.details.notes,
    resume: app.details.resumeVersion ?? "", amount: pay ? String(pay.amount) : "", currency: pay?.currency ?? "",
    period: pay?.period ?? "", deadline: ix.deadlines.get(app.id) ?? "" };
}

export function exportCsv(data: Portable) {
  const ix = indexes(data);
  return stringify([columns, ...data.applications.map(app => {
    const row = rowFor(app, ix);
    return columns.map(k => protect(row[k]));
  })]);
}

export function readCsv(input: string, current: Portable, report: Preview): Portable {
  const rows: string[][] = parse(input, { bom: true, skip_empty_lines: true, max_record_size: 500000 });
  const headers = rows.shift() ?? [];
  const unknown = headers.filter(k => !columns.includes(k as Column));
  const required = ["profile", "company", "title", "stage"];
  if (unknown.length || new Set(headers).size !== headers.length || required.some(k => !headers.includes(k))) {
    throw new Error("Invalid CSV header.");
  }
  if (rows.length > 25000) throw new Error("CSV exceeds 25,000 applications.");
  const incoming: Portable = { formatVersion: 1, activeProfileId: null, profiles: [], listings: [],
    applications: [], transitions: [], events: [], origins: [], sources: [] };
  const ix = indexes(current);
  const knownApps = new Map(current.applications.map(app => [app.id, app]));
  const knownListings = new Map(current.listings.filter(l => l.url).map(l => [canonicalKey(l), l]));
  const names = new Map<string, string[]>();
  for (const profile of current.profiles) names.set(profile.name, [...(names.get(profile.name) ?? []), profile.id]);
  const now = new Date().toISOString();
  const seen = new Set<string>();
  rows.forEach((cells, i) => {
    try {
      const row = Object.fromEntries(columns.map(k => [k, restore(cells[headers.indexOf(k)] ?? "")])) as Row;
      if (!row.profile.trim() || !row.company.trim() || !row.title.trim()) throw new Error("Supply profile, company and title.");
      const stage = Stage.parse(row.stage);
      const appId = row.id ? Id.parse(row.id) : uuidFor("application", row.profile, row.url, row.company, row.title);
      if (seen.has(appId)) throw new Error("Duplicate application in CSV.");
      seen.add(appId);
      const stored = knownApps.get(appId);
      if (stored) {
        const old = rowFor(stored, ix);
        if (headers.some(k => k !== "id" && row[k as Column] !== old[k as Column])) throw new Error("Existing application differs.");
        report.unchanged++;
        return;
      }
      const ids = names.get(row.profile) ?? [];
      if (ids.length > 1) throw new Error("Profile name is ambiguous. Use JSON to preserve profile IDs.");
      const profileId = ids[0] ?? uuidFor("profile", row.profile);
      if (!ids.length) {
        incoming.profiles.push(Profile.parse({ id: profileId, name: row.profile, createdAt: now,
          opportunities: Opportunity.options, roles: [], keywords: [], locations: [], remoteOnly: false, experience: [],
          companies: [], minimumPay: null, preferences: defaultPreferences("UTC") }));
        names.set(row.profile, [profileId]);
      }
      incoming.activeProfileId ??= profileId;
      const key = row.url ? canonicalKey({ url: row.url }) : appId;
      const known = knownListings.get(key);
      const listing = known ?? Listing.parse({ id: uuidFor("listing", key), title: row.title, company: row.company,
        location: null, remote: null, opportunity: null, experience: null, description: "", url: row.url || null,
        pay: null, postedAt: null, firstSeenAt: now, lastSeenAt: now, closedAt: null });
      if (!known) { incoming.listings.push(listing); knownListings.set(key, listing); }
      else if (listing.title !== row.title || listing.company !== row.company) throw new Error("Listing URL belongs to a different role or company.");
      const hasPay = Boolean(row.amount || row.currency || row.period);
      if (hasPay && !row.amount.trim()) throw new Error("Compensation requires an amount.");
      incoming.applications.push(Application.parse({ id: appId, listingId: listing.id, profileId,
        stage, createdAt: now, movedAt: now, version: 0, details: { notes: row.notes, contacts: [], links: [],
          resumeVersion: row.resume || null, pay: hasPay ? { amount: Number(row.amount), currency: row.currency, period: row.period } : null } }));
      incoming.transitions.push({ id: uuidFor("creation", appId), applicationId: appId, from: null, to: stage, actor: "import", at: now });
      if (row.deadline) incoming.events.push(CalendarEvent.parse({ id: uuidFor("deadline", appId),
        applicationId: appId, kind: "deadline", title: "Application deadline", startsAt: row.deadline, endsAt: null }));
    } catch (error) {
      const message = error instanceof z.ZodError ? error.issues.map(v => v.path.join(".") + " " + v.message).join(", ")
        : error instanceof Error ? error.message : "Invalid record.";
      issue(report, "applications", i + 2, message);
    }
  });
  return incoming;
}
