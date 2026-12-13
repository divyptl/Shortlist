import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, orm } from "../../db/client";
import { contacts } from "../../db/schema";
import { defaultPreferences } from "../../shared/preferences";
import { applicationDetail, applyToListing, createApplication, deleteApplication, listApplications, moveApplication } from "./applications";
import { hideCompany, hideListing, isHidden, listHiddenCompanies, registerCompanyKey, unhideCompany, unhideListing, visibleSql } from "./hidden";
import { createListing, listingCountries, listMatches } from "./listings";
import { saveProfile } from "./profiles";
import { todayFor } from "./today";

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb> };
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; });
const db = () => state.shortlistDatabase!;

function profile(name = "Interns") {
  return saveProfile({ name, preferences: defaultPreferences("UTC"), opportunities: ["internship"], roles: ["analyst"],
    keywords: [], locations: [], companies: [], experience: [], minimumPay: null, remoteOnly: false });
}
const listing = (company: string, title = "Analyst Intern", location: string | null = null) => createListing({ title, company, location,
  url: `https://example.org/jobs/${randomUUID()}`, remote: null, opportunity: "internship", experience: null, description: "", pay: null, postedAt: null });
const companies = (profileId: string) => listMatches(profileId, null, 50).data.map(row => row.listing.company).sort();
const addContact = (name: string, company: string, key: string) => orm().insert(contacts).values({ id: randomUUID(), name, company, companyKey: key,
  position: null, url: null, email: null, connectedOn: null, source: "manual", createdAt: new Date().toISOString() }).run();

describe("hidden listings", () => {
  it("hides one listing for one profile only, idempotently, and shows it again", () => {
    const p = profile(), other = profile("Other");
    const a = listing("Acme"), b = listing("Beta");
    hideListing(p.id, a.id);
    hideListing(p.id, a.id);
    expect(companies(p.id)).toEqual(["Beta"]);
    expect(listMatches(p.id, null, 50).total).toBe(1);
    expect(companies(other.id)).toEqual(["Acme", "Beta"]);
    expect(isHidden(p.id, a.id, "Acme")).toBe(true);
    expect(isHidden(p.id, b.id, "Beta")).toBe(false);
    unhideListing(p.id, a.id);
    unhideListing(p.id, a.id);
    expect(companies(p.id)).toEqual(["Acme", "Beta"]);
  });

  it("rejects unknown profiles and listings", () => {
    const p = profile(), a = listing("Acme");
    expect(() => hideListing(p.id, randomUUID())).toThrow(/Listing was not found/);
    expect(() => hideListing(randomUUID(), a.id)).toThrow(/not found/);
    expect(() => hideCompany(randomUUID(), "Acme")).toThrow(/not found/);
    expect(() => listHiddenCompanies(randomUUID())).toThrow(/not found/);
  });

  it("goes away with its listing or profile", () => {
    const p = profile(), a = listing("Acme");
    hideListing(p.id, a.id);
    db().prepare("DELETE FROM matches WHERE listing_id=?").run(a.id);
    db().prepare("DELETE FROM listings WHERE id=?").run(a.id);
    expect(db().prepare("SELECT count(*) AS n FROM hidden_listings").get()).toEqual({ n: 0 });
  });
});

describe("hidden companies", () => {
  it("hides every listing whose company has the same key, keeps the first spelling, and lists newest first", () => {
    const p = profile();
    listing("Swiggy Pvt. Ltd."); listing("swiggy"); listing("Swiggy Instamart"); listing("Zomato");
    const first = hideCompany(p.id, "  Swiggy  ", "2026-12-01T00:00:00.000Z");
    expect(first).toEqual({ company: "Swiggy", companyKey: "swiggy", hiddenAt: "2026-12-01T00:00:00.000Z" });
    expect(hideCompany(p.id, "SWIGGY LIMITED", "2026-12-02T00:00:00.000Z")).toEqual(first);
    expect(companies(p.id)).toEqual(["Swiggy Instamart", "Zomato"]);
    hideCompany(p.id, "Zomato Ltd", "2026-12-03T00:00:00.000Z");
    expect(listHiddenCompanies(p.id).map(c => c.companyKey)).toEqual(["zomato", "swiggy"]);
    expect(isHidden(p.id, randomUUID(), "Swiggy, Inc.")).toBe(true);
    unhideCompany(p.id, "swiggy");
    unhideCompany(p.id, "swiggy");
    expect(companies(p.id)).toEqual(["Swiggy Instamart", "Swiggy Pvt. Ltd.", "swiggy"]);
    expect(companies(profile("Other").id)).toHaveLength(4);
  });

  it("excludes hidden listings from counts, countries, the new-since count and Today", () => {
    const p = profile();
    const old = listing("Acme", "Analyst Intern", "Berlin, Germany");
    db().prepare("UPDATE listings SET first_seen_at=? WHERE id=?").run("2026-01-01T00:00:00.000Z", old.id);
    const fresh = listing("Beta", "Analyst Intern", "Paris, France");
    listing("Gamma Inc", "Analyst Intern", "Paris, France");
    db().prepare("UPDATE listings SET country=CASE WHEN location LIKE '%Germany' THEN 'DE' ELSE 'FR' END").run();
    db().prepare("UPDATE matches SET score=85, matched_at=?").run(new Date().toISOString());
    hideListing(p.id, fresh.id);
    hideCompany(p.id, "gamma");
    expect(listMatches(p.id, null, 50).total).toBe(1);
    expect(listMatches(p.id, null, 1, { firstSeenAfter: "2026-06-01T00:00:00.000Z" }).total).toBe(0);
    expect(listingCountries(p.id)).toEqual([{ code: "DE", name: "Germany", count: 1 }]);
    expect(todayFor(p.id).matches.map(m => m.company)).toEqual(["Acme"]);
    expect(todayFor(profile("Other").id).matches.map(m => m.company).sort()).toEqual(["Acme", "Beta", "Gamma Inc"]);
  });

  it("never hides tracked applications from the pipeline", () => {
    const p = profile(), a = listing("Acme");
    createApplication({ profileId: p.id, listing: a.id, stage: "Applied" });
    hideCompany(p.id, "Acme");
    hideListing(p.id, a.id);
    expect(listApplications(p.id)).toHaveLength(1);
  });

  it("gives hand-written queries the same rule", () => {
    const p = profile();
    listing("Acme Corp"); listing("Beta");
    hideCompany(p.id, "ACME");
    const rows = registerCompanyKey(db()).prepare(`SELECT l.company FROM matches m JOIN listings l ON l.id=m.listing_id
      WHERE m.profile_id=? AND ${visibleSql("m.profile_id", "l")}`).all(p.id);
    expect(rows).toEqual([{ company: "Beta" }]);
    expect(registerCompanyKey(db())).toBe(db());
  });
});

