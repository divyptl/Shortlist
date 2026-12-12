import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { listApplications } from "../data/applications";
import { captureOptions, capturePost, sourcesPost } from "../data/handlers";
import { saveProfile, selectProfile } from "../data/profiles";
import { capturePage, captureTokenStatus, revokeCaptureToken, rotateCaptureToken } from "./capture";

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb>; shortlistCapture?: unknown };
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); delete state.shortlistCapture; });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; vi.unstubAllEnvs(); });

const extension = "chrome-extension://" + "abcdefghijklmnop".repeat(2);
const page = { url: "https://wellfound.com/jobs/77-growth-intern?utm_source=x", title: "Growth Intern at Nimbus | Wellfound", jobPosting: [] };
const send = (token: string | null, body: unknown = page) => new Request("http://127.0.0.1:3000/api/capture", { method: "POST",
  headers: { "content-type": "application/json", origin: extension, ...(token ? { authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) });
const route = { params: Promise.resolve({}) };
async function token() { return (await rotateCaptureToken().json()).data.token as string; }
function profile() {
  const created = saveProfile({ name: "Interns", preferences: defaultPreferences("UTC"), opportunities: ["internship"],
    roles: [], keywords: [], locations: [], companies: [], experience: [], minimumPay: null, remoteOnly: false });
  selectProfile(created.id);
  return created;
}

describe("capture endpoint", () => {
  it("saves a page with a valid token from the extension origin and reports duplicates", async () => {
    const p = profile(); const secret = await token();
    const first = await capturePost(send(secret), route);
    expect(first.status).toBe(201);
    expect((await first.json()).data).toMatchObject({ title: "Growth Intern", foundOn: "Wellfound", alreadySaved: false });
    expect(listApplications(p.id)).toHaveLength(1);
    const again = await capturePost(send(secret, { ...page, url: "https://wellfound.com/jobs/77-growth-intern" }), route);
    expect((await again.json()).data).toMatchObject({ alreadySaved: true });
    expect(listApplications(p.id)).toHaveLength(1);
  });

  it("stores only a hash, rejects missing, wrong and revoked tokens, and rate-limits failures", async () => {
    profile();
    expect((await captureTokenStatus().json()).data.configured).toBe(false);
    const secret = await token();
    const stored = state.shortlistDatabase!.prepare("SELECT capture_token_hash AS hash FROM workspace").get() as { hash: string };
    expect(stored.hash).not.toContain(secret);
    expect((await capturePage(send(null))).status).toBe(401);
    expect((await capturePage(send(secret.slice(1) + "A"))).status).toBe(401);
    const replaced = await token();
    expect((await capturePage(send(secret))).status).toBe(401);
    revokeCaptureToken();
    expect((await capturePage(send(replaced))).status).toBe(401);
    for (let i = 0; i < 10; i++) await capturePage(send("wrong-token-wrong-token"));
    expect((await capturePage(send(replaced))).status).toBe(429);
  });

  it("validates the body and needs an active profile", async () => {
    const secret = await token();
    expect((await capturePage(send(secret))).status).toBe(409);
    profile();
    expect((await capturePage(send(secret, { url: "file:///etc/passwd", title: "x" }))).status).toBe(400);
    const huge = await capturePage(send(secret, { ...page, title: "x".repeat(300 * 1024) }));
    expect(huge.status).toBe(413);
  });
});

describe("capture CORS", () => {
  const preflight = (origin: string | null) => new Request("http://127.0.0.1:3000/api/capture", { method: "OPTIONS", headers: {
    "access-control-request-method": "POST", "access-control-request-headers": "authorization, content-type", ...(origin ? { origin } : {}) } });

  it("answers the preflight for a Chrome extension origin with Authorization allowed and no credentials", async () => {
    const response = await captureOptions(preflight(extension), route);
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(extension);
    expect(response.headers.get("access-control-allow-methods")).toBe("POST");
    expect(response.headers.get("access-control-allow-headers")).toMatch(/authorization/i);
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
    expect(response.headers.get("vary")).toMatch(/origin/i);
  });

  it("refuses the preflight for web pages, malformed extension IDs and missing origins", async () => {
    for (const origin of ["https://evil.example", "http://127.0.0.1:3000", "chrome-extension://abc", "moz-extension://" + "a".repeat(32), "null", null]) {
      const response = await captureOptions(preflight(origin), route);
      expect(response.status).toBe(403);
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
    }
  });

  it("echoes the extension origin on POST responses, including errors, and never a web origin", async () => {
    profile(); const secret = await token();
    const saved = await capturePost(send(secret), route);
    expect(saved.headers.get("access-control-allow-origin")).toBe(extension);
    expect((await capturePost(send(null), route)).headers.get("access-control-allow-origin")).toBe(extension);
    const web = new Request("http://127.0.0.1:3000/api/capture", { method: "POST", headers: { origin: "https://evil.example", authorization: "Bearer " + secret }, body: JSON.stringify(page) });
    expect((await capturePost(web, route)).headers.get("access-control-allow-origin")).toBeNull();
  });

  it("is the only route that exports OPTIONS or sets CORS headers", () => {
    const routes: string[] = [];
    const walk = (dir: string) => readdirSync(dir, { withFileTypes: true }).forEach(entry =>
      entry.isDirectory() ? walk(join(dir, entry.name)) : entry.name === "route.ts" && routes.push(join(dir, entry.name)));
    walk(join(process.cwd(), "src", "app"));
    expect(routes.length).toBeGreaterThan(10);
    const withOptions = routes.filter(file => /\bOPTIONS\b/.test(readFileSync(file, "utf8"))).map(file => file.replaceAll("\\", "/"));
    expect(withOptions).toEqual([expect.stringMatching(/src\/app\/api\/capture\/route\.ts$/)]);
    const corsSetters = ["src/server", "src/app", "src/shared"].flatMap(dir => {
      const files: string[] = [];
      const visit = (d: string) => readdirSync(d, { withFileTypes: true }).forEach(e => e.isDirectory() ? visit(join(d, e.name)) : /\.tsx?$/.test(e.name) && !e.name.endsWith(".test.ts") && files.push(join(d, e.name)));
      visit(join(process.cwd(), dir));
      return files.filter(file => readFileSync(file, "utf8").includes("Access-Control-Allow-Origin"));
    }).map(file => file.replaceAll("\\", "/"));
    expect(corsSetters).toEqual([expect.stringMatching(/src\/server\/integration\/capture\.ts$/)]);
  });
});

describe("email alert sources", () => {
  it("cannot be added unless the experimental import is turned on", async () => {
    const request = () => new Request("http://localhost/api/sources", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "email-alerts", mailbox: "Job alerts" }) });
    vi.stubEnv("TRACKER_PASSWORD", "");
    vi.stubEnv("ALERT_IMPORT_ENABLED", "");
    expect((await sourcesPost(request(), route)).status).toBe(409);
    vi.stubEnv("ALERT_IMPORT_ENABLED", "true");
    expect((await sourcesPost(request(), route)).status).toBe(201);
  });
});
