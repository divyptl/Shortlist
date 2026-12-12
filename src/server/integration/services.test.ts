import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { createSource, saveProfile } from "../data/profiles";
import { createApplication } from "../data/applications";
import { handleImport, handleExport } from "./portability";
import { authorize, session } from "./auth";
import { syncSource } from "./sync";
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
  expect(restored.applications).toEqual(phase4Backup.applications);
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
