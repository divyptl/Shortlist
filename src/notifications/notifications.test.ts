import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { enqueueListingMatch, renderCalendar, sendTestEmail, tick } from "./index";
import { renderMail, type Notice } from "./mail";
import { digestDate, eventWindow, nextPermitted, type Prefs } from "./time";

const dbs: Database.Database[] = [];
const now = "2026-12-07T09:00:00.000Z";
const old = "2026-11-01T10:00:00.000Z";
const defaults: Prefs = { email: "jobs@example.com", timezone: "UTC", frequency: "instant", quietHours: null, ghostAfterDays: 30, followUpDays: 14 };

function setup(changes: Partial<Prefs> = {}) {
  const db = new Database(":memory:");
  dbs.push(db);
  db.exec(readFileSync("drizzle/0000_initial.sql", "utf8"));
  db.prepare("INSERT INTO profiles(id,settings,created_at) VALUES('p',?,?)").run(JSON.stringify({ preferences: { ...defaults, ...changes } }), old);
  db.prepare(`INSERT INTO listings(id,canonical_key,title,company,description,first_seen_at,last_seen_at)
    VALUES('l','example','Engineer','Shortlist','',?,?)`).run(old, old);
  db.prepare("INSERT INTO matches(profile_id,listing_id,score,reasons,matched_at,sort_at) VALUES('p','l',80,'[]',?,?)").run(now, now);
  return db;
}

function addApp(db: Database.Database) {
  db.prepare("INSERT INTO applications(id,profile_id,listing_id,stage,details,created_at,moved_at) VALUES('a','p','l','Applied','{}',?,?)").run(old, old);
}
function addEvent(db: Database.Database, starts: string, kind = "interview") {
  db.prepare("INSERT INTO events(id,application_id,kind,title,starts_at) VALUES('e','a',?,'Private notes',?)").run(kind, starts);
}
function sender() {
  return vi.fn(async (to: string, key: string, content: Notice) => ({
    status: "accepted" as const, transport: "smtp" as const, recipient: to, messageId: key + content.subject, acceptedAt: now }));
}
afterEach(() => { for (const db of dbs.splice(0)) db.close(); });

describe("scheduler", () => {
  it("combines Monday discovery and summary, and prevents duplicate sends by competing workers", async () => {
    const db = setup({ frequency: "weekly" }), send = sender();
    enqueueListingMatch(db, "p", "l", now);
    enqueueListingMatch(db, "p", "l", now);
    const clock = () => new Date(now);
    await Promise.all([tick(db, "one", clock, send), tick(db, "two", clock, send)]);
    await tick(db, "one", clock, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![2].items).toEqual([
      { label: "0 new applications · 0 responses · 0 upcoming events" }, { label: "Engineer at Shortlist (80% match)", url: null }]);
  });
  it("ghosts once and preserves applications with upcoming interviews", async () => {
    const db = setup({ email: null }); addApp(db); addEvent(db, "2026-12-08T02:00:00.000Z");
    await tick(db, "one", () => new Date(now), sender());
    expect(db.prepare("SELECT stage FROM applications").get()).toEqual({ stage: "Applied" });
    db.exec("DELETE FROM events");
    await tick(db, "one", () => new Date(now), sender());
    await tick(db, "one", () => new Date(now), sender());
    expect(db.prepare("SELECT stage,version FROM applications").get()).toEqual({ stage: "Ghosted", version: 1 });
    expect(db.prepare('SELECT "from","to",actor FROM transitions').all()).toEqual([{ from: "Applied", to: "Ghosted", actor: "scheduler" }]);
  });
  it("collapses missed deadlines and cancels a retry after rescheduling", async () => {
    const db = setup({ ghostAfterDays: null }), send = sender(); addApp(db);
    addEvent(db, "2026-12-09T00:00:00.000Z", "deadline");
    send.mockImplementation(async (_to, _key, content) => { if (content.subject.includes("deadline")) throw Error(); return { status: "accepted", transport: "smtp", recipient: _to, messageId: _key, acceptedAt: now }; });
    await tick(db, "one", () => new Date(now), send);
    expect(db.prepare("SELECT json_extract(payload,'$.window') w, attempts FROM deliveries WHERE kind='event'").all()).toEqual([{ w: "3", attempts: 1 }]);
    db.prepare("UPDATE events SET starts_at=?").run("2026-12-20T00:00:00.000Z");
    await tick(db, "one", () => new Date(Date.parse(now) + 120_000), send);
    expect(send.mock.calls.filter(c => c[2].subject.includes("deadline"))).toHaveLength(1);
  });
  it("retains its message key across retry and uses the edited recipient", async () => {
    const db = setup(), send = sender(); enqueueListingMatch(db, "p", "l", now);
    send.mockRejectedValueOnce(new Error("provider unavailable"));
    await tick(db, "one", () => new Date(now), send);
    db.prepare("UPDATE profiles SET settings=json_set(settings,'$.preferences.email','updated@example.com')").run();
    await tick(db, "one", () => new Date(Date.parse(now) + 60_000), send);
    expect(send.mock.calls.at(-1)?.slice(0, 2)).toEqual(["updated@example.com", send.mock.calls[0]![1]]);
  });
});

