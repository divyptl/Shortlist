import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { createSource, saveProfile } from "../data/profiles";
import { interval, syncSource } from "./sync";

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb> };
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; });
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
const posting = (id: number) => ({ id: String(id), name: "Engineer " + id, company: { identifier: "Acme", name: "Acme" },
  releasedDate: "2026-12-01T00:00:00.000Z", location: { fullLocation: "Pune, India", country: "in", remote: false } });

/** A fake SmartRecruiters company: `total` postings, of which `listed` are returned, and descriptions for `described` ids. */
function smartrecruiters(board: { listed: number[]; total: number; described: Set<string> }) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input)); const id = url.pathname.match(/postings\/(\d+)$/)?.[1];
    if (id) return json({ jobAd: { sections: { jobDescription: { text: board.described.has(id) ? "<p>Use Python and SQL.</p>" : "" } } } });
    const offset = Number(url.searchParams.get("offset"));
    return json({ offset, limit: 100, totalFound: board.total, content: board.listed.slice(offset, offset + 100).map(posting) });
  });
}
async function sync(id: string, fetcher: typeof fetch) {
  state.shortlistDatabase!.prepare("UPDATE sources SET next_poll_at='2000-01-01T00:00:00.000Z'").run();
  const result = (await (await syncSource(id, fetcher)).json()).data;
  await new Promise(resolve => setTimeout(resolve, 5));
  return result;
}
function setup() {
  saveProfile({ name: "India", preferences: defaultPreferences("UTC"), opportunities: ["full-time"], roles: [], keywords: [], locations: [],
    companies: [], experience: [], minimumPay: null, remoteOnly: false });
  return createSource({ provider: "smartrecruiters", slug: "acme" });
}

it("closes a missing SmartRecruiters posting after a complete sync and polls the board hourly", async () => {
  const src = setup(); const board = { listed: [1, 2], total: 2, described: new Set<string>() };
  expect(await sync(src.id, smartrecruiters(board))).toEqual({ processed: 2, closed: 0 });
  const row = state.shortlistDatabase!.prepare("SELECT last_attempt_at, next_poll_at FROM sources WHERE id=?").get(src.id) as { last_attempt_at: string; next_poll_at: string };
  expect(Date.parse(row.next_poll_at) - Date.parse(row.last_attempt_at)).toBe(60 * 60000);
  board.listed = [1]; board.total = 1;
  expect(await sync(src.id, smartrecruiters(board))).toEqual({ processed: 1, closed: 1 });
});

it("closes nothing when the sync stopped at the page limit with postings left over", async () => {
  const src = setup(); const all = Array.from({ length: 1001 }, (_, i) => i + 1);
  const board = { listed: all, total: 1001, described: new Set<string>() };
  expect(await sync(src.id, smartrecruiters(board))).toEqual({ processed: 1000, closed: 0 });
  board.listed = all.slice(1); board.total = 1000 + 5;
  expect(await sync(src.id, smartrecruiters(board))).toEqual({ processed: 1000, closed: 0 });
  // Two syncs of 1,000 postings each: about 2 seconds alone, longer while the whole suite runs in parallel.
}, 30_000);

it("keeps a stored description when a later sync returns the posting without one", async () => {
  const src = setup(); const board = { listed: [1], total: 1, described: new Set(["1"]) };
  await sync(src.id, smartrecruiters(board));
  board.described.clear();
  await sync(src.id, smartrecruiters(board));
  expect(state.shortlistDatabase!.prepare("SELECT description, requirements FROM listings").get()).toEqual({ description: "Use Python and SQL.", requirements: '["Python","SQL"]' });
});

it("polls Adzuna every twelve hours, searches and feeds every six, company boards hourly", () => {
  expect(interval({ provider: "adzuna", country: "in", query: "engineer" }) / 3_600_000).toBe(12);
  expect(interval({ provider: "remotive" }) / 3_600_000).toBe(6);
  expect(interval({ provider: "greenhouse", slug: "stripe" }) / 3_600_000).toBe(1);
});

it("queues job emails for new postings only after the first sync, using the profile's email filters", async () => {
  const prefs = { ...defaultPreferences("UTC"), email: "me@example.com", alertTitles: ["SDE"], alertExclude: ["Senior"], alertMinScore: 50 };
  saveProfile({ name: "India", preferences: prefs, opportunities: ["full-time"], roles: [], keywords: [], locations: [],
    companies: [], experience: [], minimumPay: null, remoteOnly: false });
  const src = createSource({ provider: "smartrecruiters", slug: "acme" });
  const titles: Record<string, string> = { 1: "Software Engineer", 2: "SDE Intern", 3: "Senior SDE", 4: "Sales Development Executive", 5: "SWE, Payments" };
  let listed = ["1"];
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (/postings\/\d+$/.test(url.pathname)) return json({ jobAd: { sections: { jobDescription: { text: "" } } } });
    return json({ offset: 0, limit: 100, totalFound: listed.length, content: listed.map(id => ({ ...posting(Number(id)), name: titles[id] })) });
  });
  const db = state.shortlistDatabase!;
  const queued = () => (db.prepare(`SELECT l.title FROM deliveries d JOIN listings l ON l.id=json_extract(d.payload,'$.subject')
    WHERE d.kind='listing' ORDER BY l.title`).all() as { title: string }[]).map(r => r.title);
  await sync(src.id, fetcher);
  expect(queued()).toEqual([]);
  listed = ["1", "2", "3", "4", "5"];
  await sync(src.id, fetcher);
  const scores = db.prepare("SELECT l.title,m.score FROM matches m JOIN listings l ON l.id=m.listing_id").all() as { title: string; score: number }[];
  // The intern posting fails the full-time profile's type check, so it is below the minimum even though its title is wanted.
  expect(Object.fromEntries(scores.map(s => [s.title, s.score]))).toMatchObject({ "SDE Intern": 0, "SWE, Payments": 50, "Senior SDE": 50 });
  expect(queued()).toEqual(["SWE, Payments"]);
});

it("treats a lost connection as an outage, not a broken board, and retries those boards once a sync gets through", async () => {
  const src = setup(); const other = createSource({ provider: "smartrecruiters", slug: "other" });
  const offline = vi.fn(async () => { throw new TypeError("fetch failed", { cause: Object.assign(new Error("getaddrinfo ENOTFOUND api.smartrecruiters.com"), { code: "ENOTFOUND" }) }); });
  await sync(src.id, offline); await sync(other.id, offline);
  const read = (id: string) => state.shortlistDatabase!.prepare("SELECT last_error, consecutive_failures, backoff_until, failing_since, next_poll_at FROM sources WHERE id=?").get(id) as
    { last_error: string; consecutive_failures: number; backoff_until: string | null; failing_since: string | null; next_poll_at: string };
  const down = read(other.id);
  expect(down.last_error).toMatch(/couldn’t connect to the internet/);
  expect(down).toMatchObject({ consecutive_failures: 0, backoff_until: null, failing_since: null });
  expect(Date.parse(down.next_poll_at) - Date.now()).toBeLessThanOrEqual(10 * 60000);
  // The connection is back: the next successful sync makes the other board due straight away.
  const back = await syncSource(src.id, smartrecruiters({ listed: [1], total: 1, described: new Set() }));
  expect(back.status).toBe(200);
  expect(Date.parse(read(other.id).next_poll_at)).toBeLessThanOrEqual(Date.now());
});
