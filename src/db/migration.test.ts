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