describe("people you know", () => {
  it("counts address-book contacts with the same company key", () => {
    const p = profile();
    listing("Google LLC"); listing("Google Cloud"); listing("Beta");
    addContact("Ada", "Google", "google"); addContact("Grace", "Google Inc.", "google"); addContact("Linus", "Google Cloud", "google cloud");
    const counts = Object.fromEntries(listMatches(p.id, null, 50).data.map(row => [row.listing.company, row.contactCount]));
    expect(counts).toEqual({ "Google LLC": 2, "Google Cloud": 1, Beta: 0 });
  });
});

describe("one-click apply", () => {
  it("creates an Applied application with movedAt now, so the follow-up reminder starts now", () => {
    const p = profile(), a = listing("Acme");
    const now = "2026-12-10T12:00:00.000Z";
    const result = applyToListing(p.id, a.id, now);
    expect(result).toMatchObject({ created: true, previousStage: null, application: { stage: "Applied", movedAt: now, createdAt: now, version: 0 } });
    expect(applicationDetail(result.application.id).history.map(t => [t.from, t.to])).toEqual([[null, "Applied"]]);
    expect(todayFor(p.id, "2026-12-15T12:00:00.000Z").followUps).toEqual([]);
    expect(todayFor(p.id, new Date(Date.parse(now) + p.preferences.followUpDays * 86_400_000).toISOString()).followUps.map(f => f.company)).toEqual(["Acme"]);
  });

  it("moves a Saved application to Applied and leaves later stages alone", () => {
    const p = profile(), a = listing("Acme"), b = listing("Beta");
    const saved = createApplication({ profileId: p.id, listing: a.id, stage: "Saved" });
    const moved = applyToListing(p.id, a.id, "2026-12-10T12:00:00.000Z");
    expect(moved).toMatchObject({ created: false, previousStage: "Saved", application: { id: saved.id, stage: "Applied", version: 1, movedAt: "2026-12-10T12:00:00.000Z" } });
    const interviewing = createApplication({ profileId: p.id, listing: b.id, stage: "Interviewing" });
    expect(applyToListing(p.id, b.id)).toEqual({ application: interviewing, created: false, previousStage: "Interviewing" });
    expect(applyToListing(p.id, a.id)).toMatchObject({ created: false, previousStage: "Applied", application: { version: 1 } });
  });

  it("can be undone by moving back or deleting, guarded by the version", () => {
    const p = profile(), a = listing("Acme"), b = listing("Beta");
    const saved = createApplication({ profileId: p.id, listing: a.id, stage: "Saved" });
    const moved = applyToListing(p.id, a.id).application;
    expect(moveApplication(moved.id, { stage: "Saved", expectedVersion: moved.version }).stage).toBe("Saved");
    expect(saved.id).toBe(moved.id);
    const created = applyToListing(p.id, b.id).application;
    expect(() => deleteApplication(created.id, created.version + 1)).toThrow(/changed/);
    deleteApplication(created.id, created.version);
    expect(listApplications(p.id).map(row => row.listing.company)).toEqual(["Acme"]);
    expect(db().prepare("SELECT count(*) AS n FROM transitions WHERE application_id=?").get(created.id)).toEqual({ n: 0 });
    expect(() => deleteApplication(created.id)).toThrow(/Application was not found/);
  });

  it("rejects unknown profiles and listings without creating anything", () => {
    const p = profile(), a = listing("Acme");
    expect(() => applyToListing(p.id, randomUUID())).toThrow(/Listing was not found/);
    expect(() => applyToListing(randomUUID(), a.id)).toThrow(/not found/);
    expect(listApplications(p.id)).toEqual([]);
  });
});

describe("legal suffixes", () => {
  it("hides and counts contacts across names that differ only by a suffix such as LLP or SE", () => {
    const p = profile();
    listing("Deloitte & Touche"); listing("Deloitte & Touche LLP"); listing("SAP SE"); listing("SAP");
    addContact("Ada", "Deloitte & Touche LLP", "deloitte and touche");
    const counts = Object.fromEntries(listMatches(p.id, null, 50).data.map(row => [row.listing.company, row.contactCount]));
    expect(counts).toEqual({ "Deloitte & Touche": 1, "Deloitte & Touche LLP": 1, "SAP SE": 0, SAP: 0 });
    hideCompany(p.id, "Deloitte & Touche LLP");
    hideCompany(p.id, "SAP");
    expect(companies(p.id)).toEqual([]);
  });
});
