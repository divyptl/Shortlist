import { readdirSync, readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { alertPreview, enqueueListingMatch, tick } from "./index";
import { renderMail, type Notice } from "./mail";
import type { Prefs } from "./time";

const dbs: Database.Database[] = [];
afterEach(() => { for (const db of dbs.splice(0)) db.close(); });
const old = "2026-11-01T10:00:00.000Z", seen = "2026-12-07T12:00:00.000Z", tuesday = "2026-12-08T09:00:00.000Z";
const base = { email: "jobs@example.com", timezone: "UTC", frequency: "daily", quietHours: null, ghostAfterDays: null, followUpDays: 14,
  weeklyGoal: null, notifyClosed: true, dailyTopMatches: false, reportFrequency: "off" } as const;
type Changes = Partial<Prefs> | Record<string, unknown>;

function setup() {
  const db = new Database(":memory:");
  dbs.push(db);
  for (const file of readdirSync("drizzle").filter(name => name.endsWith(".sql")).sort()) db.exec(readFileSync("drizzle/" + file, "utf8"));
  db.prepare("INSERT INTO workspace(singleton) VALUES(1) ON CONFLICT DO NOTHING").run();
  return db;
}
function addProfile(db: Database.Database, id: string, changes: Changes = {}, created = old) {
  db.prepare("INSERT INTO profiles(id,settings,created_at) VALUES(?,?,?)")
    .run(id, JSON.stringify({ name: id.toUpperCase(), skills: ["Go"], preferences: { ...base, ...changes } }), created);
}
const setPrefs = (db: Database.Database, id: string, changes: Changes) =>
  db.prepare("UPDATE profiles SET settings=json_set(settings,'$.preferences',json(?)) WHERE id=?").run(JSON.stringify({ ...base, ...changes }), id);
function addListing(db: Database.Database, id: string, title = "Role " + id, company = "Acme", at = seen) {
  db.prepare(`INSERT INTO listings(id,canonical_key,title,company,url,description,first_seen_at,last_seen_at) VALUES(?,?,?,?,?,'',?,?)`)
    .run(id, id, title, company, "https://example.com/" + id, at, at);
}
function match(db: Database.Database, pid: string, lid: string, score: number, at = seen) {
  db.prepare("INSERT INTO matches(profile_id,listing_id,score,reasons,fit,matched_at,sort_at) VALUES(?,?,?,'[]',?,?,?)")
    .run(pid, lid, score, JSON.stringify({ met: [], missing: [], total: 0 }), at, at);
}
function sender() {
  return vi.fn(async (to: string, key: string, content: Notice) => ({
    status: "accepted" as const, transport: "smtp" as const, provider: "Gmail", recipient: to, messageId: key + content.subject, acceptedAt: tuesday }));
}
const labels = (n: Notice) => n.items.map(item => (item.heading ? "# " : "") + item.label.replace(/ at Acme · /, " · "));
const rows = (db: Database.Database, kind: string) => db.prepare(`SELECT profile_id AS pid, sent_at IS NOT NULL AS sent, last_error AS error
  FROM deliveries WHERE kind=? ORDER BY profile_id`).all(kind);

describe("combined emails", () => {
  function pair(bChanges: Changes = {}) {
    const db = setup();
    addProfile(db, "a"); addProfile(db, "b", { email: " JOBS@Example.com ", ...bChanges }, "2026-11-02T10:00:00.000Z");
    addListing(db, "shared"); addListing(db, "onlya"); addListing(db, "onlyb");
    match(db, "a", "shared", 80); match(db, "b", "shared", 90); match(db, "a", "onlya", 75); match(db, "b", "onlyb", 85);
    for (const [pid, lid] of [["a", "shared"], ["b", "shared"], ["a", "onlya"], ["b", "onlyb"]] as const) enqueueListingMatch(db, pid, lid, seen);
    return db;
  }

  it("sends one digest per address with a section per profile and each listing once, under its best score", async () => {
    const db = pair(), send = sender();
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send).toHaveBeenCalledTimes(1);
    const [to, , mail] = send.mock.calls[0]!;
    expect(to).toBe("jobs@example.com");
    expect(mail.subject).toBe("New postings that match you");
    expect(labels(mail)).toEqual(["# A", "Role onlya · 75% match", "# B", "Role shared · 90% match · also matches A 80%", "Role onlyb · 85% match"]);
    expect(rows(db, "digest")).toEqual([{ pid: "a", sent: 1, error: null }, { pid: "b", sent: 1, error: "Combined with a" }]);
    await tick(db, "w", () => new Date(Date.parse(tuesday) + 60_000), send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(renderMail(mail).html).toContain('<h2 style="font-size:18px;margin:28px 0 8px">A</h2>');
    expect(renderMail(mail).text).toMatch(/^New postings that match you\n\nA\n-\n\nRole onlya at Acme/);
  });

  it("sends each profile its own emails when combining is off, exactly as before", async () => {
    const db = pair(), send = sender();
    db.prepare("UPDATE workspace SET combine_emails=0").run();
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send.mock.calls.map(call => labels(call[2])).sort()).toEqual([
      ["Role shared · 80% match", "Role onlya · 75% match"], ["Role shared · 90% match", "Role onlyb · 85% match"]]);
    expect(rows(db, "digest")).toEqual([{ pid: "a", sent: 1, error: null }, { pid: "b", sent: 1, error: null }]);
  });

  it("does not combine profiles on a different time zone, frequency or quiet hours", async () => {
    for (const changes of [{ timezone: "Asia/Kolkata" }, { frequency: "weekly" }, { quietHours: { start: "01:00", end: "02:00" } }]) {
      const db = pair(changes), send = sender();
      await tick(db, "w", () => new Date("2026-12-14T09:00:00.000Z"), send);
      expect(send.mock.calls.map(call => call[2].items.some(item => item.heading))).toEqual([false, false]);
      expect(send.mock.calls.map(call => call[0]).sort()).toEqual([" JOBS@Example.com ", "jobs@example.com"]);
    }
  });

  it("reads exactly as a single email when only one profile has something to send", async () => {
    const db = pair(), send = sender();
    setPrefs(db, "b", { email: "jobs@example.com", alertExclude: ["Role"] });
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send).toHaveBeenCalledTimes(1);
    // B's filters now block every listing, so B contributes nothing and is not mentioned.
    expect(labels(send.mock.calls[0]![2])).toEqual(["Role shared · 80% match", "Role onlya · 75% match"]);
    expect(rows(db, "digest")).toEqual([{ pid: "a", sent: 1, error: null }, { pid: "b", sent: 1, error: "Combined with a" }]);
  });

  it("follows group changes made between queueing and sending", async () => {
    const db = pair({ email: "other@example.com" }), send = sender();
    await tick(db, "w", () => new Date(tuesday), send, () => false);
    setPrefs(db, "b", { email: "Jobs@example.com" });
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![2].items.filter(item => item.heading)).toHaveLength(2);

    const split = pair(), later = sender();
    await tick(split, "w", () => new Date(tuesday), later, () => false);
    setPrefs(split, "b", { email: "other@example.com" });
    await tick(split, "w", () => new Date(tuesday), later);
    expect(later.mock.calls.map(call => [call[0], labels(call[2])]).sort()).toEqual([
      ["jobs@example.com", ["Role shared · 80% match", "Role onlya · 75% match"]], ["other@example.com", ["Role shared · 90% match", "Role onlyb · 85% match"]]]);
  });

  it("keeps a combined email together across a failed send and never sends twice to competing workers", async () => {
    const db = pair(), send = sender();
    send.mockRejectedValueOnce(new Error("down"));
    await Promise.all([tick(db, "one", () => new Date(tuesday), send), tick(db, "two", () => new Date(tuesday), send)]);
    expect(db.prepare("SELECT count(*) n FROM deliveries WHERE kind='digest' AND sent_at IS NULL AND last_error='Mail delivery failed'").get()).toEqual({ n: 2 });
    const retry = () => new Date(Date.parse(tuesday) + 3 * 60_000);
    await Promise.all([tick(db, "one", retry, send), tick(db, "two", retry, send)]);
    await tick(db, "one", retry, send);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]![1]).toBe(send.mock.calls[1]![1]);
    expect(rows(db, "digest")).toEqual([{ pid: "a", sent: 1, error: null }, { pid: "b", sent: 1, error: "Combined with a" }]);
  });

  it("sends one instant email for a listing several profiles match", async () => {
    const db = pair({ frequency: "instant" }), send = sender();
    setPrefs(db, "a", { frequency: "instant" });
    db.exec("DELETE FROM deliveries");
    for (const pid of ["a", "b"]) enqueueListingMatch(db, pid, "shared", seen);
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send.mock.calls.map(call => [call[2].subject, labels(call[2])])).toEqual([
      ["New posting: Role shared at Acme", ["Role shared · 90% match · also matches A 80%"]]]);
    expect(rows(db, "listing")).toEqual([{ pid: "a", sent: 1, error: null }, { pid: "b", sent: 1, error: "Combined with a" }]);
  });

  it("combines top matches and weekly summaries, each profile under its own heading", async () => {
    const db = setup(), send = sender(), monday = "2026-12-14T09:00:00.000Z";
    addProfile(db, "a", { dailyTopMatches: true, frequency: "instant", reportFrequency: "weekly" });
    addProfile(db, "b", { dailyTopMatches: true, frequency: "instant", reportFrequency: "weekly" }, "2026-11-02T10:00:00.000Z");
    addListing(db, "x", "Role x", "Acme", "2026-12-13T12:00:00.000Z"); match(db, "a", "x", 60); match(db, "b", "x", 60);
    await tick(db, "w", () => new Date(monday), send);
    const subjects = send.mock.calls.map(call => call[2].subject).sort();
    expect(subjects).toEqual(["Your top matches today", "Your weekly Shortlist summary"]);
    const top = send.mock.calls.find(call => call[2].subject === "Your top matches today")![2];
    // A tie keeps the listing with the older profile.
    expect(labels(top)).toEqual(["New · Role x · 60% match · also matches B 60%"]);
    const summary = send.mock.calls.find(call => call[2].subject === "Your weekly Shortlist summary")![2];
    expect(labels(summary)).toEqual(["# A", "0 new applications · 0 responses · 0 upcoming events", "# B", "0 new applications · 0 responses · 0 upcoming events"]);
    expect(db.prepare("SELECT json_extract(payload,'$.listings') l FROM deliveries WHERE kind='top' ORDER BY profile_id").all()).toEqual([{ l: '["x"]' }, { l: '["x"]' }]);
  });

  it("moves listings a combined top-matches email already sent behind unsent ones the next day, for every profile in it", async () => {
    const db = setup(), send = sender(), monday = "2026-12-14T09:00:00.000Z", tuesdayAfter = "2026-12-15T09:00:00.000Z";
    addProfile(db, "a", { dailyTopMatches: true, frequency: "instant" });
    addProfile(db, "b", { dailyTopMatches: true, frequency: "instant" }, "2026-11-02T10:00:00.000Z");
    addListing(db, "x", "Role x", "Acme", "2026-12-13T12:00:00.000Z"); match(db, "a", "x", 90); match(db, "b", "x", 90);
    await tick(db, "w", () => new Date(monday), send);
    expect(rows(db, "top")).toEqual([{ pid: "a", sent: 1, error: null }, { pid: "b", sent: 1, error: "Combined with a" }]);
    addListing(db, "z", "Role z", "Acme", "2026-12-14T12:00:00.000Z"); match(db, "a", "z", 60); match(db, "b", "z", 60);
    await tick(db, "w", () => new Date(tuesdayAfter), send);
    expect(send).toHaveBeenCalledTimes(2);
    const listed = db.prepare("SELECT profile_id pid, json_extract(payload,'$.listings') l FROM deliveries WHERE kind='top' AND json_extract(payload,'$.occurrence')='2026-12-15' ORDER BY profile_id").all();
    expect(listed).toEqual([{ pid: "a", l: '["z","x"]' }, { pid: "b", l: '["z","x"]' }]);
    expect(labels(send.mock.calls[1]![2])).toEqual(["New · Role z · 60% match · also matches B 60%", "Role x · 90% match · also matches B 90%"]);
  });
});

