import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { saveProfile } from "./profiles";
import { bestSource, monthBounds, monthlyReport, monthlyReportGet, previousMonth } from "./reports";

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb> };
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; vi.useRealTimers(); });
const db = () => state.shortlistDatabase!;
let n = 0;

function profile(timezone = "UTC") {
  return saveProfile({ name: "Search", preferences: defaultPreferences(timezone), opportunities: ["full-time"], roles: [], keywords: [],
    locations: [], companies: [], experience: [], minimumPay: null, remoteOnly: false }).id;
}
function source(provider: string) {
  const id = "s" + ++n;
  db().prepare("INSERT INTO sources(id,config_key,config,next_poll_at) VALUES(?,?,?,?)").run(id, id, JSON.stringify({ provider, slug: "x" }), "2026-01-01T00:00:00.000Z");
  return id;
}
function listing(company: string, seen = "2026-01-01T00:00:00.000Z", sources: string[] = []) {
  const id = "l" + ++n;
  db().prepare("INSERT INTO listings(id,canonical_key,title,company,description,first_seen_at,last_seen_at) VALUES(?,?,'Role',?,'',?,?)").run(id, id, company, seen, seen);
  for (const s of sources) db().prepare("INSERT INTO origins(source_id,external_id,listing_id,url) VALUES(?,?,?,?)").run(s, id, id, "https://example.com/" + id);
  return id;
}
const match = (pid: string, lid: string, score: number) => db().prepare("INSERT INTO matches(profile_id,listing_id,score,reasons,matched_at,sort_at) VALUES(?,?,?,'[]',?,?)")
  .run(pid, lid, score, "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z");
/** An application with its stage history: [stage, at] pairs, the first from no stage. */
function app(pid: string, lid: string, history: [string, string][]) {
  const id = "a" + ++n;
  const last = history.at(-1)!;
  db().prepare("INSERT INTO applications(id,profile_id,listing_id,stage,details,created_at,moved_at) VALUES(?,?,?,?,'{}',?,?)").run(id, pid, lid, last[0], history[0]![1], last[1]);
  history.forEach(([stage, at], i) => db().prepare(`INSERT INTO transitions(id,application_id,"from","to",actor,at) VALUES(?,?,?,?,'user',?)`)
    .run("t" + ++n, id, i ? history[i - 1]![0] : null, stage, at));
  return id;
}

