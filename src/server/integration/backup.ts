import { isDeepStrictEqual } from "node:util";
import type { z } from "zod";
import { Backup, ImportPreview } from "../../contracts/types";
import { getDb, orm } from "../../db/client";
import * as t from "../../db/schema";
import { canonicalKey } from "../../sources";
import { getWorkspace, listProfiles, listSources, selectProfile, sourceKey } from "../data/profiles";
import { unpackListing } from "../data/listings";
import { rebuildProfileMatches } from "../data/matching";
import { companyKey } from "../../shared/company-key";

export type BackupData = z.infer<typeof Backup>;
type Later = "contacts" | "templates" | "hiddenListings" | "hiddenCompanies";
/** A backup as merged. Collections added after format 1 may be absent, as in a CSV import; absent means none. */
export type Portable = Omit<BackupData, Later> & Partial<Pick<BackupData, Later>>;
export type Preview = z.infer<typeof ImportPreview>;
export function snapshot(): BackupData {
  const db = orm();
  return {
    formatVersion: 1, ...getWorkspace(), profiles: listProfiles(),
    sources: listSources().map(({ id, config, enabled }) => ({ id, config, enabled })),
    listings: db.select().from(t.listings).all().map(unpackListing),
    applications: db.select().from(t.applications).all(),
    transitions: db.select().from(t.transitions).orderBy(t.transitions.at).all(),
    events: db.select().from(t.events).all(), origins: db.select().from(t.origins).all(),
    contacts: db.select({ id: t.contacts.id, name: t.contacts.name, company: t.contacts.company, position: t.contacts.position, url: t.contacts.url,
      email: t.contacts.email, connectedOn: t.contacts.connectedOn, source: t.contacts.source, createdAt: t.contacts.createdAt })
      .from(t.contacts).orderBy(t.contacts.createdAt, t.contacts.id).all(),
    templates: db.select().from(t.messageTemplates).orderBy(t.messageTemplates.createdAt, t.messageTemplates.id).all(),
    hiddenListings: db.select().from(t.hiddenListings).all(), hiddenCompanies: db.select().from(t.hiddenCompanies).all(),
  };
}

export function emptyPreview(format: Preview["format"]): Preview {
  return { format, toInsert: 0, unchanged: 0, issueCount: 0, issues: [] };
}
export function issue(report: Preview, collection: string, row: number | null, message: string) {
  report.issueCount++;
  if (report.issues.length < 100) report.issues.push({ collection, row, message });
}

class Rollback extends Error {}
/** Preview exercises the same constraints and write order as apply, inside a rolled-back transaction. */
export function mergeBackup(incoming: Portable, report: Preview, apply: boolean) {
  const db = orm();
  const now = new Date().toISOString();
  try {
    getDb().transaction(() => {
      const current = snapshot();
      function merge<T>(table: string, incomingRows: T[], stored: T[], key: (row: T) => string, insert: (row: T) => void) {
        const known = new Map(stored.map(row => [key(row), row]));
        const seen = new Set<string>();
        incomingRows.forEach((row, index) => {
          const id = key(row);
          if (seen.has(id)) { issue(report, table, index + 1, "Duplicate identifier in import."); return; }
          seen.add(id);
          const existing = known.get(id);
          if (existing) {
            if (isDeepStrictEqual(existing, row)) report.unchanged++;
            else issue(report, table, index + 1, "Existing record with this identifier differs.");
            return;
          }
          try { insert(row); report.toInsert++; }
          catch (err) {
            if (!(err instanceof Error) || !("code" in err) || !String(err.code).includes("CONSTRAINT")) throw err;
            issue(report, table, index + 1, "Missing reference or conflicting record.");
          }
        });
      }
      const id = (r: { id: string }) => r.id;
      merge("profiles", incoming.profiles, current.profiles, id, ({ id, createdAt, ...settings }) =>
        db.insert(t.profiles).values({ id, createdAt, settings }).run());
      merge("sources", incoming.sources, current.sources, id, row => db.insert(t.sources)
        .values({ ...row, nextPollAt: now, configKey: sourceKey(row.config) }).run());
      merge("listings", incoming.listings, current.listings, id, row => db.insert(t.listings)
        .values({ ...row, canonicalKey: canonicalKey(row) }).run());
      merge("origins", incoming.origins, current.origins, r => JSON.stringify([r.sourceId, r.externalId]),
        row => db.insert(t.origins).values(row).run());
      merge("applications", incoming.applications, current.applications, id, row => db.insert(t.applications).values(row).run());
      merge("transitions", incoming.transitions, current.transitions, id, row => db.insert(t.transitions).values(row).run());
      merge("events", incoming.events, current.events, id, row => db.insert(t.events).values(row).run());
      // The same person already in the address book under another id is kept as it is, as a repeated LinkedIn import would.
      const people = new Map(current.contacts.map(c => [JSON.stringify([c.name, companyKey(c.company)]), c.id]));
      const contacts = (incoming.contacts ?? []).filter(c => {
        const known = people.get(JSON.stringify([c.name, companyKey(c.company)]));
        if (known === undefined || known === c.id) return true;
        report.unchanged++;
        return false;
      });
      merge("contacts", contacts, current.contacts, id, row => db.insert(t.contacts).values({ ...row, companyKey: companyKey(row.company) }).run());
      merge("templates", incoming.templates ?? [], current.templates, id, row => db.insert(t.messageTemplates).values(row).run());
      merge("hiddenListings", incoming.hiddenListings ?? [], current.hiddenListings, r => JSON.stringify([r.profileId, r.listingId]),
        row => db.insert(t.hiddenListings).values(row).run());
      // Keys are recomputed so a backup from a release with other key rules still hides the same companies.
      merge("hiddenCompanies", (incoming.hiddenCompanies ?? []).map(r => ({ ...r, companyKey: companyKey(r.company) })), current.hiddenCompanies,
        r => JSON.stringify([r.profileId, r.companyKey]), row => db.insert(t.hiddenCompanies).values(row).run());

      const affected = new Set([...incoming.applications.map(r => r.id), ...incoming.transitions.map(r => r.applicationId)]);
      const history = getDb().prepare('SELECT "from", "to", at FROM transitions WHERE application_id = ? ORDER BY at, rowid');
      const application = getDb().prepare("SELECT stage, created_at, moved_at FROM applications WHERE id = ?");
      for (const applicationId of affected) {
        const app = application.get(applicationId) as { stage: string; created_at: string; moved_at: string } | undefined;
        if (!app) continue;
        const moves = history.all(applicationId) as { from: string | null; to: string; at: string }[];
        let previous: string | null = null;
        const continuous = moves.every(move => {
          const follows = move.from === previous;
          previous = move.to;
          return follows;
        });
        if (!continuous || moves[0]?.at !== app.created_at || moves.at(-1)?.at !== app.moved_at || previous !== app.stage) {
          issue(report, "transitions", null, "History does not match application " + applicationId + ".");
        }
      }
      if (incoming.activeProfileId && !getDb().prepare("SELECT 1 FROM profiles WHERE id = ?").get(incoming.activeProfileId)) {
        issue(report, "profiles", null, "Active profile is missing.");
      }
      if (!apply || report.issueCount) throw new Rollback();
      if (incoming.activeProfileId && !current.activeProfileId) selectProfile(incoming.activeProfileId);
      if (report.toInsert) for (const p of listProfiles()) rebuildProfileMatches(p.id);
    }).immediate();
  } catch (err) {
    if (!(err instanceof Rollback)) throw err;
  }
  return report;
}
