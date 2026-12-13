import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { getDb, orm } from "../../db/client";
import { contacts } from "../../db/schema";
import type { Contact, ContactImportResult, ContactInput, ContactMatch } from "../../contracts/types";
import { companiesMatch, companyKey } from "../../shared/company-key";
import { parseConnections, CsvRejected, type ImportIssue } from "../../shared/linkedin-csv";
import { DataError, required } from "./errors";

type ContactData = z.infer<typeof Contact>;
type Row = typeof contacts.$inferSelect;
const MAX_MATCHES = 200;

const unpack = ({ companyKey: _key, createdAt: _created, ...contact }: Row): ContactData => { void _key; void _created; return contact; };

/**
 * People you know at a company, exact matches first. A prefix match is one whose company extends the other by whole
 * words ("Google" and "Google Cloud"), so it is only a possibility.
 */
export function contactsAt(company: string): Array<z.infer<typeof ContactMatch>> {
  const key = companyKey(company);
  if (!key) return [];
  const words = key.split(" ");
  // Keys this one extends ("google" for "google cloud"), and keys that extend it.
  const shorter = words.slice(1).map((_, i) => words.slice(0, i + 1).join(" "));
  const rows = orm().select().from(contacts).where(or(eq(contacts.companyKey, key),
    sql`substr(${contacts.companyKey}, 1, length(${key}) + 1) = ${key + " "}`,
    shorter.length ? inArray(contacts.companyKey, shorter) : undefined)).all();
  return rows.flatMap(row => {
    const match = companiesMatch(key, row.companyKey);
    return match === "none" ? [] : [{ ...unpack(row), match }];
  }).sort((a, b) => (a.match === b.match ? 0 : a.match === "exact" ? -1 : 1) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .slice(0, MAX_MATCHES);
}

/** The address book for Settings, searched by name, company or position; `offset` skips earlier pages of the same order. */
export function searchContacts(query: string, limit: number, offset = 0) {
  const q = query.trim().toLowerCase();
  const where = q ? or(sql`instr(lower(${contacts.name}), ${q}) > 0`, sql`instr(lower(${contacts.company}), ${q}) > 0`,
    sql`instr(lower(coalesce(${contacts.position}, '')), ${q}) > 0`) : undefined;
  const total = orm().select({ n: sql<number>`count(*)` }).from(contacts).where(where).get()?.n ?? 0;
  const linkedin = orm().select({ n: sql<number>`count(*)` }).from(contacts).where(eq(contacts.source, "linkedin")).get()?.n ?? 0;
  const rows = orm().select().from(contacts).where(where).orderBy(sql`lower(${contacts.name})`, asc(contacts.company), asc(contacts.id)).limit(limit).offset(offset).all();
  return { contacts: rows.map(unpack), total, linkedin };
}

export function addContact(input: z.infer<typeof ContactInput>): ContactData {
  const row = orm().insert(contacts).values({ ...input, id: randomUUID(), companyKey: companyKey(input.company), source: "manual",
    createdAt: new Date().toISOString() }).onConflictDoNothing().returning().get();
  if (!row) throw new DataError("conflict", `${input.name} at ${input.company} is already in your contacts.`);
  return unpack(row);
}

export function deleteContact(id: string) {
  required(orm().delete(contacts).where(eq(contacts.id, id)).returning({ id: contacts.id }).get(), "Contact");
}

/** Removes every contact that came from a LinkedIn import. People added by hand stay. */
export function removeImported() {
  return orm().delete(contacts).where(eq(contacts.source, "linkedin")).run().changes;
}

const fields = ["position", "url", "email", "connectedOn"] as const;

/**
 * Adds or refreshes contacts from LinkedIn's Connections.csv, matched on name and company key, or failing that on the
 * LinkedIn profile link, so someone who changed jobs moves to the new company instead of appearing twice. A refresh fills
 * in position, profile link, email and connection date, but never blanks a value the export leaves out. People you added
 * by hand keep their "manual" source, so removing imported contacts never takes them. Skipped counts rows not written:
 * unchanged ones and ones with an issue. A preview reads the same way and writes nothing.
 */
export function importConnections(csv: string, preview: boolean): z.infer<typeof ContactImportResult> {
  let parsed;
  try { parsed = parseConnections(csv); }
  catch (error) { if (error instanceof CsvRejected) throw new DataError("invalid_input", error.message); throw error; }
  const issues: ImportIssue[] = [...parsed.issues];
  let skipped = parsed.skipped;
  type Entry = (typeof parsed.rows)[number];
  const repeated = (earlier: Entry, entry: Entry) => {
    skipped++;
    if (issues.length < 100) issues.push({ row: earlier.row, message: `${earlier.input.name} at ${earlier.input.company} is listed again on row ${entry.row}; that row was used.`.slice(0, 500) });
  };
  const byPerson = new Map<string, Entry>();
  for (const entry of parsed.rows) {
    const key = JSON.stringify([entry.input.name, companyKey(entry.input.company)]);
    const earlier = byPerson.get(key);
    if (earlier) repeated(earlier, entry);
    byPerson.set(key, entry);
  }
  // One profile link is one person, so a link listed twice keeps only its last row too.
  const byUrl = new Map<string, Entry>(), unique: Entry[] = [];
  for (const entry of byPerson.values()) {
    if (entry.input.url === null) { unique.push(entry); continue; }
    const earlier = byUrl.get(entry.input.url);
    if (earlier) repeated(earlier, entry);
    byUrl.set(entry.input.url, entry);
  }
  unique.push(...byUrl.values());
  return getDb().transaction(() => {
    let added = 0, updated = 0;
    const now = new Date().toISOString();
    for (const { input } of unique) {
      const key = companyKey(input.company);
      const same = orm().select().from(contacts).where(and(eq(contacts.name, input.name), eq(contacts.companyKey, key))).get();
      // Other rows with this profile link are the same person under an older company or name: they changed jobs.
      const linked = input.url === null ? [] : orm().select().from(contacts).where(eq(contacts.url, input.url))
        .orderBy(asc(contacts.createdAt), asc(contacts.id)).all().filter(row => row.id !== same?.id);
      const existing = same ?? linked[0];
      if (!existing) {
        added++;
        if (!preview) orm().insert(contacts).values({ ...input, id: randomUUID(), companyKey: key, source: "linkedin", createdAt: now }).run();
        continue;
      }
      const changes: Partial<Row> = Object.fromEntries(fields.flatMap(field => input[field] !== null && input[field] !== existing[field] ? [[field, input[field]]] : []));
      // Moved: the row takes the new name and company. A hand-added row keeps its "manual" source.
      if (!same) Object.assign(changes, { name: input.name, company: input.company, companyKey: key });
      // Imported copies left at an older company are out of date. Hand-added ones stay.
      const stale = linked.filter(row => row.id !== existing.id && row.source === "linkedin").map(row => row.id);
      if (!Object.keys(changes).length && !stale.length) { skipped++; continue; }
      updated++;
      if (preview) continue;
      if (stale.length) orm().delete(contacts).where(inArray(contacts.id, stale)).run();
      if (Object.keys(changes).length) orm().update(contacts).set(changes).where(eq(contacts.id, existing.id)).run();
    }
    return { added, updated, skipped, issues: issues.slice(0, 100) };
  }).immediate();
}