describe("monthly report", () => {
  it("counts the month's applications, who heard back and how fast, by stage, source and company", () => {
    const p = profile(), gh = source("greenhouse"), lv = source("lever"), adz = source("adzuna"), odd = source("retired-board");
    app(p, listing("Acme Inc.", undefined, [gh, lv]), [["Saved", "2026-10-20T00:00:00.000Z"], ["Applied", "2026-11-02T00:00:00.000Z"], ["Interviewing", "2026-11-06T00:00:00.000Z"], ["Offer", "2026-11-20T00:00:00.000Z"]]);
    app(p, listing("ACME", undefined, [gh]), [["Applied", "2026-11-03T00:00:00.000Z"], ["Rejected", "2026-11-05T00:00:00.000Z"]]);
    app(p, listing("Globex", undefined, [gh]), [["Applied", "2026-11-10T00:00:00.000Z"], ["Ghosted", "2026-11-28T00:00:00.000Z"]]);
    app(p, listing("Initech", undefined, [odd]), [["Applied", "2026-11-11T00:00:00.000Z"], ["Online Assessment", "2026-12-03T00:00:00.000Z"]]);
    // Added straight at Interviewing: a response, but no measurable wait.
    app(p, listing("Hooli"), [["Interviewing", "2026-11-15T00:00:00.000Z"]]);
    // Not applications this month: still saved, withdrawn before applying, applied earlier or later.
    app(p, listing("Saved Co"), [["Saved", "2026-11-04T00:00:00.000Z"]]);
    app(p, listing("Quit Co"), [["Saved", "2026-11-04T00:00:00.000Z"], ["Withdrawn", "2026-11-05T00:00:00.000Z"]]);
    app(p, listing("Earlier Co", undefined, [adz]), [["Applied", "2026-10-30T00:00:00.000Z"], ["Interviewing", "2026-11-12T00:00:00.000Z"]]);
    app(p, listing("Later Co"), [["Applied", "2026-12-01T00:00:00.000Z"]]);
    // Another profile's work never counts.
    app(profile(), listing("Other"), [["Applied", "2026-11-05T00:00:00.000Z"], ["Offer", "2026-11-06T00:00:00.000Z"]]);
    // Strong matches: first seen in November at 70% or more, once per listing and board.
    for (const [score, seen, sources] of [[70, "2026-11-01T00:00:00.000Z", [gh, lv]], [90, "2026-11-30T23:59:59.000Z", [adz]],
      [69, "2026-11-10T00:00:00.000Z", [adz]], [95, "2026-10-31T23:59:59.000Z", [adz]], [80, "2026-11-10T00:00:00.000Z", []]] as const) {
      match(p, listing("Board Co", seen, [...sources]), score);
    }
    const report = monthlyReport(p, "2026-11", "UTC");
    expect(report).toEqual({
      month: "2026-11", applications: 5, responses: 4, responseRate: 0.8, interviews: 3, offers: 1, medianDaysToResponse: 4,
      byStage: [{ stage: "Online Assessment", count: 1 }, { stage: "Interviewing", count: 1 }, { stage: "Offer", count: 1 }, { stage: "Rejected", count: 1 }, { stage: "Ghosted", count: 1 }],
      bySource: [
        { provider: "greenhouse", label: "Greenhouse", applications: 3, responses: 2, strongMatches: 1 },
        { provider: "manual", label: "Added by you", applications: 2, responses: 2, strongMatches: 1 },
        { provider: "lever", label: "Lever", applications: 1, responses: 1, strongMatches: 1 },
        { provider: "adzuna", label: "Adzuna", applications: 0, responses: 0, strongMatches: 1 },
      ],
      topCompanies: [{ company: "Acme Inc.", applications: 2 }, { company: "Globex", applications: 1 }, { company: "Hooli", applications: 1 }, { company: "Initech", applications: 1 }],
    });
    // Greenhouse is the only source with 3 applications, so it wins on response rate.
    expect(bestSource(report)).toMatchObject({ provider: "greenhouse", byRate: true });
  });

  it("is empty for a quiet month and falls back to the busiest source below 3 applications", () => {
    const p = profile();
    expect(monthlyReport(p, "2026-11", "UTC")).toEqual({ month: "2026-11", applications: 0, responses: 0, responseRate: null, interviews: 0, offers: 0,
      medianDaysToResponse: null, byStage: [], bySource: [], topCompanies: [] });
    expect(bestSource(monthlyReport(p, "2026-11", "UTC"))).toBeNull();
    const lv = source("lever");
    app(p, listing("A", undefined, [lv]), [["Applied", "2026-11-02T00:00:00.000Z"]]);
    app(p, listing("B", undefined, [lv]), [["Applied", "2026-11-02T00:00:00.000Z"], ["Rejected", "2026-11-03T12:00:00.000Z"]]);
    app(p, listing("C"), [["Applied", "2026-11-02T00:00:00.000Z"], ["Interviewing", "2026-11-03T00:00:00.000Z"]]);
    const report = monthlyReport(p, "2026-11", "UTC");
    expect(report.medianDaysToResponse).toBe(1.3);
    expect(bestSource(report)).toMatchObject({ provider: "lever", applications: 2, byRate: false });
  });

  it("uses month bounds at local midnight in the profile's time zone", () => {
    const p = profile("Asia/Kolkata");
    app(p, listing("Late"), [["Applied", "2026-11-30T19:00:00.000Z"]]);
    app(p, listing("Early"), [["Applied", "2026-10-31T18:29:00.000Z"]]);
    expect(monthlyReport(p, "2026-12", "Asia/Kolkata").applications).toBe(1);
    expect(monthlyReport(p, "2026-11", "Asia/Kolkata").applications).toBe(0);
    expect(monthlyReport(p, "2026-10", "Asia/Kolkata").applications).toBe(1);
    expect(monthlyReport(p, "2026-11", "UTC").applications).toBe(1);
  });

  it("finds month bounds across daylight saving and the year end", () => {
    expect(monthBounds("2026-03", "America/New_York")).toEqual({ start: "2026-03-01T05:00:00.000Z", end: "2026-04-01T04:00:00.000Z" });
    expect(monthBounds("2026-12", "UTC")).toEqual({ start: "2026-12-01T00:00:00.000Z", end: "2027-01-01T00:00:00.000Z" });
    expect(previousMonth("2027-01-01T03:00:00.000Z", "UTC")).toBe("2026-12");
    expect(previousMonth("2027-01-01T03:00:00.000Z", "America/New_York")).toBe("2026-11");
  });
});

describe("monthly report endpoint", () => {
  const get = (query: string) => monthlyReportGet(new Request("http://127.0.0.1:3000/api/reports/monthly?" + query), { params: Promise.resolve({}) });

  it("defaults to last month in the profile's time zone and validates the query", async () => {
    vi.useFakeTimers({ now: new Date("2027-01-01T03:00:00.000Z"), toFake: ["Date"] });
    const p = profile("America/New_York");
    app(p, listing("Acme"), [["Applied", "2026-11-15T00:00:00.000Z"]]);
    const response = await get("profileId=" + p);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).data).toMatchObject({ month: "2026-11", applications: 1 });
    expect((await (await get(`profileId=${p}&month=2026-12`)).json()).data).toMatchObject({ month: "2026-12", applications: 0 });
    for (const query of [`profileId=${p}&month=2026-13`, `profileId=${p}&month=2026-1`, "profileId=nope"]) expect((await get(query)).status, query).toBe(400);
    // Years whose month bounds a Date cannot hold are a validation error, not an unavailable workspace.
    for (const month of ["0000-01", "0099-12", "0100-01", "1000-01", "1969-12", "9999-12"]) expect((await get(`profileId=${p}&month=${month}`)).status, month).toBe(400);
    for (const month of ["1970-01", "9998-12"]) expect((await (await get(`profileId=${p}&month=${month}`)).json()).data, month).toMatchObject({ month, applications: 0 });
    expect((await get("profileId=1a000000-0000-4000-8000-000000000009")).status).toBe(404);
  });
});
