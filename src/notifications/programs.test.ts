import { readdirSync, readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { enqueueProgramUpdate, tick } from "./index";
import type { Notice } from "./mail";

const dbs: Database.Database[] = [];
afterEach(() => { for (const db of dbs.splice(0)) db.close(); });
const created = "2026-11-01T10:00:00.000Z";
const prefs = { timezone: "UTC", frequency: "daily", quietHours: null, ghostAfterDays: null, followUpDays: 14,
  weeklyGoal: null, notifyClosed: true, dailyTopMatches: false, reportFrequency: "off" };
const page = { provider: "program", url: "https://iitk.ac.in/ooa/surge/", name: "SURGE", institute: "IIT Kanpur", country: "IN" };

function setup() {
  const db = new Database(":memory:");
  dbs.push(db);
  for (const file of readdirSync("drizzle").filter(name => name.endsWith(".sql")).sort()) db.exec(readFileSync("drizzle/" + file, "utf8"));
  db.prepare("INSERT INTO workspace(singleton) VALUES(1) ON CONFLICT DO NOTHING").run();
  db.prepare("INSERT INTO sources(id,config_key,config,next_poll_at) VALUES('s','k',?,?)").run(JSON.stringify(page), created);
  db.prepare(`INSERT INTO listings(id,canonical_key,title,company,url,description,first_seen_at,last_seen_at)
    VALUES('l','k','SURGE','IIT Kanpur',?,'',?,?)`).run(page.url, created, created);
  return db;
}
function profile(db: Database.Database, id: string, opportunities: string[], email: string | null = "me@example.com") {
  db.prepare("INSERT INTO profiles(id,settings,created_at) VALUES(?,?,?)")
    .run(id, JSON.stringify({ name: id.toUpperCase(), opportunities, preferences: { ...prefs, email } }), created);
  db.prepare("INSERT INTO matches(profile_id,listing_id,score,reasons,fit,matched_at,sort_at) VALUES(?,'l',60,'[]','{}',?,?)").run(id, created, created);
}
function sender() {
  return vi.fn(async (to: string, key: string, content: Notice) => ({ status: "accepted" as const, recipient: to, messageId: key + content.subject }));
}
const at = (iso: string) => () => new Date(iso);
const sent = (send: ReturnType<typeof sender>) => send.mock.calls.map(([to, , notice]) => ({ to, subject: notice.subject, items: notice.items.map(item => item.label) }));

describe("research program emails", () => {
  it("emails new page text once per address, only to profiles that want research or internships, and never for hidden programs", async () => {
    const db = setup();
    profile(db, "a", ["internship"]);
    profile(db, "b", ["research", "full-time"]);
    profile(db, "c", ["full-time"]);
    profile(db, "d", ["internship"], "other@example.com");
    profile(db, "e", ["internship"], null);
    db.prepare("INSERT INTO hidden_listings(profile_id,listing_id,hidden_at) VALUES('d','l',?)").run(created);
    const now = "2026-12-08T10:00:00.000Z";
    enqueueProgramUpdate(db, "s", "l", now, ["Applications open 1 February 2027", "Last date: 28 February 2027"]);
    const send = sender();
    await tick(db, "w", at(now), send);
    expect(sent(send)).toEqual([{ to: "me@example.com", subject: "Research program update: SURGE", items: [
      "SURGE · IIT Kanpur: new text on the program page. Check it for dates and how to apply.",
      "“Applications open 1 February 2027”", "“Last date: 28 February 2027”"] }]);
    expect(send.mock.calls[0]![2].items[0]!.url).toBe(page.url);
    await tick(db, "w", at("2026-12-08T11:00:00.000Z"), send);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends nothing for a program removed or paused before the email went out", async () => {
    const db = setup();
    profile(db, "a", ["internship"]);
    enqueueProgramUpdate(db, "s", "l", "2026-12-08T10:00:00.000Z", ["Applications open"]);
    db.prepare("UPDATE sources SET enabled=0").run();
    const send = sender();
    await tick(db, "w", at("2026-12-08T10:00:00.000Z"), send);
    expect(send).not.toHaveBeenCalled();
  });

  it("reminds 7 days and 1 day before a deadline, once each, in the profile's time zone", async () => {
    const db = setup();
    profile(db, "a", ["internship"]);
    profile(db, "c", ["full-time"], "c@example.com");
    db.prepare("UPDATE sources SET deadline='2026-12-15'").run();
    const send = sender();
    await tick(db, "w", at("2026-12-07T10:00:00.000Z"), send);
    expect(send).not.toHaveBeenCalled();
    await tick(db, "w", at("2026-12-08T10:00:00.000Z"), send);
    await tick(db, "w", at("2026-12-10T10:00:00.000Z"), send);
    await tick(db, "w", at("2026-12-14T10:00:00.000Z"), send);
    await tick(db, "w", at("2026-12-15T10:00:00.000Z"), send);
    await tick(db, "w", at("2026-12-16T10:00:00.000Z"), send);
    expect(sent(send).map(mail => [mail.to, mail.subject])).toEqual([
      ["me@example.com", "Deadline in 7 days: SURGE"], ["me@example.com", "Deadline tomorrow: SURGE"]]);
    expect(sent(send)[1]!.items).toEqual(["SURGE · IIT Kanpur: applications close tomorrow (2026-12-15)."]);
  });

  it("follows a changed deadline and drops reminders for the old one", async () => {
    const db = setup();
    profile(db, "a", ["internship"]);
    db.prepare("UPDATE sources SET deadline='2026-12-10'").run();
    const send = sender();
    // Queued for the 10th, then the deadline moves before the email is sent: the old reminder is dropped.
    await tick(db, "w", at("2026-12-08T10:00:00.000Z"), () => Promise.reject(new Error("mail down")));
    db.prepare("UPDATE sources SET deadline='2026-12-20'").run();
    await tick(db, "w", at("2026-12-09T10:00:00.000Z"), send);
    expect(send).not.toHaveBeenCalled();
    await tick(db, "w", at("2026-12-13T10:00:00.000Z"), send);
    expect(sent(send).map(mail => mail.subject)).toEqual(["Deadline in 7 days: SURGE"]);
  });

  it("names the day in the profile's time zone, so a deadline today reads today", async () => {
    const db = setup();
    profile(db, "a", ["research"]);
    db.prepare("UPDATE profiles SET settings=json_set(settings,'$.preferences.timezone','Asia/Kolkata')").run();
    db.prepare("UPDATE sources SET deadline='2026-12-15'").run();
    const send = sender();
    // 20:00 UTC on the 14th is already 01:30 on the 15th in India.
    await tick(db, "w", at("2026-12-14T20:00:00.000Z"), send);
    expect(sent(send).map(mail => mail.subject)).toEqual(["Deadline today: SURGE"]);
  });
});