describe("watched companies", () => {
  function one(changes: Changes = {}) {
    const db = setup();
    addProfile(db, "p", { frequency: "instant", watchCompanies: ["Google"], ...changes });
    addListing(db, "g", "Software Engineer", "Google Cloud Inc."); match(db, "p", "g", 55);
    return db;
  }
  const kinds = (db: Database.Database) => (db.prepare("SELECT kind FROM deliveries ORDER BY kind").all() as { kind: string }[]).map(r => r.kind);

  it("emails a new posting at a watched company from 50%, in one email with the instant email", async () => {
    const db = one(), send = sender();
    enqueueListingMatch(db, "p", "g", seen);
    expect(kinds(db)).toEqual(["watch"]);
    db.prepare("UPDATE matches SET score=90 WHERE listing_id='g'").run();
    enqueueListingMatch(db, "p", "g", seen);
    expect(kinds(db)).toEqual(["listing", "watch"]);
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send.mock.calls.map(call => [call[2].subject, labels(call[2])])).toEqual([
      ["New at Google Cloud Inc.: Software Engineer", ["Software Engineer at Google Cloud Inc. · 90% match"]]]);
    expect([...rows(db, "listing"), ...rows(db, "watch")]).toEqual([{ pid: "p", sent: 1, error: "Combined with p" }, { pid: "p", sent: 1, error: null }]);
    await tick(db, "w", () => new Date(Date.parse(tuesday) + 60_000), send);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("lists a posting queued while instant in the digest after a switch to daily, even once the company is unwatched", async () => {
    const db = one({ quietHours: { start: "22:00", end: "07:00" } }), send = sender(), late = "2026-12-07T23:00:00.000Z";
    db.prepare("UPDATE matches SET score=80").run();
    enqueueListingMatch(db, "p", "g", late);
    expect(kinds(db)).toEqual(["listing", "watch"]);
    await tick(db, "w", () => new Date(late), send);
    expect(send).not.toHaveBeenCalled();
    setPrefs(db, "p", { frequency: "daily", quietHours: { start: "22:00", end: "07:00" }, watchCompanies: [] });
    await tick(db, "w", () => new Date("2026-12-08T07:00:00.000Z"), send);
    expect(send).not.toHaveBeenCalled();
    expect(rows(db, "watch")).toEqual([{ pid: "p", sent: 1, error: "No longer eligible" }]);
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send.mock.calls.map(call => [call[2].subject, labels(call[2])])).toEqual([
      ["New postings that match you", ["Software Engineer at Google Cloud Inc. · 80% match"]]]);
    expect(rows(db, "listing")).toEqual([{ pid: "p", sent: 1, error: "Included in digest" }]);

    // Still watched: the watch email goes out at the end of quiet hours and the digest lists the posting too.
    const kept = one({ quietHours: { start: "22:00", end: "07:00" } }), both = sender();
    kept.prepare("UPDATE matches SET score=80").run();
    enqueueListingMatch(kept, "p", "g", late);
    setPrefs(kept, "p", { frequency: "daily", quietHours: { start: "22:00", end: "07:00" }, watchCompanies: ["Google"] });
    await tick(kept, "w", () => new Date("2026-12-08T07:00:00.000Z"), both);
    await tick(kept, "w", () => new Date(tuesday), both);
    expect(both.mock.calls.map(call => call[2].subject)).toEqual(["New at Google Cloud Inc.: Software Engineer", "New postings that match you"]);
  });

  it("matches companies by name and skips low scores, unwanted titles and hidden companies", () => {
    const cases: [Changes, string, string, number, string[]][] = [
      [{}, "Software Engineer", "Google", 49, []],
      [{ watchCompanies: ["Alphabet"] }, "Software Engineer", "Google", 60, []],
      [{ watchCompanies: ["google cloud"] }, "Software Engineer", "Google LLC", 60, ["watch"]],
      [{ alertExclude: ["Engineer"] }, "Software Engineer", "Google", 90, []],
      [{ alertTitles: ["Data Analyst"] }, "Software Engineer", "Google", 60, []],
      [{ alertTitles: ["Software Engineer"] }, "Software Engineer", "Google", 60, ["watch"]],
      [{ watchCompanies: ["Goo"] }, "Software Engineer", "Google", 90, ["listing"]],
    ];
    for (const [changes, title, company, score, expected] of cases) {
      const db = setup();
      addProfile(db, "p", { frequency: "instant", watchCompanies: ["Google"], ...changes });
      addListing(db, "g", title, company); match(db, "p", "g", score);
      enqueueListingMatch(db, "p", "g", seen);
      expect(kinds(db), JSON.stringify([changes, company, score])).toEqual(expected);
    }
    const db = one();
    db.prepare("INSERT INTO hidden_companies(profile_id,company_key,company,hidden_at) VALUES('p','google cloud','Google Cloud',?)").run(seen);
    enqueueListingMatch(db, "p", "g", seen);
    expect(kinds(db)).toEqual([]);
  });

  it("sends at once on a daily schedule and still lists the posting in the digest", async () => {
    const db = one({ frequency: "daily" }), send = sender();
    db.prepare("UPDATE matches SET score=80").run();
    enqueueListingMatch(db, "p", "g", seen);
    expect(kinds(db)).toEqual(["listing", "watch"]);
    await tick(db, "w", () => new Date(seen), send);
    expect(send.mock.calls.map(call => call[2].subject)).toEqual(["New at Google Cloud Inc.: Software Engineer"]);
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send.mock.calls.map(call => call[2].subject)).toEqual(["New at Google Cloud Inc.: Software Engineer", "New postings that match you"]);
  });

  it("checks again at send time: quiet hours wait, and an unwatched company falls back to the instant email", async () => {
    const db = one({ quietHours: { start: "09:00", end: "10:00" } }), send = sender();
    db.prepare("UPDATE matches SET score=80").run();
    enqueueListingMatch(db, "p", "g", seen);
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send).not.toHaveBeenCalled();
    setPrefs(db, "p", { frequency: "instant", quietHours: { start: "09:00", end: "10:00" }, watchCompanies: [] });
    await tick(db, "w", () => new Date("2026-12-08T10:00:00.000Z"), send);
    expect(send.mock.calls.map(call => call[2].subject)).toEqual(["New posting: Software Engineer at Google Cloud Inc."]);

    const daily = one({ frequency: "daily" }), quiet = sender();
    enqueueListingMatch(daily, "p", "g", seen);
    setPrefs(daily, "p", { frequency: "daily", watchCompanies: [] });
    await tick(daily, "w", () => new Date(seen), quiet);
    expect(quiet).not.toHaveBeenCalled();
    expect(rows(daily, "watch")).toEqual([{ pid: "p", sent: 1, error: "No longer eligible" }]);
  });

  it("sends one email when a profile's instant email and watch email name the same listing", async () => {
    const db = one(), send = sender();
    db.prepare("UPDATE matches SET score=80").run();
    setPrefs(db, "p", { frequency: "daily", watchCompanies: ["Google"] });
    enqueueListingMatch(db, "p", "g", seen);
    setPrefs(db, "p", { frequency: "instant", watchCompanies: ["Google"] });
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send.mock.calls.map(call => [call[2].subject, call[2].items.length])).toEqual([["New at Google Cloud Inc.: Software Engineer", 1]]);
    expect([...rows(db, "listing"), ...rows(db, "watch")]).toEqual([{ pid: "p", sent: 1, error: "Combined with p" }, { pid: "p", sent: 1, error: null }]);
  });

  it("combines a watch email for one profile with another profile's instant email for the same listing", async () => {
    const db = one(), send = sender();
    addProfile(db, "q", { frequency: "instant" }, "2026-11-02T10:00:00.000Z"); match(db, "q", "g", 85);
    enqueueListingMatch(db, "p", "g", seen); enqueueListingMatch(db, "q", "g", seen);
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send.mock.calls.map(call => [call[2].subject, labels(call[2])])).toEqual([
      ["New at Google Cloud Inc.: Software Engineer", ["Software Engineer at Google Cloud Inc. · 85% match · also matches P 55%"]]]);
  });
});

