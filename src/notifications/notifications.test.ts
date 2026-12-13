import { readdirSync, readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { alertPreview, enqueueListingMatch, mailStatus, renderCalendar, sendTestEmail, tick } from "./index";
import { classifyMailError, MailError, mailReadiness, mailReadinessLine, renderMail, type Notice } from "./mail";
import { digestDate, eventWindow, nextPermitted, type Prefs } from "./time";
import { alertImportStatus, imapHost } from "./imap";

const dbs: Database.Database[] = [];
const now = "2026-12-07T09:00:00.000Z";
const old = "2026-11-01T10:00:00.000Z";
// Stored as profiles saved before the email filters existed, so these tests also cover the defaults for old settings.
const legacy = { email: "jobs@example.com", timezone: "UTC", frequency: "instant", quietHours: null, ghostAfterDays: 30, followUpDays: 14, weeklyGoal: null, notifyClosed: true, dailyTopMatches: false } as const;
const defaults: Prefs = { ...legacy, alertTitles: [], alertExclude: [], alertMinScore: 70, alertMaxItems: 25, watchCompanies: [], reportFrequency: "monthly" };

function setup(changes: Partial<Prefs> = {}, skills = ["Go"]) {
  const db = new Database(":memory:");
  dbs.push(db);
  for (const file of readdirSync("drizzle").filter(name => name.endsWith(".sql")).sort()) db.exec(readFileSync("drizzle/" + file, "utf8"));
  db.prepare("INSERT INTO workspace(singleton) VALUES(1) ON CONFLICT DO NOTHING").run();
  db.prepare("INSERT INTO profiles(id,settings,created_at) VALUES('p',?,?)").run(JSON.stringify({ skills, preferences: { ...legacy, ...changes } }), old);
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
    status: "accepted" as const, transport: "smtp" as const, provider: "Gmail", recipient: to, messageId: key + content.subject, acceptedAt: now }));
}
afterEach(() => { for (const db of dbs.splice(0)) db.close(); });

describe("follow-ups and closed postings", () => {
  it("counts the follow-up reminder from your last recorded follow-up", async () => {
    const db = setup({ ghostAfterDays: null }); addApp(db); const send = sender();
    db.prepare("UPDATE applications SET followed_up_at=? WHERE id='a'").run("2026-12-01T09:00:00.000Z");
    await tick(db, "w", () => new Date(now), send);
    expect(send.mock.calls.map(call => call[2].subject)).not.toContain("Time to follow up");
    await tick(db, "w", () => new Date("2026-12-16T09:00:00.000Z"), send);
    expect(send.mock.calls.map(call => call[2].subject)).toContain("Time to follow up");
  });

  it("emails once when a saved posting closes, and not when turned off or long closed", async () => {
    for (const [changes, closedAt, expected] of [[{}, "2026-12-06T09:00:00.000Z", 1], [{ notifyClosed: false }, "2026-12-06T09:00:00.000Z", 0],
      [{}, "2026-11-01T09:00:00.000Z", 0]] as const) {
      const db = setup(changes); addApp(db); const send = sender();
      db.prepare("UPDATE applications SET stage='Saved' WHERE id='a'").run();
      db.prepare("UPDATE listings SET closed_at=?").run(closedAt);
      await tick(db, "w", () => new Date(now), send);
      await tick(db, "w", () => new Date(now), send);
      const closed = send.mock.calls.filter(call => call[2].subject === "A saved posting closed");
      expect(closed).toHaveLength(expected);
      if (expected) expect(closed[0]![2].items[0]!.label).toMatch(/Engineer at Shortlist is no longer listed/);
    }
  });
});

