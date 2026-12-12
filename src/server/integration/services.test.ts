import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { createSource, saveProfile } from "../data/profiles";
import { createApplication } from "../data/applications";
import { handleImport, handleExport } from "./portability";
import { authorize, session } from "./auth";
import { syncSource } from "./sync";
import { discoveryDefaults, enableDiscoveryDefaults } from "./discovery";
import phase4Backup from "./fixtures/phase4-backup.json";

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb> };
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; vi.unstubAllEnvs(); });
function profile() {
  return saveProfile({ name: "Research", preferences: defaultPreferences("UTC"), opportunities: ["research"],
    roles: [], keywords: [], locations: [], companies: [], experience: [], minimumPay: null, remoteOnly: false });
}
function upload(format: string, mode: string, text: string) {
  const form = new FormData();
  form.set("file", new Blob([text]), "tracker." + format);
  form.set("format", format);
  form.set("mode", mode);
  return handleImport(new Request("http://localhost/api/import", { method: "POST", body: form }));
}
it("imports a version-1 backup produced by the Phase 4 release", async () => {
  const body = JSON.stringify(phase4Backup);
  expect((await (await upload("json","preview",body)).json()).data.issueCount).toBe(0);
  expect((await upload("json","apply",body)).status).toBe(200);
  const restored = await (await handleExport(new Request("http://localhost/api/export"))).json();
  expect(restored.profiles[0].id).toBe(phase4Backup.profiles[0]!.id);
  // Applications from before follow-up tracking restore with no follow-up recorded.
  expect(restored.applications).toEqual(phase4Backup.applications.map(app => ({ ...app, followedUpAt: null })));
  expect((await (await upload("json","apply",body)).json()).data.toInsert).toBe(0);
});
it.each(["csv", "json"])("previews, restores and repeats a %s import", async format => {
  const p = profile();
  createApplication({ profileId: p.id, stage: "Saved", listing: { title: "=Example", company: "Lab",
    description: "", url: null, postedAt: null, pay: null, location: null, remote: null,
    experience: null, opportunity: "research" } });
  const file = await (await handleExport(new Request("http://localhost/api/export?format=" + format))).text();
  if (format === "csv") expect(file).toContain("'=Example");
  state.shortlistDatabase!.close();
  state.shortlistDatabase = openDb(":memory:");
  expect((await (await upload(format, "preview", file)).json()).data.issueCount).toBe(0);
  const count = () => state.shortlistDatabase!.prepare("SELECT count(*) AS n FROM applications").get();
  expect(count()).toEqual({ n: 0 });
  expect((await upload(format, "apply", file)).status).toBe(200);
  expect(count()).toEqual({ n: 1 });
  expect((await (await upload(format, "apply", file)).json()).data.toInsert).toBe(0);
});

it("rolls back an import with inconsistent application history", async () => {
  const p = profile();
  createApplication({ profileId: p.id, stage: "Saved", listing: { title: "Engineer", company: "Lab",
    description: "", url: null, postedAt: null, pay: null, location: null, remote: null,
    experience: null, opportunity: null } });
  const file = await (await handleExport(new Request("http://localhost/api/export"))).json();
  file.transitions = [];
  state.shortlistDatabase!.close();
  state.shortlistDatabase = openDb(":memory:");
  expect((await upload("json", "apply", JSON.stringify(file))).status).toBe(409);
  expect(state.shortlistDatabase.prepare("SELECT count(*) AS n FROM profiles").get()).toEqual({ n: 0 });
});

it("honors a manual source cooldown and ingests candidates with provenance", async () => {
  profile();
  const src = createSource({ provider: "greenhouse", slug: "acme" });
  const fetcher = vi.fn(async () => Response.json({ jobs: [{
    id: 123, title: "Research Engineer", location: { name: "Berlin" },
    absolute_url: "https://example.com/jobs/123", content: "<p>Research</p>",
  }] }));
  expect((await syncSource(src.id, fetcher)).status).toBe(200);
  expect((await syncSource(src.id, fetcher)).status).toBe(429);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(state.shortlistDatabase!.prepare("SELECT COUNT(*) AS n FROM origins JOIN matches USING(listing_id)").get()).toEqual({ n: 1 });
});

it("closes a board listing only after a full sync no longer returns it, and reopens it when it returns", async () => {
  profile();
  const db = state.shortlistDatabase!;
  const src = createSource({ provider: "greenhouse", slug: "acme" });
  const job = (id: number) => ({ id, title: "Research Engineer " + id, location: { name: "Berlin" }, absolute_url: "https://example.com/jobs/" + id, content: "" });
  let jobs = [job(1), job(2)];
  const fetcher = vi.fn(async () => Response.json({ jobs }));
  const sync = async () => {
    db.prepare("UPDATE sources SET next_poll_at='2000-01-01T00:00:00.000Z'").run();
    return (await (await syncSource(src.id, fetcher)).json()).data;
  };
  const closed = () => db.prepare("SELECT title FROM listings WHERE closed_at IS NOT NULL ORDER BY title").all();
  expect(await sync()).toEqual({ processed: 2, closed: 0 });
  await new Promise(resolve => setTimeout(resolve, 5));
  jobs = [job(1)];
  expect(await sync()).toEqual({ processed: 1, closed: 1 });
  expect(closed()).toEqual([{ title: "Research Engineer 2" }]);
  await new Promise(resolve => setTimeout(resolve, 5));
  jobs = [job(1), job(2)];
  await sync();
  expect(closed()).toEqual([]);
});