describe("hidden listings and companies", () => {
  it("leaves hidden listings and companies out of instant emails, digests and top matches", async () => {
    const db = setup(), send = sender();
    addProfile(db, "p", { frequency: "instant", dailyTopMatches: true });
    addListing(db, "a"); addListing(db, "b", "Role b", "ACME, Inc."); addListing(db, "c", "Role c", "Globex");
    for (const id of "abc") match(db, "p", id, 80);
    db.prepare("INSERT INTO hidden_listings(profile_id,listing_id,hidden_at) VALUES('p','c',?)").run(seen);
    enqueueListingMatch(db, "p", "c", seen);
    expect(rows(db, "listing")).toEqual([]);
    enqueueListingMatch(db, "p", "a", seen); enqueueListingMatch(db, "p", "b", seen);
    db.prepare("INSERT INTO hidden_companies(profile_id,company_key,company,hidden_at) VALUES('p','acme','Acme',?)").run(seen);
    await tick(db, "w", () => new Date(tuesday), send);
    expect(send).not.toHaveBeenCalled();
    expect(rows(db, "top")).toEqual([{ pid: "p", sent: 1, error: "No longer eligible" }]);

    const daily = setup(), digest = sender();
    addProfile(daily, "p");
    addListing(daily, "a"); addListing(daily, "c", "Role c", "Globex");
    for (const id of "ac") { match(daily, "p", id, 80); enqueueListingMatch(daily, "p", id, seen); }
    daily.prepare("INSERT INTO hidden_listings(profile_id,listing_id,hidden_at) VALUES('p','c',?)").run(seen);
    await tick(daily, "w", () => new Date(tuesday), digest);
    expect(digest.mock.calls.map(call => labels(call[2]))).toEqual([["Role a · 80% match"]]);
  });

  it("leaves hidden listings out of the email filter preview", () => {
    const db = setup();
    addProfile(db, "p");
    addListing(db, "a"); addListing(db, "b", "Role b", "Globex Ltd");
    for (const id of "ab") match(db, "p", id, 80);
    expect(alertPreview(db, "p", {}, new Date(tuesday))).toMatchObject({ matching: 2, emailed: 2 });
    db.prepare("INSERT INTO hidden_companies(profile_id,company_key,company,hidden_at) VALUES('p','globex','Globex',?)").run(seen);
    expect(alertPreview(db, "p", {}, new Date(tuesday))).toEqual({ days: 7, matching: 1, emailed: 1, examples: ["Role a"] });
  });
});