describe("daily top matches", () => {
  const recent = "2026-12-05T09:00:00.000Z", today = "2026-12-07T01:00:00.000Z";
  function listing(db: Database.Database, id: string, score: number, seen: string, sortAt = now) {
    db.prepare(`INSERT INTO listings(id,canonical_key,title,company,location,url,description,first_seen_at,last_seen_at)
      VALUES(?,?,?,'Acme','Pune',?,'',?,?)`).run(id, id, "Role " + id, "https://example.com/" + id, seen, seen);
    db.prepare("INSERT INTO matches(profile_id,listing_id,score,reasons,fit,matched_at,sort_at) VALUES('p',?,?,'[]',?,?,?)")
      .run(id, score, JSON.stringify({ met: ["Go"], missing: ["Rust"], total: 2 }), seen, sortAt);
  }
  const tops = (send: ReturnType<typeof sender>) => send.mock.calls.filter(call => call[2].subject === "Your top matches today").map(call => call[2]);

  it("queues once per local day and ranks open, untracked, recent matches", async () => {
    const db = setup({ dailyTopMatches: true }), send = sender();
    db.prepare("UPDATE listings SET first_seen_at=?").run(recent);
    listing(db, "low", 55, recent); listing(db, "fresh", 90, today); listing(db, "older", 90, recent, old);
    listing(db, "weak", 49, recent); listing(db, "stale", 95, old); listing(db, "shut", 95, recent);
    db.prepare("UPDATE listings SET closed_at=? WHERE id='shut'").run(recent);
    addApp(db);
    await tick(db, "w", () => new Date(now), send);
    await tick(db, "w", () => new Date("2026-12-07T20:00:00.000Z"), send);
    expect(tops(send)).toEqual([{ subject: "Your top matches today", items: [
      { label: "New · Role fresh at Acme · Pune · 90% match · you have 1 of 2 listed skills", url: "https://example.com/fresh" },
      { label: "Role older at Acme · Pune · 90% match · you have 1 of 2 listed skills", url: "https://example.com/older" },
      { label: "Role low at Acme · Pune · 55% match · you have 1 of 2 listed skills", url: "https://example.com/low" }] }]);
    expect(db.prepare("SELECT count(*) n FROM deliveries WHERE kind='top'").get()).toEqual({ n: 1 });
    await tick(db, "w", () => new Date("2026-12-08T09:00:00.000Z"), send);
    expect(tops(send)).toHaveLength(2);
  });

  it("sends only today's email after mail was down for several days", async () => {
    const db = setup({ dailyTopMatches: true }), send = sender();
    listing(db, "x", 80, "2026-12-08T09:00:00.000Z");
    for (const day of ["07", "08", "09"]) await tick(db, "w", () => new Date(`2026-12-${day}T09:00:00.000Z`), send, () => false);
    expect(db.prepare("SELECT count(*) n FROM deliveries WHERE kind='top' AND sent_at IS NULL").get()).toEqual({ n: 3 });
    await tick(db, "w", () => new Date("2026-12-09T10:00:00.000Z"), send);
    expect(tops(send)).toHaveLength(1);
    expect(db.prepare("SELECT count(*) n FROM deliveries WHERE kind='top' AND last_error='No longer eligible'").get()).toEqual({ n: 2 });
  });

  it("puts listings sent in an earlier email after unsent ones", async () => {
    const db = setup({ dailyTopMatches: true }), send = sender();
    db.exec("DELETE FROM matches");
    for (let i = 0; i < 10; i++) listing(db, "a" + i, 90, recent);
    await tick(db, "w", () => new Date(now), send);
    listing(db, "b", 60, "2026-12-07T12:00:00.000Z");
    await tick(db, "w", () => new Date("2026-12-08T09:00:00.000Z"), send);
    expect(tops(send)[1]!.items[0]!.label).toMatch(/^New · Role b /);
    expect(tops(send)[1]!.items).toHaveLength(10);
  });

  it("waits for quiet hours and coexists with the daily digest", async () => {
    const db = setup({ dailyTopMatches: true, frequency: "daily", reportFrequency: "weekly", quietHours: { start: "08:00", end: "10:00" } }), send = sender();
    listing(db, "x", 80, recent);
    enqueueListingMatch(db, "p", "x", recent);
    await tick(db, "w", () => new Date(now), send);
    expect(send).not.toHaveBeenCalled();
    expect(db.prepare("SELECT kind,due_at AS due FROM deliveries WHERE sent_at IS NULL ORDER BY kind").all())
      .toEqual([{ kind: "digest", due: "2026-12-07T10:00:00.000Z" }, { kind: "top", due: "2026-12-07T10:00:00.000Z" }]);
    await tick(db, "w", () => new Date("2026-12-07T10:00:00.000Z"), send);
    // Monday, so the digest also carries the weekly summary.
    expect(send.mock.calls.map(call => call[2].subject).sort()).toEqual(["Your top matches today", "Your weekly Shortlist summary"]);
    expect(send.mock.calls.find(call => call[2].subject === "Your weekly Shortlist summary")![2].items.at(-1)!.label).toMatch(/^Role x /);
  });

  it("is off without an email, with the toggle off, or for a profile created after the slot", async () => {
    for (const changes of [{ dailyTopMatches: false }, { dailyTopMatches: true, email: null }] as const) {
      const db = setup(changes), send = sender(); listing(db, "x", 80, recent);
      await tick(db, "w", () => new Date(now), send);
      expect(tops(send)).toEqual([]);
    }
    const db = setup({ dailyTopMatches: true, quietHours: { start: "08:00", end: "10:00" } }), send = sender(); listing(db, "x", 80, recent);
    db.prepare("UPDATE profiles SET created_at=?").run("2026-12-07T09:30:00.000Z");
    await tick(db, "w", () => new Date("2026-12-07T11:00:00.000Z"), send);
    expect(db.prepare("SELECT count(*) n FROM deliveries WHERE kind='top'").get()).toEqual({ n: 0 });
    await tick(db, "w", () => new Date("2026-12-08T09:00:00.000Z"), send);
    db.prepare("UPDATE profiles SET settings=json_set(settings,'$.preferences.dailyTopMatches',json('false'))").run();
    await tick(db, "w", () => new Date("2026-12-08T10:00:00.000Z"), send);
    expect(db.prepare("SELECT last_error AS error FROM deliveries WHERE kind='top'").all()).toEqual([{ error: "No longer eligible" }]);
    expect(tops(send)).toEqual([]);
  });
});

