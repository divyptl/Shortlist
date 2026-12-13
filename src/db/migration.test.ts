import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

it("seeds one empty workspace and enforces timeline and event constraints in SQLite", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(readFileSync(new URL("../../drizzle/0000_initial.sql", import.meta.url), "utf8"));
    expect(db.prepare("SELECT singleton, active_profile_id FROM workspace").all())
      .toEqual([{ singleton: 1, active_profile_id: null }]);
    const now = new Date().toISOString();
    db.prepare("INSERT INTO profiles (id, settings, created_at) VALUES ('p', '{}', ?)").run(now);
    db.prepare(`INSERT INTO listings (id, canonical_key, company, title, description, first_seen_at, last_seen_at)
      VALUES ('l', 'k', 'Example', 'Engineer', '', ?, ?)`).run(now, now);
    db.prepare(`INSERT INTO applications (id, profile_id, listing_id, stage, details, created_at, moved_at)
      VALUES ('a', 'p', 'l', 'Saved', '{}', ?, ?)`).run(now, now);
    const move = db.prepare(`INSERT INTO transitions (id, application_id, "from", "to", actor, at)
      VALUES (?, 'a', ?, ?, ?, ?)`);
    move.run("first", null, "Saved", "user", now);
    expect(() => move.run("bad", "Other", "Applied", "user", now)).toThrow(/valid_transition_from/);
    expect(() => move.run("bad", "Saved", "Other", "user", now)).toThrow(/valid_transition_to/);
    expect(() => move.run("bad", "Saved", "Saved", "user", now)).toThrow(/stage_changed/);
    expect(() => move.run("bad", "Saved", "Applied", "other", now)).toThrow(/valid_actor/);
    expect(() => db.prepare(`INSERT INTO events (id, application_id, title, kind, starts_at)
      VALUES ('e', 'a', 'Call', 'other', ?)`).run(now)).toThrow(/valid_event_kind/);
  } finally {
    db.close();
  }
});
it("adds country defaults to existing workspace data", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(readFileSync(new URL("../../drizzle/0000_initial.sql", import.meta.url), "utf8"));
    db.exec("INSERT INTO profiles VALUES ('old', '{\"name\":\"First\"}', '2025-01-01')");
    db.exec("INSERT INTO listings (id,canonical_key,title,company,description,first_seen_at,last_seen_at) VALUES ('l','key','role','company','','2025-01-01','2025-01-01')");
    db.exec("INSERT INTO matches (profile_id,listing_id,score,reasons,matched_at,sort_at) VALUES ('old','l',50,'[]','2025-01-01','2025-01-01')");
    db.exec(readFileSync(new URL("../../drizzle/0001_listing_country.sql", import.meta.url), "utf8"));
    db.exec(readFileSync(new URL("../../drizzle/0002_reflective_raza.sql", import.meta.url), "utf8"));
    expect(JSON.parse(db.prepare("SELECT settings FROM profiles").get()?.settings as string)).toMatchObject({
      name: "First", countries: [], skills: [], graduationYear: null,
    });
    expect(db.prepare("SELECT country FROM listings").get()?.country).toBeNull();
    expect(db.prepare("SELECT requirements FROM listings").get()?.requirements).toBe("[]");
    expect(db.prepare("SELECT fit FROM matches").get()?.fit).toBe('{"met":[],"missing":[],"total":0}');
  } finally { db.close(); }
});
it("turns automation on for a new workspace and records removed sources once", () => {
  const db = new DatabaseSync(":memory:");
  const journal = JSON.parse(readFileSync(new URL("../../drizzle/meta/_journal.json", import.meta.url), "utf8")) as { entries: Array<{ tag: string }> };
  try {
    for (const { tag } of journal.entries) {
      if (tag === "0006_auto_sources") expect(db.prepare("SELECT singleton FROM workspace").all()).toHaveLength(1);
      for (const step of readFileSync(new URL(`../../drizzle/${tag}.sql`, import.meta.url), "utf8").split("--> statement-breakpoint")) db.exec(step);
    }
    expect(db.prepare("SELECT auto_sources FROM workspace").get()?.auto_sources).toBe(1);
    const remove = db.prepare("INSERT INTO removed_sources (config_key, removed_at) VALUES (?, ?)");
    remove.run("greenhouse:acme:", "2027-01-01T00:00:00.000Z");
    expect(() => remove.run("greenhouse:acme:", "2027-01-02T00:00:00.000Z")).toThrow(/UNIQUE|PRIMARY/);
    expect(() => db.prepare("INSERT INTO removed_sources (config_key) VALUES ('x')").run()).toThrow(/NOT NULL/);
  } finally { db.close(); }
});
it("leaves automation off for a workspace already in use, whose earlier removals were never recorded", () => {
  const journal = JSON.parse(readFileSync(new URL("../../drizzle/meta/_journal.json", import.meta.url), "utf8")) as { entries: Array<{ tag: string }> };
  for (const seed of ["INSERT INTO profiles VALUES ('p', '{}', '2025-01-01')",
    "INSERT INTO sources (id, config_key, config, next_poll_at) VALUES ('s', 'k', '{}', '2025-01-01')"]) {
    const db = new DatabaseSync(":memory:");
    try {
      for (const { tag } of journal.entries) {
        if (tag === "0006_auto_sources") db.exec(seed);
        for (const step of readFileSync(new URL(`../../drizzle/${tag}.sql`, import.meta.url), "utf8").split("--> statement-breakpoint")) db.exec(step);
      }
      expect(db.prepare("SELECT auto_sources FROM workspace").get()?.auto_sources).toBe(0);
    } finally { db.close(); }
  }
});
it("adds hiding, contacts, templates and combined email to a fresh workspace and to one already holding data", () => {
  const journal = JSON.parse(readFileSync(new URL("../../drizzle/meta/_journal.json", import.meta.url), "utf8")) as { entries: Array<{ tag: string }> };
  expect(journal.entries.map(entry => entry.tag)).toContain("0008_round3");
  const now = "2027-01-01T00:00:00.000Z";
  for (const used of [false, true]) {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec("PRAGMA foreign_keys = ON");
      for (const { tag } of journal.entries) {
        if (tag === "0008_round3" && used) {
          db.exec(`INSERT INTO profiles VALUES ('p', '{}', '${now}')`);
          db.exec(`INSERT INTO listings (id,canonical_key,title,company,description,first_seen_at,last_seen_at) VALUES ('l','k','Engineer','Acme','','${now}','${now}')`);
          db.exec(`INSERT INTO applications (id,profile_id,listing_id,stage,details,created_at,moved_at) VALUES ('a','p','l','Saved','{}','${now}','${now}')`);
          db.exec("UPDATE workspace SET active_profile_id = 'p', scoring_version = 3");
        }
        for (const step of readFileSync(new URL(`../../drizzle/${tag}.sql`, import.meta.url), "utf8").split("--> statement-breakpoint")) db.exec(step);
      }
      expect(db.prepare("SELECT combine_emails, active_profile_id, scoring_version FROM workspace").all())
        .toEqual([used ? { combine_emails: 1, active_profile_id: "p", scoring_version: 3 } : { combine_emails: 1, active_profile_id: null, scoring_version: null }]);
      if (!used) {
        db.exec(`INSERT INTO profiles VALUES ('p', '{}', '${now}')`);
        db.exec(`INSERT INTO listings (id,canonical_key,title,company,description,first_seen_at,last_seen_at) VALUES ('l','k','Engineer','Acme','','${now}','${now}')`);
      } else expect(db.prepare("SELECT stage FROM applications").get()?.stage).toBe("Saved");

      const hide = db.prepare("INSERT INTO hidden_listings (profile_id, listing_id, hidden_at) VALUES (?, ?, ?)");
      hide.run("p", "l", now);
      expect(() => hide.run("p", "l", now)).toThrow(/UNIQUE|PRIMARY/);
      expect(() => hide.run("p", "missing", now)).toThrow(/FOREIGN KEY/);
      const hideCompany = db.prepare("INSERT INTO hidden_companies (profile_id, company_key, company, hidden_at) VALUES (?, ?, ?, ?)");
      hideCompany.run("p", "acme", "Acme Inc.", now);
      expect(() => hideCompany.run("p", "acme", "ACME", now)).toThrow(/UNIQUE|PRIMARY/);
      expect(() => hideCompany.run("nobody", "acme", "Acme", now)).toThrow(/FOREIGN KEY/);
      expect(() => db.prepare("INSERT INTO hidden_companies (profile_id, company_key, company) VALUES ('p', 'other', 'Other')").run()).toThrow(/NOT NULL/);

      const contact = db.prepare(`INSERT INTO contacts (id, name, company, company_key, source, created_at) VALUES (?, ?, ?, ?, ?, '${now}')`);
      contact.run("c1", "Ada", "Acme", "acme", "linkedin");
      contact.run("c2", "Ada", "Acme Cloud", "acme cloud", "manual");
      expect(() => contact.run("c3", "Ada", "ACME Inc", "acme", "manual")).toThrow(/UNIQUE/);
      expect(() => contact.run("c4", "Grace", "Acme", "acme", "email")).toThrow(/valid_contact_source/);
      expect(db.prepare("SELECT position, url, email, connected_on FROM contacts WHERE id = 'c1'").get())
        .toEqual({ position: null, url: null, email: null, connected_on: null });

      const template = db.prepare(`INSERT INTO message_templates (id, name, channel, subject, body, created_at, updated_at) VALUES (?, 'Referral', ?, NULL, 'Hi', '${now}', '${now}')`);
      template.run("t1", "linkedin");
      template.run("t2", "email");
      expect(() => template.run("t3", "sms")).toThrow(/valid_template_channel/);

      if (used) db.exec("DELETE FROM applications");
      db.exec("DELETE FROM listings");
      expect(db.prepare("SELECT count(*) AS n FROM hidden_listings").get()).toEqual({ n: 0 });
      db.exec("UPDATE workspace SET active_profile_id = NULL");
      db.exec("DELETE FROM profiles");
      expect(db.prepare("SELECT count(*) AS n FROM hidden_companies").get()).toEqual({ n: 0 });
      expect(db.prepare("SELECT count(*) AS n FROM contacts").get()).toEqual({ n: 2 });
    } finally { db.close(); }
  }
});

