import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { getProfile, saveProfile } from "../data/profiles";
import { uploadResume } from "./resume";

const dir = mkdtempSync(join(tmpdir(), "shortlist-resume-"));
beforeAll(() => vi.stubEnv("DATA_DIR", dir));
afterAll(() => { getDb().close(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

const upload = (file: File) => {
  const form = new FormData();
  form.append("file", file);
  return new Request("http://127.0.0.1/api/profiles/x/resume", { method: "POST", body: form });
};

describe("resume upload", () => {
  const profile = () => saveProfile({ name: "Resume", opportunities: ["internship"], roles: [], keywords: [], locations: [], remoteOnly: false,
    experience: [], companies: [], minimumPay: null, preferences: defaultPreferences("UTC") });
  it("keeps the file name and recognized skills, not the text", async () => {
    const { id } = profile();
    const response = await uploadResume(upload(new File(["Built APIs in Python and TypeScript with PostgreSQL."], "Jane CV.txt", { type: "text/plain" })), id);
    expect(response.status).toBe(200);
    const saved = getProfile(id).resume!;
    expect(saved.fileName).toBe("Jane CV.txt");
    expect(saved.skills).toEqual(["PostgreSQL", "Python", "TypeScript"]);
    expect(JSON.stringify(getProfile(id))).not.toContain("Built APIs");
  });
  it("rejects unsupported and empty files with a clear message", async () => {
    const { id } = profile();
    const image = await uploadResume(upload(new File(["x"], "photo.png", { type: "image/png" })), id);
    expect(image.status).toBe(400);
    expect((await image.json()).error.message).toMatch(/PDF, Word/);
    const empty = await uploadResume(upload(new File(["   "], "blank.txt", { type: "text/plain" })), id);
    expect((await empty.json()).error.message).toMatch(/no readable text/);
  });
});