describe("scheduler", () => {
  it("combines Monday discovery and summary, and prevents duplicate sends by competing workers", async () => {
    const db = setup({ frequency: "weekly", reportFrequency: "weekly" }), send = sender();
    enqueueListingMatch(db, "p", "l", now);
    enqueueListingMatch(db, "p", "l", now);
    const clock = () => new Date(now);
    await Promise.all([tick(db, "one", clock, send), tick(db, "two", clock, send)]);
    await tick(db, "one", clock, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![2].items).toEqual([
      { label: "0 new applications · 0 responses · 0 upcoming events" }, { label: "Engineer at Shortlist · 80% match", url: null }]);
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
    send.mockImplementation(async (_to, _key, content) => { if (content.subject.includes("deadline")) throw Error(); return { status: "accepted", transport: "smtp", provider: "Gmail", recipient: _to, messageId: _key, acceptedAt: now }; });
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



const gmail = { MAIL_TRANSPORT: "smtp", MAIL_FROM: "shortlist@example.com", SMTP_HOST: "smtp.gmail.com", SMTP_USER: "shortlist@example.com", SMTP_PASS: "example-app-password" };

describe("mail readiness", () => {
  it("names missing variables without revealing values", () => {
    expect(mailReadiness({})).toEqual({ transport: "smtp", provider: null, configured: false, missing: ["MAIL_FROM", "SMTP_HOST"] });
    expect(mailReadiness({ ...gmail, SMTP_PASS: "" })).toMatchObject({ provider: "Gmail", configured: false, missing: ["SMTP_PASS"] });
    expect(mailReadiness({ MAIL_FROM: "a@example.com", SMTP_HOST: "relay.internal" })).toMatchObject({ configured: true, provider: "relay.internal" });
    expect(mailReadiness({ MAIL_TRANSPORT: "resend", MAIL_FROM: "a@example.com" })).toMatchObject({ transport: "resend", missing: ["RESEND_API_KEY"] });
    expect(mailReadiness({ MAIL_TRANSPORT: "carrier-pigeon" })).toMatchObject({ transport: null, missing: ["MAIL_TRANSPORT", "MAIL_FROM"] });
    const line = mailReadinessLine({ ...gmail, SMTP_PASS: "" });
    expect(line).toContain("Missing SMTP_PASS");
    expect(line).not.toContain("shortlist@example.com");
    expect(mailReadinessLine(gmail)).toContain("ready to send through Gmail (smtp)");
  });
  it("maps nodemailer failures to specific reasons", () => {
    const cases: Array<[object, string]> = [
      [{ code: "EAUTH", responseCode: 535 }, "auth_rejected"],
      [{ code: "ENOAUTH" }, "auth_rejected"],
      [{ code: "ESOCKET", originalCode: "ERR_SSL_WRONG_VERSION_NUMBER", message: "wrong version number" }, "tls_mismatch"],
      [{ code: "ETIMEDOUT", timeoutType: "GREETING_TIMEOUT", message: "Greeting never received" }, "tls_mismatch"],
      [{ code: "ETLS" }, "tls_mismatch"],
      [{ code: "ESOCKET", originalCode: "ECONNREFUSED" }, "unreachable"],
      [{ code: "EDNS", originalCode: "ENOTFOUND" }, "unreachable"],
      [{ code: "ETIMEDOUT", timeoutType: "CONNECTION_TIMEOUT" }, "unreachable"],
      [{ code: "EENVELOPE", responseCode: 553 }, "provider_rejected"],
      [new Error("unexpected"), "provider_rejected"],
    ];
    for (const [error, reason] of cases) expect(classifyMailError(error), JSON.stringify(error)).toBe(reason);
  });
});

describe("test email", () => {
  it("explains a missing recipient or configuration and records the outcome", async () => {
    const send = sender(), clock = () => new Date(now);
    const noRecipient = setup({ email: null });
    await expect(sendTestEmail(noRecipient, "p", send, clock, gmail)).rejects.toMatchObject({ reason: "no_recipient", message: expect.stringContaining("Add a recipient email") });
    const db = setup();
    await expect(sendTestEmail(db, "p", send, clock, { ...gmail, SMTP_PASS: "" })).rejects.toThrow("Set SMTP_PASS in .env, then restart Shortlist.");
    expect(send).not.toHaveBeenCalled();
    expect(mailStatus(db, "p", { ...gmail, SMTP_PASS: "" })).toEqual({ transport: "smtp", provider: "Gmail", configured: false, missing: ["SMTP_PASS"],
      recipientSet: true, lastTest: { status: "failed", at: now, provider: "Gmail", reason: "not_configured", message: "Mail is not configured. Set SMTP_PASS in .env, then restart Shortlist." } });
    await expect(sendTestEmail(db, "p", send, clock, gmail)).resolves.toMatchObject({ provider: "Gmail", recipient: defaults.email });
    const status = mailStatus(db, "p", gmail);
    expect(status.lastTest).toEqual({ status: "accepted", at: now, provider: "Gmail", reason: null, message: "Accepted by Gmail. Check the inbox and spam folder." });
    expect(JSON.stringify(status)).not.toContain("example-app-password");
    expect(JSON.stringify(status)).not.toContain(defaults.email!);
  });
  it("reports Resend acceptance and a rejected key with the code logged but no provider text", async () => {
    const db = setup();
    const env = { MAIL_TRANSPORT: "resend", MAIL_FROM: "shortlist@example.com", RESEND_API_KEY: "example-private-token" };
    const provider = vi.fn().mockResolvedValueOnce(Response.json({ id: "provider-id" }))
      .mockResolvedValueOnce(new Response("private provider diagnostics", { status: 403 }));
    vi.stubGlobal("fetch", provider);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await expect(sendTestEmail(db, "p", undefined, undefined, env)).resolves.toMatchObject({ recipient: defaults.email, status: "accepted", transport: "resend", provider: "Resend" });
      const body = JSON.parse(provider.mock.calls[0]![1].body);
      expect(body.to).toEqual([defaults.email]); expect(body.headers["Message-ID"]).toMatch(/^<.+@shortlist\.local>$/);
      const failure = sendTestEmail(db, "p", (to, key, notice) => import("./mail").then(m => m.sendMail(to, key, notice, env)), undefined, env);
      await expect(failure).rejects.toBeInstanceOf(MailError);
      await expect(failure).rejects.toThrow("Resend rejected the API key.");
      expect(log).toHaveBeenCalledWith("Shortlist mail failed: reason=auth_rejected code=HTTP_403 original=- response=403 command=-");
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|example\.com/);
    } finally {
      vi.unstubAllGlobals(); log.mockRestore();
    }
  });
});

describe("unconfigured mail", () => {
  it("keeps reminders pending without spending retry attempts, then sends once mail is ready", async () => {
    const db = setup({ ghostAfterDays: null }), send = sender(); addApp(db);
    let ready = false;
    const pending = () => db.prepare("SELECT kind,attempts,sent_at AS sentAt,last_error AS error FROM deliveries WHERE kind='follow'").all();
    for (const minutes of [0, 1, 60, 600]) await tick(db, "one", () => new Date(Date.parse(now) + minutes * 60_000), send, () => ready);
    expect(send).not.toHaveBeenCalled();
    expect(pending()).toEqual([{ kind: "follow", attempts: 0, sentAt: null, error: null }]);
    ready = true;
    const later = () => new Date(Date.parse(now) + 601 * 60_000);
    await tick(db, "one", later, send, () => ready);
    await tick(db, "one", later, send, () => ready);
    expect(send.mock.calls.filter(call => call[2].subject === "Time to follow up")).toHaveLength(1);
    expect(pending()).toEqual([{ kind: "follow", attempts: 1, sentAt: later().toISOString(), error: null }]);
  });
  it("treats the real transport as unready when variables are missing", async () => {
    const db = setup({ ghostAfterDays: null }); addApp(db);
    vi.stubEnv("MAIL_FROM", ""); vi.stubEnv("SMTP_HOST", "");
    try {
      await tick(db, "one", () => new Date(now));
      const rows = db.prepare("SELECT attempts,sent_at AS sentAt FROM deliveries").all();
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every(row => JSON.stringify(row) === JSON.stringify({ attempts: 0, sentAt: null }))).toBe(true);
    } finally { vi.unstubAllEnvs(); }
  });
});

describe("email alert import readiness", () => {
  it("is off by default and derives the IMAP host from the SMTP provider", () => {
    expect(alertImportStatus({ SMTP_HOST: "smtp.gmail.com", SMTP_USER: "u", SMTP_PASS: "p" })).toEqual({ enabled: false, ready: false, missing: [] });
    expect(alertImportStatus({ ALERT_IMPORT_ENABLED: "true", SMTP_HOST: "smtp.gmail.com", SMTP_USER: "u", SMTP_PASS: "p" }).ready).toBe(true);
    expect(alertImportStatus({ ALERT_IMPORT_ENABLED: "true", SMTP_HOST: "relay.example.com" }).missing).toEqual(["IMAP_HOST", "SMTP_USER", "SMTP_PASS"]);
    expect([imapHost({ SMTP_HOST: "smtp.office365.com" }), imapHost({ SMTP_HOST: "smtp.fastmail.com" }), imapHost({ IMAP_HOST: "mail.example.com", SMTP_HOST: "smtp.gmail.com" })])
      .toEqual(["outlook.office365.com", "imap.fastmail.com", "mail.example.com"]);
  });
});

describe("email filters", () => {
  const seen = "2026-12-07T12:00:00.000Z", tuesday = "2026-12-08T09:00:00.000Z";
  function add(db: Database.Database, id: string, title: string, score: number, at = seen, fit = { met: ["Go"], missing: ["Rust"], total: 2 }) {
    db.prepare(`INSERT INTO listings(id,canonical_key,title,company,url,description,first_seen_at,last_seen_at) VALUES(?,?,?,'Acme',?,'',?,?)`)
      .run(id, id, title, "https://example.com/" + id, at, at);
    db.prepare("INSERT INTO matches(profile_id,listing_id,score,reasons,fit,matched_at,sort_at) VALUES('p',?,?,'[]',?,?,?)")
      .run(id, score, JSON.stringify(fit), at, at);
  }
  const queued = (db: Database.Database) => (db.prepare("SELECT json_extract(payload,'$.subject') id FROM deliveries WHERE kind='listing' ORDER BY id").all() as { id: string }[]).map(r => r.id);
  const setPrefs = (db: Database.Database, changes: Partial<Prefs>) => db.prepare("UPDATE profiles SET settings=json_set(settings,'$.preferences',json(?))")
    .run(JSON.stringify({ ...legacy, ...changes }));

  it("keeps the old 70% rule for profiles saved before the filters existed", () => {
    const db = setup();
    add(db, "a", "Accountant", 69); add(db, "b", "Accountant", 70);
    for (const id of ["a", "b"]) enqueueListingMatch(db, "p", id, seen);
    expect(queued(db)).toEqual(["b"]);
  });

  it("queues instant emails only for wanted titles at the chosen minimum, with exclusions winning", () => {
    const db = setup({ alertTitles: ["SDE"], alertExclude: ["Senior", "Principal"], alertMinScore: 60 });
    add(db, "a", "Software Development Engineer Intern", 65); add(db, "b", "SWE Intern, Summer 2027", 90);
    add(db, "c", "Senior Software Engineer", 95); add(db, "d", "Sales Development Executive", 95);
    add(db, "e", "SDET Intern", 95); add(db, "f", "SDE Intern", 59); add(db, "g", "Principal SDE", 99);
    for (const id of "abcdefg") enqueueListingMatch(db, "p", id, seen);
    expect(queued(db)).toEqual(["a", "b"]);
  });

  it("checks the filters again at send time, so a change affects emails already queued", async () => {
    const db = setup(), send = sender();
    add(db, "a", "Senior Data Engineer", 90);
    enqueueListingMatch(db, "p", "a", seen);
    setPrefs(db, { alertExclude: ["senior"] });
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send.mock.calls.filter(call => call[2].subject.startsWith("New posting"))).toEqual([]);
    expect(db.prepare("SELECT last_error AS error FROM deliveries WHERE kind='listing'").get()).toEqual({ error: "No longer eligible" });
    add(db, "b", "Data Engineer", 75); enqueueListingMatch(db, "p", "b", seen);
    setPrefs(db, { alertMinScore: 80 });
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send.mock.calls.filter(call => call[2].subject.startsWith("New posting"))).toEqual([]);
  });

  it("sends an instant email and words skills honestly when the profile has none", async () => {
    for (const [skills, expected] of [[["Go"], "you have 1 of 2 listed skills"], [[], "add skills to compare against 2 listed"]] as const) {
      const db = setup({}, [...skills]), send = sender();
      add(db, "a", "Software Engineer Intern", 88);
      enqueueListingMatch(db, "p", "a", seen);
      await tick(db, "w", () => new Date(tuesday), send);
      const mail = send.mock.calls.find(call => call[2].subject === "New posting: Software Engineer Intern at Acme")![2];
      expect(mail.items).toEqual([{ label: "Software Engineer Intern at Acme · 88% match · " + expected, url: "https://example.com/a" }]);
    }
  });

  it("lists the best matches first in a digest and counts the rest", async () => {
    const db = setup({ frequency: "daily", alertMaxItems: 5 }), send = sender();
    db.exec("DELETE FROM matches");
    const scores = [71, 95, 80, 99, 75, 90, 85, 70];
    scores.forEach((score, i) => add(db, "x" + i, "Role " + i, score, i === 6 ? "2026-12-07T13:00:00.000Z" : seen));
    add(db, "tie", "Role tie", 85);
    for (const id of [...scores.map((_, i) => "x" + i), "tie"]) enqueueListingMatch(db, "p", id, seen);
    await tick(db, "w", () => new Date(tuesday), send);
    const digest = send.mock.calls.find(call => call[2].subject === "New postings that match you")![2];
    expect(digest.items.map(item => item.label.split(" at ")[0])).toEqual(["Role 3", "Role 1", "Role 5", "Role 6", "Role tie", "And 4 more on the Jobs page in Shortlist"]);
    expect(digest.items.at(-1)).toEqual({ label: "And 4 more on the Jobs page in Shortlist" });
  });

  it("does not truncate a digest within the limit and drops listings the filters now block", async () => {
    const db = setup({ frequency: "daily" }), send = sender();
    db.exec("DELETE FROM matches");
    for (let i = 0; i < 25; i++) add(db, "x" + i, "Role " + i, 80);
    add(db, "boss", "Engineering Manager", 90);
    for (const id of [...Array.from({ length: 25 }, (_, i) => "x" + i), "boss"]) enqueueListingMatch(db, "p", id, seen);
    setPrefs(db, { frequency: "daily", alertExclude: ["Manager"] });
    await tick(db, "w", () => new Date(tuesday), send);
    const digest = send.mock.calls.find(call => call[2].subject === "New postings that match you")![2];
    expect(digest.items).toHaveLength(25);
    expect(digest.items.every(item => item.label.startsWith("Role "))).toBe(true);
  });

  it("applies title filters and a raised minimum to the daily top matches", async () => {
    const tops = (send: ReturnType<typeof sender>) => send.mock.calls.filter(call => call[2].subject === "Your top matches today").map(call => call[2].items.map(item => item.label.split(" at ")[0]));
    const run = async (changes: Partial<Prefs>) => {
      const db = setup({ dailyTopMatches: true, ...changes }), send = sender();
      db.exec("DELETE FROM matches");
      add(db, "a", "SDE Intern", 60); add(db, "b", "Senior Software Engineer", 90); add(db, "c", "Data Analyst", 90); add(db, "d", "Software Engineer", 85);
      await tick(db, "w", () => new Date(tuesday), send);
      return tops(send);
    };
    expect(await run({})).toEqual([["New · Senior Software Engineer", "New · Data Analyst", "New · Software Engineer", "New · SDE Intern"]]);
    expect(await run({ alertTitles: ["SDE"], alertExclude: ["senior"] })).toEqual([["New · Software Engineer", "New · SDE Intern"]]);
    // A minimum at or below the default keeps the 50% floor; above it, the minimum applies.
    expect(await run({ alertTitles: ["SDE"], alertMinScore: 55 })).toEqual([["New · Senior Software Engineer", "New · Software Engineer", "New · SDE Intern"]]);
    expect(await run({ alertTitles: ["SDE"], alertMinScore: 86 })).toEqual([["New · Senior Software Engineer"]]);
    expect(await run({ alertTitles: ["Product Manager"] })).toEqual([]);
  });

  it("previews how many recent matches the filters would email", () => {
    const db = setup();
    db.exec("DELETE FROM matches");
    add(db, "a", "SDE Intern", 75); add(db, "b", "Senior Software Engineer", 90); add(db, "c", "Data Analyst", 55);
    add(db, "d", "Software Engineer", 49); add(db, "e", "SWE Intern", 95, "2026-11-20T00:00:00.000Z");
    add(db, "f", "Software Engineer Intern", 80); db.prepare("UPDATE listings SET closed_at=? WHERE id='f'").run(seen);
    const at = new Date(tuesday);
    expect(alertPreview(db, "p", {}, at)).toEqual({ days: 7, matching: 3, emailed: 2, examples: ["Senior Software Engineer", "SDE Intern"] });
    expect(alertPreview(db, "p", { alertTitles: ["SDE"], alertExclude: ["Senior"], alertMinScore: 50 }, at))
      .toEqual({ days: 7, matching: 3, emailed: 1, examples: ["SDE Intern"] });
  });
});
