import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { alertPreviewGet } from "./handlers";
import { saveProfile } from "./profiles";

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb> };
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; vi.unstubAllEnvs(); });

const day = 86_400_000;
function seed() {
  const p = saveProfile({ name: "Interns", preferences: defaultPreferences("UTC"), opportunities: ["internship"],
    roles: [], keywords: [], locations: [], companies: [], experience: [], minimumPay: null, remoteOnly: false });
  const db = state.shortlistDatabase!, recent = new Date(Date.now() - day).toISOString();
  db.exec("DELETE FROM matches");
  for (const [id, title, score] of [["a", "SDE Intern", 75], ["b", "Senior Software Engineer", 90], ["c", "Data Analyst Intern", 60]] as const) {
    db.prepare("INSERT INTO listings(id,canonical_key,title,company,description,first_seen_at,last_seen_at) VALUES(?,?,?,'Acme','',?,?)").run(id, id, title, recent, recent);
    db.prepare("INSERT INTO matches(profile_id,listing_id,score,reasons,matched_at,sort_at) VALUES(?,?,?,'[]',?,?)").run(p.id, id, score, recent, recent);
  }
  return p.id;
}
const get = (id: string, query = "") => alertPreviewGet(new Request(`http://127.0.0.1:3000/api/profiles/${id}/alert-preview?${query}`), { params: Promise.resolve({ id }) });

describe("alert preview endpoint", () => {
  it("counts recent matches the filters would email", async () => {
    const id = seed();
    expect((await (await get(id)).json()).data).toEqual({ days: 7, matching: 3, emailed: 1, examples: ["SDE Intern"] });
    expect((await (await get(id, "minScore=50")).json()).data).toMatchObject({ emailed: 2, examples: ["SDE Intern", "Data Analyst Intern"] });
    const filtered = await get(id, "titles=SDE&titles=%20&exclude=Senior&minScore=60");
    expect(filtered.headers.get("cache-control")).toBe("no-store");
    expect((await filtered.json()).data).toEqual({ days: 7, matching: 3, emailed: 1, examples: ["SDE Intern"] });
  });

  it("rejects invalid filters, unknown profiles and missing sign-in", async () => {
    const id = seed();
    for (const query of ["minScore=49", "minScore=abc", "minScore=70.5", Array.from({ length: 21 }, (_, i) => "titles=t" + i).join("&"), "titles=" + "x".repeat(241)]) {
      expect((await get(id, query)).status, query).toBe(400);
    }
    expect((await get("1a000000-0000-4000-8000-000000000009")).status).toBe(404);
    expect((await get("not-an-id")).status).toBe(400);
    vi.stubEnv("TRACKER_PASSWORD", "secret-password");
    expect((await get(id)).status).toBe(401);
  });
});