describe("activity report", () => {
  const first = "2026-12-01T09:00:00.000Z";
  function withApps(changes: Changes = {}, created = old) {
    const db = setup();
    addProfile(db, "p", { frequency: "instant", followUpDays: 365, reportFrequency: "monthly", ...changes }, created);
    db.prepare("INSERT INTO sources(id,config_key,config,next_poll_at) VALUES('s','gh','{\"provider\":\"greenhouse\",\"slug\":\"acme\"}',?)").run(old);
    for (const [id, company, stage, applied, answered] of [["1", "Acme", "Interviewing", "2026-11-03T10:00:00.000Z", "2026-11-07T10:00:00.000Z"],
      ["2", "Acme Inc", "Rejected", "2026-11-04T10:00:00.000Z", "2026-11-06T10:00:00.000Z"], ["3", "Globex", "Applied", "2026-11-05T10:00:00.000Z", null],
      ["4", "Initech", "Applied", "2026-10-05T10:00:00.000Z", null]] as const) {
      addListing(db, "l" + id, "Role " + id, company, applied);
      db.prepare("INSERT INTO origins(source_id,external_id,listing_id,url) VALUES('s',?,?,?)").run(id, "l" + id, "https://example.com/" + id);
      db.prepare("INSERT INTO applications(id,profile_id,listing_id,stage,details,created_at,moved_at) VALUES(?,?,?,?,'{}',?,?)").run("a" + id, "p", "l" + id, stage, applied, applied);
      db.prepare(`INSERT INTO transitions(id,application_id,"from","to",actor,at) VALUES(?,?,NULL,'Applied','user',?)`).run("t" + id, "a" + id, applied);
      if (answered) db.prepare(`INSERT INTO transitions(id,application_id,"from","to",actor,at) VALUES(?,?,'Applied',?,'user',?)`).run("r" + id, "a" + id, stage, answered);
    }
    return db;
  }

  it("emails last month's report on the 1st from the digest time, once", async () => {
    const db = withApps(), send = sender();
    await tick(db, "w", () => new Date("2026-12-01T08:59:00.000Z"), send);
    expect(rows(db, "report")).toEqual([]);
    await tick(db, "w", () => new Date(first), send);
    await tick(db, "w", () => new Date("2026-12-02T09:00:00.000Z"), send);
    expect(send.mock.calls.map(call => call[2]).filter(mail => mail.subject.endsWith("report"))).toEqual([{ subject: "Your November 2026 Shortlist report", items: [
      { label: "3 applications · 2 responses (67% heard back) · 1 interview · 0 offers" },
      { label: "Typical wait for a response: 3 days" },
      { label: "Best source: Greenhouse · 2 of 3 applications heard back (67%)" },
      { label: "Top companies: Acme (2), Globex (1)" },
      { label: "0 upcoming events in the next 7 days" }] }]);
  });

  it("sends nothing late, before the profile existed, or when set to weekly or off", async () => {
    for (const [changes, created, at] of [[{}, old, "2026-12-08T09:00:00.000Z"], [{}, "2026-12-01T09:30:00.000Z", "2026-12-02T09:00:00.000Z"],
      [{ reportFrequency: "weekly" }, old, first], [{ reportFrequency: "off" }, old, first]] as const) {
      const db = withApps(changes, created), send = sender();
      await tick(db, "w", () => new Date(at), send);
      expect(rows(db, "report"), JSON.stringify(changes)).toEqual([]);
    }
    // Held back until the next month (mail was down): dropped, not sent a month late.
    const db = withApps({ reportFrequency: "monthly" }), send = sender();
    await tick(db, "w", () => new Date(first), send, () => false);
    await tick(db, "w", () => new Date("2027-01-08T09:00:00.000Z"), send);
    expect(rows(db, "report")).toEqual([{ pid: "p", sent: 1, error: "No longer eligible" }]);
  });

  it("replaces the weekly summary by default, and drops a queued summary once switched to monthly", async () => {
    const db = withApps({ reportFrequency: "weekly" }), send = sender();
    await tick(db, "w", () => new Date("2026-12-14T09:00:00.000Z"), send, () => false);
    expect(rows(db, "summary")).toHaveLength(1);
    db.prepare("UPDATE profiles SET settings=json_remove(settings,'$.preferences.reportFrequency')").run();
    await tick(db, "w", () => new Date("2026-12-14T09:01:00.000Z"), send);
    expect(send).not.toHaveBeenCalled();
    expect(rows(db, "summary")).toEqual([{ pid: "p", sent: 1, error: "No longer eligible" }]);
  });

  it("combines reports for profiles sharing an address", async () => {
    const db = withApps(), send = sender();
    addProfile(db, "q", { frequency: "instant", reportFrequency: "monthly" }, "2026-11-02T10:00:00.000Z");
    await tick(db, "w", () => new Date(first), send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(labels(send.mock.calls[0]![2]).filter(label => label.startsWith("# ") || label.includes("applications ·"))).toEqual([
      "# P", "3 applications · 2 responses (67% heard back) · 1 interview · 0 offers", "# Q", "0 applications · 0 responses · 0 interviews · 0 offers"]);
  });
});

describe("which postings are emailed, and how often", () => {
  const instant = { frequency: "instant" };
  function add(db: Database.Database, id: string, title: string, company: string, opportunity: string | null, score = 74, pid = "p", at = seen) {
    addListing(db, id, title, company, at);
    db.prepare("UPDATE listings SET opportunity=?,location='India' WHERE id=?").run(opportunity, id);
    match(db, pid, id, score, at);
    enqueueListingMatch(db, pid, id, at);
  }
  const looksFor = (db: Database.Database, ...types: string[]) =>
    db.prepare("UPDATE profiles SET settings=json_set(settings,'$.opportunities',json(?))").run(JSON.stringify(types));
  const at = (minutes: number) => () => new Date(Date.parse(tuesday) + minutes * 60_000);

  it("never emails a student jobs that state no type, but does when the title names one", async () => {
    const db = setup(), send = sender();
    addProfile(db, "p", { ...instant, watchCompanies: ["Google"] }); looksFor(db, "internship", "research");
    add(db, "1", "Custom Software Engineer", "Tekwissen India", null);
    add(db, "2", "VB.net Developer", "TRS Forms & Services Pvt Ltd", null);
    add(db, "3", "Software Engineer", "Google", null, 90);
    add(db, "4", "Data Analyst", "Acme", "full-time", 90);
    expect(rows(db, "listing")).toEqual([]);
    expect(rows(db, "watch")).toEqual([]);
    add(db, "5", "Software Engineer Intern", "Acme", null);
    await tick(db, "w", at(0), send);
    expect(send.mock.calls.map(call => call[2].subject)).toEqual(["New posting: Software Engineer Intern at Acme"]);
  });

  it("treats a job with no stated type as full-time for profiles open to it", async () => {
    const db = setup(), send = sender();
    addProfile(db, "p", instant); looksFor(db, "full-time");
    add(db, "1", "Custom Software Engineer", "Tekwissen India", null);
    await tick(db, "w", at(0), send);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("drops unwanted types already waiting, from instant emails, digests and top matches", async () => {
    for (const changes of [instant, { dailyTopMatches: true }]) {
      const db = setup(), send = sender();
      addProfile(db, "p", changes);
      add(db, "1", "Custom Software Engineer", "Tekwissen India", null);
      expect(rows(db, "listing")).toHaveLength(1);
      looksFor(db, "internship");
      await tick(db, "w", at(0), send);
      expect(send).not.toHaveBeenCalled();
    }
  });

  it("bundles instant emails and lists a posting with two ids once", async () => {
    const db = setup(), send = sender();
    addProfile(db, "p", instant); looksFor(db, "internship");
    add(db, "1", "SDE Intern", "Tekwissen India", "internship", 74);
    add(db, "2", "SDE Intern", "Tekwissen India Pvt Ltd", "internship", 74);
    add(db, "3", "ML Intern", "Acme", "internship", 88);
    await tick(db, "w", at(0), send);
    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0]![2];
    expect(mail.subject).toBe("2 new postings that match you");
    expect(mail.items.map(item => item.label.split(" at ")[0])).toEqual(["ML Intern", "SDE Intern"]);
    await tick(db, "w", at(1), send);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not email a repost within a month, in instant emails or digests, and does after", async () => {
    for (const changes of [instant, {}]) {
      const db = setup(), send = sender();
      addProfile(db, "p", changes); looksFor(db, "internship");
      add(db, "1", "SDE Intern", "Acme", "internship");
      await tick(db, "w", at(0), send);
      add(db, "2", "SDE Intern", "Acme", "internship", 74, "p", "2026-12-08T12:00:00.000Z");
      await tick(db, "w", at(2 * 1440), send);
      expect(send).toHaveBeenCalledTimes(1);
      add(db, "3", "SDE Intern", "Acme", "internship", 74, "p", "2027-01-20T12:00:00.000Z");
      await tick(db, "w", at(45 * 1440), send);
      expect(send).toHaveBeenCalledTimes(2);
    }
  });

  it("names the watched company and counts the rest", async () => {
    const db = setup(), send = sender();
    addProfile(db, "p", { ...instant, watchCompanies: ["Google"] }); looksFor(db, "internship");
    add(db, "1", "SDE Intern", "Google", "internship", 74);
    add(db, "2", "ML Intern", "Acme", "internship", 88);
    await tick(db, "w", at(0), send);
    expect(send.mock.calls.map(call => call[2].subject)).toEqual(["New at Google: SDE Intern and 1 more"]);
  });
});
