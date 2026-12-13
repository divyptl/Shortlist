import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Backup } from "../../contracts/types";
import { openDb, orm } from "../../db/client";
import * as t from "../../db/schema";
import { defaultPreferences } from "../../shared/preferences";
import { createApplication } from "../data/applications";
import { saveProfile } from "../data/profiles";
import { emptyPreview, mergeBackup, snapshot } from "./backup";
import { handleExport, handleImport } from "./portability";
import phase4Backup from "./fixtures/phase4-backup.json";

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb> };
const at = "2027-01-01T00:00:00.000Z";
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; });
const reopen = () => { state.shortlistDatabase!.close(); state.shortlistDatabase = openDb(":memory:"); };
const count = (table: string) => (state.shortlistDatabase!.prepare("SELECT count(*) AS n FROM " + table).get() as { n: number }).n;

function seed() {
  const profile = saveProfile({ name: "Research", preferences: { ...defaultPreferences("UTC"), watchCompanies: ["Acme"], reportFrequency: "weekly" },
    opportunities: ["research"], roles: [], keywords: [], locations: [], companies: [], experience: [], minimumPay: null, remoteOnly: false });
  const app = createApplication({ profileId: profile.id, stage: "Saved", listing: { title: "Engineer", company: "Acme Inc.",
    description: "", url: null, postedAt: null, pay: null, location: null, remote: null, experience: null, opportunity: null } });
  const db = orm();
  db.insert(t.contacts).values([
    { id: randomUUID(), name: "Ada", company: "Acme Inc.", companyKey: "acme", position: "Engineer", url: "https://www.linkedin.com/in/ada",
      email: null, connectedOn: "2024-03-15", source: "linkedin", createdAt: at },
    { id: randomUUID(), name: "Grace", company: "Acme Cloud", companyKey: "acme cloud", position: null, url: null,
      email: "grace@example.com", connectedOn: null, source: "manual", createdAt: at },
  ]).run();
  db.insert(t.messageTemplates).values({ id: randomUUID(), name: "Referral", channel: "linkedin", subject: null, body: "Hi {name}", createdAt: at, updatedAt: at }).run();
  db.insert(t.hiddenListings).values({ profileId: profile.id, listingId: app.listingId, hiddenAt: at }).run();
  db.insert(t.hiddenCompanies).values({ profileId: profile.id, companyKey: "globex", company: "Globex Corp", hiddenAt: at }).run();
  return profile;
}

it("round-trips contacts, templates and hidden jobs and companies through a backup", async () => {
  seed();
  const exported = await (await handleExport(new Request("http://localhost/api/export"))).json();
  const parsed = Backup.parse(exported);
  expect(parsed.contacts).toHaveLength(2);
  expect(parsed.contacts[0]).not.toHaveProperty("companyKey");
  expect(parsed.templates).toHaveLength(1);
  expect(parsed.hiddenListings).toHaveLength(1);
  expect(parsed.hiddenCompanies).toEqual([expect.objectContaining({ company: "Globex Corp", companyKey: "globex" })]);
  const before = snapshot();
  reopen();

  const preview = mergeBackup(parsed, emptyPreview("json"), false);
  expect(preview.issueCount).toBe(0);
  for (const table of ["contacts", "message_templates", "hidden_listings", "hidden_companies"]) expect(count(table)).toBe(0);
  expect(mergeBackup(parsed, emptyPreview("json"), true).issueCount).toBe(0);
  expect(snapshot()).toEqual(before);
  expect(state.shortlistDatabase!.prepare("SELECT company_key FROM contacts ORDER BY name").all()).toEqual([{ company_key: "acme" }, { company_key: "acme cloud" }]);

  const again = mergeBackup(parsed, emptyPreview("json"), true);
  expect(again).toMatchObject({ toInsert: 0, issueCount: 0 });
  expect(snapshot()).toEqual(before);
});

it("imports a backup written before these collections existed", async () => {
  const parsed = Backup.parse(phase4Backup);
  expect(parsed).toMatchObject({ formatVersion: 1, contacts: [], templates: [], hiddenListings: [], hiddenCompanies: [] });
  expect(mergeBackup(parsed, emptyPreview("json"), true).issueCount).toBe(0);
  const restored = snapshot();
  expect(restored).toMatchObject({ contacts: [], templates: [], hiddenListings: [], hiddenCompanies: [] });
  expect(restored.profiles[0]!.preferences).toMatchObject({ watchCompanies: [], reportFrequency: "monthly" });
});

it("keeps a person already in the address book and recomputes hidden company keys", () => {
  const profile = seed();
  const data = snapshot();
  const ada = data.contacts.find(c => c.name === "Ada")!;
  const incoming = { ...data, contacts: [{ ...ada, id: randomUUID(), company: "ACME, Inc", position: "Manager" }],
    hiddenCompanies: [{ profileId: profile.id, company: "Initech LLC", companyKey: "stale key", hiddenAt: at }] };
  const report = mergeBackup(Backup.parse(incoming), emptyPreview("json"), true);
  expect(report.issueCount).toBe(0);
  expect(report.toInsert).toBe(1);
  expect(state.shortlistDatabase!.prepare("SELECT position FROM contacts WHERE name = 'Ada'").all()).toEqual([{ position: "Engineer" }]);
  expect(state.shortlistDatabase!.prepare("SELECT company_key FROM hidden_companies ORDER BY company_key").all())
    .toEqual([{ company_key: "globex" }, { company_key: "initech" }]);
});

it("rejects changed or dangling records and writes nothing", () => {
  const profile = seed();
  const data = snapshot();
  const changed = { ...data, templates: [{ ...data.templates[0]!, body: "Changed" }] };
  const report = mergeBackup(Backup.parse(changed), emptyPreview("json"), true);
  expect(report.issues).toEqual([{ collection: "templates", row: 1, message: "Existing record with this identifier differs." }]);
  expect(state.shortlistDatabase!.prepare("SELECT body FROM message_templates").get()).toEqual({ body: "Hi {name}" });

  reopen();
  const dangling = { ...data, profiles: [], listings: [], applications: [], transitions: [], events: [], origins: [], sources: [], activeProfileId: null,
    hiddenListings: [{ profileId: profile.id, listingId: randomUUID(), hiddenAt: at }] };
  const issues = mergeBackup(Backup.parse(dangling), emptyPreview("json"), true);
  expect(issues.issues).toEqual([expect.objectContaining({ collection: "hiddenListings", message: "Missing reference or conflicting record." }),
    expect.objectContaining({ collection: "hiddenCompanies" })]);
  for (const table of ["contacts", "message_templates", "hidden_listings", "hidden_companies"]) expect(count(table)).toBe(0);
});

it("leaves CSV imports, which carry none of these collections, working", async () => {
  seed();
  const file = await (await handleExport(new Request("http://localhost/api/export?format=csv"))).text();
  reopen();
  const form = new FormData();
  form.set("file", new Blob([file]), "tracker.csv");
  form.set("format", "csv");
  form.set("mode", "apply");
  expect((await handleImport(new Request("http://localhost/api/import", { method: "POST", body: form }))).status).toBe(200);
  expect(count("applications")).toBe(1);
  expect(count("contacts")).toBe(0);
});
