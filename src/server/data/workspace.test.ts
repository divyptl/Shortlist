import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { watchPut, workspaceGet, workspacePatch } from "./handlers";
import { getProfile, getWorkspace, getWorkspaceSettings, saveProfile, setAutoSources, setWorkspaceSettings } from "./profiles";

const maintain = vi.hoisted(() => vi.fn(() => ({ ran: true, added: [], skipped: [] })));
vi.mock("../integration/discovery", async original => ({ ...await original<typeof import("../integration/discovery")>(), autoMaintainSources: maintain }));

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb> };
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); maintain.mockClear(); });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; vi.unstubAllEnvs(); });

const url = "http://127.0.0.1:3000/api/workspace";
const context = { params: Promise.resolve({}) };
const get = async () => (await (await workspaceGet(new Request(url), context)).json()).data;
const patch = (body: unknown) => workspacePatch(new Request(url, { method: "PATCH", body: typeof body === "string" ? body : JSON.stringify(body),
  headers: { "content-type": "application/json" } }), context);
const settings = {
  name: "Interns", opportunities: ["internship" as const], roles: [], keywords: [], locations: [], companies: [], experience: [],
  minimumPay: null, remoteOnly: false, preferences: defaultPreferences("UTC"),
};

describe("workspace settings", () => {
  it("reads both switches, on by default", async () => {
    expect(await get()).toEqual({ activeProfileId: null, autoSources: true, combineEmails: true, pruneFailing: true });
    expect(Object.keys(getWorkspace())).toEqual(["activeProfileId"]);
  });

  it("changes only the settings sent", async () => {
    const off = await patch({ combineEmails: false });
    expect(off.status).toBe(200);
    expect((await off.json()).data).toEqual({ activeProfileId: null, autoSources: true, combineEmails: false, pruneFailing: true });
    expect(maintain).not.toHaveBeenCalled();
    expect((await (await patch({ autoSources: false })).json()).data).toMatchObject({ autoSources: false, combineEmails: false, pruneFailing: true });
    expect(maintain).not.toHaveBeenCalled();
    expect((await (await patch({ combineEmails: true, autoSources: false })).json()).data).toMatchObject({ autoSources: false, combineEmails: true, pruneFailing: true });
    expect(await get()).toMatchObject({ autoSources: false, combineEmails: true, pruneFailing: true });
    expect((await (await patch({ pruneFailing: false })).json()).data).toMatchObject({ autoSources: false, combineEmails: true, pruneFailing: false });
    expect(await get()).toMatchObject({ pruneFailing: false });
  });

  it("maintains sources only when automation is turned on", async () => {
    await patch({ autoSources: true });
    expect(maintain).toHaveBeenCalledTimes(1);
    await patch({ combineEmails: false });
    expect(maintain).toHaveBeenCalledTimes(1);
  });

  it("keeps the active profile and ignores an empty change", () => {
    const profile = saveProfile(settings);
    expect(setWorkspaceSettings({})).toEqual({ activeProfileId: profile.id, autoSources: true, combineEmails: true, pruneFailing: true });
    expect(setAutoSources(false)).toEqual({ activeProfileId: profile.id, autoSources: false, combineEmails: true, pruneFailing: true });
    expect(setWorkspaceSettings({ combineEmails: false })).toEqual({ activeProfileId: profile.id, autoSources: false, combineEmails: false, pruneFailing: true });
    expect(getWorkspaceSettings().activeProfileId).toBe(profile.id);
  });

  it("rejects empty, unknown, mistyped and malformed changes", async () => {
    for (const body of [{}, { combineEmails: undefined }, { combineEmails: "yes" }, { autoSources: null }, { activeProfileId: null }, { other: true }, "not json"]) {
      expect((await patch(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(await get()).toMatchObject({ autoSources: true, combineEmails: true, pruneFailing: true });
  });

  it("requires sign-in", async () => {
    vi.stubEnv("TRACKER_PASSWORD", "secret-password");
    expect((await patch({ combineEmails: false })).status).toBe(401);
    expect((await workspaceGet(new Request(url), context)).status).toBe(401);
  });
});

describe("profile report and watch settings", () => {
  it("saves and reloads watched companies and the report choice", () => {
    const saved = saveProfile({ ...settings, preferences: { ...settings.preferences, watchCompanies: ["Stripe", "Google DeepMind"], reportFrequency: "weekly" } });
    expect(getProfile(saved.id).preferences).toMatchObject({ watchCompanies: ["Stripe", "Google DeepMind"], reportFrequency: "weekly" });
    const off = saveProfile({ ...settings, preferences: { ...saved.preferences, watchCompanies: [], reportFrequency: "off" } }, saved.id);
    expect(off.preferences).toMatchObject({ watchCompanies: [], reportFrequency: "off" });
  });

  it("defaults profiles stored before these settings existed", () => {
    const { id } = saveProfile(settings);
    const { watchCompanies: _w, reportFrequency: _r, ...older } = getProfile(id).preferences;
    void _w; void _r;
    state.shortlistDatabase!.prepare("UPDATE profiles SET settings=json_set(settings, '$.preferences', json(?)) WHERE id=?").run(JSON.stringify(older), id);
    expect(getProfile(id).preferences).toMatchObject({ watchCompanies: [], reportFrequency: "monthly" });
  });

  it("rejects bad values", () => {
    expect(() => saveProfile({ ...settings, preferences: { ...settings.preferences, reportFrequency: "daily" as never } })).toThrow();
    expect(() => saveProfile({ ...settings, preferences: { ...settings.preferences, watchCompanies: Array.from({ length: 101 }, (_, i) => `C${i}`) } })).toThrow();
    expect(() => saveProfile({ ...settings, preferences: { ...settings.preferences, watchCompanies: [" "] } })).toThrow();
  });

  it("watches and unwatches one company without touching the rest of the profile or rebuilding matches", async () => {
    const saved = saveProfile({ ...settings, keywords: ["data"], preferences: { ...settings.preferences, watchCompanies: ["Stripe"], weeklyGoal: 5 } });
    const watch = (body: unknown) => watchPut(new Request(`http://127.0.0.1:3000/api/profiles/${saved.id}/watch`, { method: "PUT",
      body: JSON.stringify(body), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: saved.id }) });
    const db = state.shortlistDatabase!;
    db.prepare("INSERT INTO listings(id,canonical_key,title,company,description,first_seen_at,last_seen_at) VALUES('l','l','Analyst','Google','', '2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')").run();
    db.prepare("INSERT INTO matches(profile_id,listing_id,score,reasons,fit,matched_at,sort_at) VALUES(?,'l',77,'[]','{\"met\":[],\"missing\":[],\"total\":0}','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')").run(saved.id);
    const on = await watch({ company: " Google Cloud ", watch: true });
    expect(on.status).toBe(200);
    expect((await on.json()).data.preferences.watchCompanies).toEqual(["Stripe", "Google Cloud"]);
    expect((await (await watch({ company: "Google Cloud LLC", watch: true })).json()).data.preferences.watchCompanies).toEqual(["Stripe", "Google Cloud"]);
    expect((await (await watch({ company: "Google", watch: false })).json()).data.preferences.watchCompanies).toEqual(["Stripe"]);
    const after = getProfile(saved.id);
    expect(after).toMatchObject({ keywords: ["data"], preferences: { weeklyGoal: 5, watchCompanies: ["Stripe"] } });
    expect(db.prepare("SELECT score FROM matches WHERE listing_id='l'").pluck().get()).toBe(77);
    for (const body of [{ company: "", watch: true }, { company: "X" }, { company: "X", watch: "yes" }, { company: "X", watch: true, extra: 1 }]) {
      expect((await watch(body)).status, JSON.stringify(body)).toBe(400);
    }
    const { id: _id, createdAt: _created, ...input } = after;
    void _id; void _created;
    saveProfile({ ...input, preferences: { ...input.preferences, watchCompanies: Array.from({ length: 100 }, (_, i) => `Company ${i}`) } }, saved.id);
    const full = await watch({ company: "One more", watch: true });
    expect(full.status).toBe(400);
    expect((await full.json()).error.message).toMatch(/up to 100/);
    expect((await (await watch({ company: "company 3", watch: false })).json()).data.preferences.watchCompanies).toHaveLength(99);
    expect((await watchPut(new Request("http://127.0.0.1:3000/api/profiles/00000000-0000-4000-8000-000000000000/watch", { method: "PUT", body: JSON.stringify({ company: "X", watch: true }),
      headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000000" }) })).status).toBe(404);
  });
});