it("tracks failing sources: existing failures count from their latest attempt, removal reasons and the setting default on", () => {
  const journal = JSON.parse(readFileSync(new URL("../../drizzle/meta/_journal.json", import.meta.url), "utf8")) as { entries: Array<{ tag: string }> };
  expect(journal.entries.map(entry => entry.tag)).toContain("0009_source_health");
  const db = new DatabaseSync(":memory:");
  try {
    for (const { tag } of journal.entries) {
      if (tag === "0009_source_health") {
        const add = db.prepare("INSERT INTO sources (id, config_key, config, next_poll_at, last_attempt_at, consecutive_failures) VALUES (?, ?, '{}', '2027-01-01T00:00:00.000Z', ?, ?)");
        add.run("failing", "a", "2027-01-02T00:00:00.000Z", 4);
        add.run("healthy", "b", "2027-01-02T00:00:00.000Z", 0);
        add.run("never-tried", "c", null, 2);
        db.exec("INSERT INTO removed_sources (config_key, removed_at) VALUES ('old', '2027-01-01T00:00:00.000Z')");
      }
      for (const step of readFileSync(new URL(`../../drizzle/${tag}.sql`, import.meta.url), "utf8").split("--> statement-breakpoint")) db.exec(step);
    }
    expect(db.prepare("SELECT id, failing_since FROM sources ORDER BY id").all()).toEqual([
      { id: "failing", failing_since: "2027-01-02T00:00:00.000Z" }, { id: "healthy", failing_since: null }, { id: "never-tried", failing_since: null }]);
    expect(db.prepare("SELECT reason FROM removed_sources").get()).toEqual({ reason: null });
    expect(db.prepare("SELECT prune_failing FROM workspace").get()).toEqual({ prune_failing: 1 });
  } finally { db.close(); }
});

it("adds program deadlines and noticed changes as empty columns, keeping every source", () => {
  const journal = JSON.parse(readFileSync(new URL("../../drizzle/meta/_journal.json", import.meta.url), "utf8")) as { entries: Array<{ tag: string }> };
  expect(journal.entries.at(-1)?.tag).toBe("0010_programs");
  const db = new DatabaseSync(":memory:");
  try {
    for (const { tag } of journal.entries) {
      if (tag === "0010_programs") db.exec("INSERT INTO sources (id, config_key, config, next_poll_at) VALUES ('s', 'k', '{}', '2027-01-01T00:00:00.000Z')");
      for (const step of readFileSync(new URL(`../../drizzle/${tag}.sql`, import.meta.url), "utf8").split("--> statement-breakpoint")) db.exec(step);
    }
    expect(db.prepare("SELECT id, deadline, program_changes FROM sources").all()).toEqual([{ id: "s", deadline: null, program_changes: null }]);
  } finally { db.close(); }
});