it("uses local calendar days and crosses daylight-saving gaps during quiet hours", () => {
  const timezone = "America/New_York";
  expect(nextPermitted(Date.parse("2026-03-08T06:50:00Z"), { ...defaults, timezone, quietHours: { start: "22:00", end: "02:30" } })).toBe("2026-03-08T07:00:00.000Z");
  expect(digestDate("2026-03-09T12:59:00Z", timezone, true)).toBe("2026-03-02");
  expect(eventWindow("deadline", "2026-03-10T03:00:00Z", "2026-03-08T05:05:00Z", timezone)).toBe("1");
});
it("escapes mail and folds UTF-8 calendar lines without revealing private event titles", () => {
  const mail = renderMail({ subject: "<match>", items: [{ label: "<role>", url: "javascript:alert(1)" }] });
  expect(mail.html).toContain("&lt;role&gt;"); expect(mail.html).not.toContain("javascript");
  const db = setup(); addApp(db); addEvent(db, now);
  db.prepare("UPDATE listings SET title=?").run("???".repeat(25) + ",\nEnd");
  const feed = renderCalendar(db);
  expect(feed).toContain("UID:e@shortlist.local"); expect(feed).not.toContain("Private notes");
  expect(feed.replace(/\r\n /g, "")).toContain("\\,\\nEnd");
  expect(feed.split("\r\n").every(line => Buffer.byteLength(line) <= 75)).toBe(true);
});



it("reports Resend acceptance for the configured recipient and redacts rejection details", async () => {
  const db = setup();
  vi.stubEnv("MAIL_TRANSPORT", "resend");
  vi.stubEnv("MAIL_FROM", "shortlist@example.com");
  vi.stubEnv("RESEND_API_KEY", "example-private-token");
  const provider = vi.fn().mockResolvedValueOnce(Response.json({ id: "provider-id" }))
    .mockResolvedValueOnce(new Response("private provider diagnostics", { status: 403 }));
  vi.stubGlobal("fetch", provider);
  try {
    await expect(sendTestEmail(db, "p")).resolves.toMatchObject({ recipient: defaults.email, status: "accepted", transport: "resend" });
    const body = JSON.parse(provider.mock.calls[0]![1].body);
    expect(body.to).toEqual([defaults.email]); expect(body.headers["Message-ID"]).toMatch(/^<.+@shortlist\.local>$/);
    await expect(sendTestEmail(db, "p")).rejects.toThrow("The mail provider did not confirm acceptance. Check mail settings and retry.");
  } finally {
    vi.unstubAllGlobals(); vi.unstubAllEnvs();
  }
});