it("never closes a listing that also came from a feed or search", async () => {
  profile();
  const db = state.shortlistDatabase!;
  const board = createSource({ provider: "greenhouse", slug: "acme" });
  const feed = createSource({ provider: "remotive" });
  const listingId = randomUUID();
  db.prepare(`INSERT INTO listings(id,canonical_key,title,company,description,first_seen_at,last_seen_at)
    VALUES(?,'k','Engineer','Acme','','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')`).run(listingId);
  db.prepare("INSERT INTO origins(source_id,external_id,listing_id,url) VALUES(?,?,?,?)").run(board.id, "1", listingId, "https://example.com/1");
  db.prepare("INSERT INTO origins(source_id,external_id,listing_id,url) VALUES(?,?,?,?)").run(feed.id, "1", listingId, "https://example.com/1");
  expect((await (await syncSource(board.id, vi.fn(async () => Response.json({ jobs: [] })))).json()).data).toEqual({ processed: 0, closed: 0 });
  expect(db.prepare("SELECT closed_at FROM listings WHERE id=?").get(listingId)).toEqual({ closed_at: null });
});

it("authenticates same-origin writes and invalidates the signed cookie on logout", async () => {
  vi.stubEnv("TRACKER_PASSWORD", "local-test-password");
  const url = "http://localhost/api/session";
  const login = await session(new Request(url, { method: "POST", body: JSON.stringify({ password: "local-test-password" }) }));
  expect(login.status).toBe(200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  expect(authorize(new Request(url, { headers: { cookie } }))).toBeNull();
  expect(authorize(new Request(url, { method: "POST", headers: {
    cookie, host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000",
  } }))).toBeNull();
  expect(authorize(new Request(url, { method: "POST", headers: { cookie, origin: "http://elsewhere.example" } }))?.status).toBe(403);
  expect((await session(new Request(url, { method: "DELETE", headers: { cookie } }))).status).toBe(204);
  expect(authorize(new Request(url, { headers: { cookie } }))?.status).toBe(401);
});

describe("discovery defaults", () => {
  const base = { preferences: defaultPreferences("UTC"), opportunities: ["internship" as const], roles: [], keywords: [], locations: [],
    companies: [], experience: [], minimumPay: null, remoteOnly: false };
  const boards = new Set(["greenhouse", "lever", "ashby"]);
  const providers = (result: ReturnType<typeof enableDiscoveryDefaults>) => result.sources.map(source => source.config.provider).filter(p => !boards.has(p)).sort();
  it("enables Remotive and Arbeitnow, and explains how to add Adzuna", () => {
    const p = saveProfile({ ...base, name: "Berlin", countries: ["DE"] });
    const result = enableDiscoveryDefaults(p.id, {});
    expect(providers(result)).toEqual(["arbeitnow", "remotive"]);
    expect(result.sources.every(source => source.enabled && source.lastAttemptAt === null)).toBe(true);
    expect(result.skipped).toEqual([{ provider: "adzuna", reason: "Set ADZUNA_APP_ID and ADZUNA_APP_KEY in .env and restart to add Adzuna." }]);
    expect(providers(enableDiscoveryDefaults(p.id, {}))).toEqual(["arbeitnow", "remotive"]);
    // Internship starter boards in Europe come along, and repeating the call reuses them.
    const companyBoards = result.sources.filter(source => boards.has(source.config.provider));
    expect(companyBoards.map(source => source.config)).toContainEqual({ provider: "greenhouse", slug: "celonis" });
    expect(enableDiscoveryDefaults(p.id, {}).sources.filter(source => boards.has(source.config.provider)).length).toBe(companyBoards.length);
  });
  it("adds Adzuna for the profile country and role when keys exist, and skips Arbeitnow outside Europe", () => {
    const p = saveProfile({ ...base, name: "Pune", countries: ["IN"], roles: ["Data analyst"] });
    const result = enableDiscoveryDefaults(p.id, { ADZUNA_APP_ID: "id", ADZUNA_APP_KEY: "key" });
    expect(result.sources.map(source => source.config)).toContainEqual({ provider: "adzuna", country: "in", query: "Data analyst" });
    expect(result.skipped.map(skip => skip.provider)).toEqual(["arbeitnow"]);
    expect(discoveryDefaults({ ...p, countries: ["KE"] }, { ADZUNA_APP_ID: "id", ADZUNA_APP_KEY: "key" }).skipped.map(s => s.reason))
      .toContain("Adzuna does not cover this profile's countries.");
    expect(discoveryDefaults({ ...p, countries: [], roles: [] }, { ADZUNA_APP_ID: "id", ADZUNA_APP_KEY: "key" }).configs)
      .toContainEqual({ provider: "adzuna", country: "us", query: "intern" });
  });
  it("leaves a source the user paused alone", () => {
    const remotive = createSource({ provider: "remotive" });
    state.shortlistDatabase!.prepare("UPDATE sources SET enabled=0 WHERE id=?").run(remotive.id);
    const p = saveProfile({ ...base, name: "Remote", countries: [], remoteOnly: true });
    const result = enableDiscoveryDefaults(p.id, {});
    expect(providers(result)).toEqual(["arbeitnow"]);
    expect(result.skipped).toContainEqual({ provider: "remotive", reason: "Paused in Job sources. Enable it there to include it." });
  });
});
