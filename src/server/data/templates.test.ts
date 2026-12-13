import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDb, orm } from "../../db/client";
import { messageTemplates } from "../../db/schema";
import { MessageTemplate } from "../../contracts/types";
import { createTemplate, deleteTemplate, listTemplates, updateTemplate } from "./templates";
import { templateDelete, templatePatch, templatesGet, templatesPost } from "./contact-handlers";

const dir = mkdtempSync(join(tmpdir(), "shortlist-templates-"));
beforeAll(() => vi.stubEnv("DATA_DIR", dir));
afterAll(() => {
  getDb().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => { orm().delete(messageTemplates).run(); });

const email = { name: "Recruiter intro", channel: "email" as const, subject: "Hello {firstName}", body: "Hi {firstName}" };

describe("message templates", () => {
  it("creates, lists by name, edits part of a template and deletes it", () => {
    const b = createTemplate({ ...email, name: "beta" });
    const a = createTemplate({ ...email, name: "Alpha" });
    expect(MessageTemplate.parse(a)).toEqual(a);
    expect(listTemplates().map(t => t.name)).toEqual(["Alpha", "beta"]);
    const edited = updateTemplate(b.id, { body: "New body" });
    expect(edited).toMatchObject({ name: "beta", subject: "Hello {firstName}", body: "New body", createdAt: b.createdAt });
    expect(edited.updatedAt >= b.updatedAt).toBe(true);
    expect(updateTemplate(b.id, { subject: "  " }).subject).toBeNull();
    deleteTemplate(a.id);
    expect(() => deleteTemplate(a.id)).toThrow(/not found/);
    expect(() => updateTemplate(a.id, { name: "x" })).toThrow(/not found/);
    expect(listTemplates().map(t => t.id)).toEqual([b.id]);
  });

  it("never keeps a subject on a LinkedIn template", () => {
    const note = createTemplate({ ...email, channel: "linkedin" });
    expect(note.subject).toBeNull();
    expect(updateTemplate(note.id, { subject: "Ignored" }).subject).toBeNull();
    expect(updateTemplate(note.id, { channel: "email", subject: "Kept" }).subject).toBe("Kept");
    expect(updateTemplate(note.id, { channel: "linkedin" }).subject).toBeNull();
  });
});

describe("template routes", () => {
  const context = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });
  const request = (method: string, body?: unknown) => new Request("http://127.0.0.1:3000/api/templates", { method, body: body === undefined ? undefined : JSON.stringify(body) });

  it("validates bodies and patches", async () => {
    expect((await templatesPost(request("POST", { ...email, body: "" }), context())).status).toBe(400);
    expect((await templatesPost(request("POST", { ...email, body: "x".repeat(5001) }), context())).status).toBe(400);
    expect((await templatesPost(request("POST", { ...email, channel: "sms" }), context())).status).toBe(400);
    const created = await templatesPost(request("POST", email), context());
    expect(created.status).toBe(201);
    const { data } = await created.json();
    expect((await templatePatch(request("PATCH", {}), context({ id: data.id }))).status).toBe(400);
    expect((await templatePatch(request("PATCH", { extra: 1 }), context({ id: data.id }))).status).toBe(400);
    const patched = await templatePatch(request("PATCH", { name: "Renamed" }), context({ id: data.id }));
    expect((await patched.json()).data).toMatchObject({ name: "Renamed", subject: "Hello {firstName}", body: "Hi {firstName}" });
    expect((await (await templatesGet(request("GET"), context())).json()).data).toHaveLength(1);
    expect((await templateDelete(request("DELETE"), context({ id: data.id }))).status).toBe(204);
    expect((await templateDelete(request("DELETE"), context({ id: data.id }))).status).toBe(404);
    expect((await templatePatch(request("PATCH", { name: "x" }), context({ id: "not-an-id" }))).status).toBe(400);
  });
});
