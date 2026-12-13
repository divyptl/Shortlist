import { afterEach, beforeEach, expect, it } from "vitest";
import { openDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { createSource, enableSource, listSources, saveProfile } from "../data/profiles";
import { assertNewProgram, listPrograms, setProgramDeadline } from "../data/programs";
import { syncSource } from "./sync";

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb> };
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; });

const db = () => state.shortlistDatabase!;
const url = "https://iitk.ac.in/ooa/surge/";
const config = { provider: "program" as const, url, name: "SURGE summer research program", institute: "IIT Kanpur", country: "IN" };
const intro = "SURGE invites undergraduate students from institutes across India to spend about eight weeks doing research with faculty members at IIT Kanpur every summer.";
const publicHost = async () => ["14.139.38.5"];
let page = "";
const site = (async () => new Response(`<html><body>${page}</body></html>`, { headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
const status = (code: number) => (async () => new Response("no", { status: code })) as unknown as typeof fetch;
async function sync(id: string, fetcher: typeof fetch = site) {
  db().prepare("UPDATE sources SET next_poll_at='2000-01-01T00:00:00.000Z', backoff_until=NULL WHERE id=?").run(id);
  return (await syncSource(id, fetcher, publicHost)).status;
}
const listing = () => db().prepare("SELECT title, company, opportunity, experience, country, posted_at AS postedAt, first_seen_at AS firstSeenAt FROM listings").get() as Record<string, string>;
const deliveries = () => db().prepare("SELECT profile_id AS profile, kind, json_extract(payload,'$.lines') AS lines FROM deliveries ORDER BY profile_id").all();
function profile(name: string, opportunities: ("internship" | "research" | "full-time")[]) {
  return saveProfile({ name, preferences: { ...defaultPreferences("UTC"), email: name.toLowerCase() + "@example.com" }, opportunities,
    roles: [], keywords: [], locations: [], countries: ["IN"], companies: [], experience: [], minimumPay: null, remoteOnly: false });
}

it("lists a program in Jobs as a student opportunity, and emails only new text about applications or dates", async () => {
  const intern = profile("Intern", ["internship"]);
  profile("Engineer", ["full-time"]);
  const source = createSource(config);
  page = `<h1>SURGE 2026</h1><p>${intro}</p><p>Applications are closed.</p><footer>13-12-2026</footer>`;
  expect(await sync(source.id)).toBe(200);
  const first = listing();
  expect(first).toMatchObject({ title: config.name, company: "IIT Kanpur", opportunity: "research", experience: "student", country: "IN" });
  expect(first.postedAt).toBe(first.firstSeenAt);
  expect(deliveries()).toEqual([]);

  // Only the footer's date changed: nothing to report.
  page = page.replace("13-12-2026", "14-12-2026");
  expect(await sync(source.id)).toBe(200);
  expect(listing().postedAt).toBe(first.postedAt);
  expect(listPrograms()[0]).toMatchObject({ changes: [], changedAt: first.postedAt });
  expect(deliveries()).toEqual([]);

  page = page.replace("<p>Applications are closed.</p>", "<p>Applications for SURGE 2027 are open until 28 February 2027.</p>");
  expect(await sync(source.id)).toBe(200);
  expect(Date.parse(listing().postedAt!)).toBeGreaterThan(Date.parse(first.postedAt!));
  expect(listPrograms()[0]).toMatchObject({ source: { id: source.id }, changes: ["Applications for SURGE 2027 are open until 28 February 2027."], changedAt: listing().postedAt });
  expect(deliveries()).toEqual([{ profile: intern.id, kind: "program", lines: '["Applications for SURGE 2027 are open until 28 February 2027."]' }]);
  expect(db().prepare("SELECT count(*) AS n FROM listings").get()).toEqual({ n: 1 });
});

it("explains why a page can't be read, and never removes a failing program on its own", async () => {
  const source = createSource(config);
  expect(await sync(source.id, status(404))).toBe(503);
  expect(listSources()[0]!.lastError).toBe("This page wasn’t found. Check the link, or remove this program.");
  expect(await sync(source.id, status(403))).toBe(503);
  expect(listSources()[0]!.lastError).toBe("This website refused Shortlist’s visit. Check the page yourself, or try another page for the program.");
  const pdf = (async () => new Response("%PDF", { headers: { "content-type": "application/pdf" } })) as unknown as typeof fetch;
  expect(await sync(source.id, pdf)).toBe(503);
  expect(listSources()[0]!.lastError).toBe("This link is a PDF. Use the program's web page that links to it instead.");
  db().prepare("UPDATE sources SET failing_since='2026-01-01T00:00:00.000Z'").run();
  const { pruneFailingSources } = await import("./prune");
  expect(pruneFailingSources()).toEqual([]);
});

it("refuses a second program for the same page and keeps deadlines only on programs", () => {
  const source = createSource(config);
  expect(() => assertNewProgram("https://IITK.ac.in/ooa/surge#apply")).toThrow("already watched");
  expect(() => assertNewProgram("http://iitk.ac.in/ooa/surge/")).toThrow("already watched");
  expect(() => assertNewProgram("https://iitk.ac.in/ooa/surge/apply")).not.toThrow();
  expect(setProgramDeadline(source.id, "2027-02-28").source.deadline).toBe("2027-02-28");
  expect(listSources()[0]!.deadline).toBe("2027-02-28");
  expect(setProgramDeadline(source.id, null).source.deadline).toBeNull();
  const board = createSource({ provider: "greenhouse", slug: "acme" });
  expect(() => setProgramDeadline(board.id, "2027-02-28")).toThrow("Program not found");
  enableSource(source.id, false);
  expect(listPrograms().map(program => program.source.enabled)).toEqual([false]);
});
