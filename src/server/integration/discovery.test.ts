import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { createSource, deleteSource, listSources, saveProfile, setAutoSources } from "../data/profiles";
import { adzunaSetup, autoMaintainSources, automationStatus, discoveryDefaults, enableDiscoveryDefaults, usajobsSetup } from "./discovery";

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb>; shortlistAutoSourcesAt?: number };
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); delete state.shortlistAutoSourcesAt; });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; });

const base = { preferences: defaultPreferences("UTC"), opportunities: ["internship" as const], keywords: [], locations: [],
  companies: [], experience: [], minimumPay: null, remoteOnly: false };
const adzuna = { ADZUNA_APP_ID: "test-id", ADZUNA_APP_KEY: "test-key" };
const usajobs = { USAJOBS_EMAIL: "someone@example.com", USAJOBS_API_KEY: "test-key" };
const alerts = { ALERT_IMPORT_ENABLED: "true", SMTP_HOST: "smtp.gmail.com", SMTP_USER: "u", SMTP_PASS: "p" };
const profile = (name: string, countries: string[], roles: string[]) => saveProfile({ ...base, name, countries, roles });
const of = (configs: { provider: string }[], provider: string) => configs.filter(config => config.provider === provider);

describe("discoveryDefaults", () => {
  it("recommends one Adzuna search by default, in the first covered country, and more only with ADZUNA_SEARCHES", () => {
    const p = profile("India", ["IN", "KE", "GB", "US"], ["Data analyst", "data analyst", "ML engineer", "Backend engineer", "SRE"]);
    expect(of(discoveryDefaults(p, adzuna).configs, "adzuna")).toEqual([{ provider: "adzuna", country: "in", query: "Data analyst" }]);
    expect(of(discoveryDefaults(p, { ...adzuna, ADZUNA_SEARCHES: "4" }).configs, "adzuna")).toEqual([
      ...["Data analyst", "ML engineer", "Backend engineer"].map(query => ({ provider: "adzuna", country: "in", query })),
      { provider: "adzuna", country: "gb", query: "Data analyst" }]);
    expect(of(discoveryDefaults(p, { ...adzuna, ADZUNA_SEARCHES: "50" }).configs, "adzuna")).toHaveLength(6);
    for (const value of ["0", "-3", "lots", ""]) expect(of(discoveryDefaults(p, { ...adzuna, ADZUNA_SEARCHES: value }).configs, "adzuna")).toHaveLength(1);
    expect(of(discoveryDefaults({ ...p, roles: [], keywords: ["python"] }, { ...adzuna, ADZUNA_SEARCHES: "6" }).configs, "adzuna"))
      .toEqual([{ provider: "adzuna", country: "in", query: "python" }, { provider: "adzuna", country: "gb", query: "python" }]);
    expect(discoveryDefaults(p, {}).skipped).toContainEqual({ provider: "adzuna", reason: adzunaSetup });
    expect(adzunaSetup).toMatch(/developer\.adzuna\.com.*evaluation key.*docker compose up -d --force-recreate/);
  });

  it("adds USAJOBS only with a key and for profiles open to the US", () => {
    const us = profile("US", ["US"], ["Analyst", "Engineer", "Designer"]);
    expect(of(discoveryDefaults(us, usajobs).configs, "usajobs")).toEqual([
      { provider: "usajobs", query: "Analyst", location: null }, { provider: "usajobs", query: "Engineer", location: null }]);
    expect(of(discoveryDefaults({ ...us, countries: [] }, usajobs).configs, "usajobs")).toHaveLength(2);
    expect(discoveryDefaults(us, {}).skipped).toContainEqual({ provider: "usajobs", reason: usajobsSetup });
    const india = discoveryDefaults({ ...us, countries: ["IN"] }, usajobs);
    expect(of(india.configs, "usajobs")).toEqual([]);
    expect(india.skipped.map(skip => skip.provider)).not.toContain("usajobs");
  });

  it("adds the alert mailbox only when alert import is ready", () => {
    const p = profile("Alerts", ["IN"], []);
    expect(of(discoveryDefaults(p, alerts).configs, "email-alerts")).toEqual([{ provider: "email-alerts", mailbox: "Job alerts" }]);
    expect(of(discoveryDefaults(p, { ...alerts, ALERT_MAILBOX: " Jobs " }).configs, "email-alerts")).toEqual([{ provider: "email-alerts", mailbox: "Jobs" }]);
    expect(of(discoveryDefaults(p, {}).configs, "email-alerts")).toEqual([]);
    expect(discoveryDefaults(p, {}).skipped.map(skip => skip.provider)).not.toContain("email-alerts");
    expect(discoveryDefaults(p, { ALERT_IMPORT_ENABLED: "true" }).skipped).toContainEqual({ provider: "email-alerts",
      reason: "Email alert import needs IMAP_HOST, SMTP_USER, SMTP_PASS in .env." });
  });
});

describe("autoMaintainSources", () => {
  const now = new Date("2026-12-01T00:00:00.000Z");
  const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  const keys = () => listSources().map(source => JSON.stringify(source.config)).sort();

  it("adds missing recommendations for every profile, idempotently and at most hourly", () => {
    profile("India", ["IN"], ["Data analyst"]);
    const first = autoMaintainSources(adzuna, now);
    expect(first.ran).toBe(true);
    expect(first.added.length).toBe(listSources().length);
    expect(listSources().map(source => source.config)).toContainEqual({ provider: "adzuna", country: "in", query: "Data analyst" });
    profile("Berlin", ["DE"], ["Designer"]);
    expect(autoMaintainSources(adzuna, later(30)).ran).toBe(false);
    const second = autoMaintainSources(adzuna, later(61));
    expect(second.added.map(source => source.config)).toEqual([{ provider: "arbeitnow" }, { provider: "adzuna", country: "de", query: "Designer" }]);
    const before = keys();
    expect(autoMaintainSources(adzuna, later(200)).added).toEqual([]);
    expect(keys()).toEqual(before);
  });

  it("keeps removed sources removed until added again by hand, and leaves paused sources paused", () => {
    const p = profile("India", ["IN"], ["Data analyst"]);
    autoMaintainSources(adzuna, now);
    const search = listSources().find(source => source.config.provider === "adzuna")!;
    const remotive = listSources().find(source => source.config.provider === "remotive")!;
    deleteSource(search.id);
    state.shortlistDatabase!.prepare("UPDATE sources SET enabled=0 WHERE id=?").run(remotive.id);
    expect(autoMaintainSources(adzuna, now, { force: true }).added).toEqual([]);
    expect(listSources().find(source => source.id === remotive.id)?.enabled).toBe(false);
    expect(listSources().some(source => source.config.provider === "adzuna")).toBe(false);
    // Add recommended (or adding the source by hand) clears the removal.
    enableDiscoveryDefaults(p.id, adzuna);
    expect(listSources().filter(source => source.config.provider === "adzuna")).toHaveLength(1);
    expect(listSources().find(source => source.id === remotive.id)?.enabled).toBe(false);
    deleteSource(listSources().find(source => source.config.provider === "adzuna")!.id);
    createSource(search.config);
    deleteSource(listSources().find(source => source.config.provider === "adzuna")!.id);
    createSource(search.config);
    expect(autoMaintainSources(adzuna, now, { force: true }).added).toEqual([]);
    expect(listSources().filter(source => source.config.provider === "adzuna")).toHaveLength(1);
  });

  it("does nothing when automation is off", () => {
    profile("India", ["IN"], []);
    expect(setAutoSources(false).autoSources).toBe(false);
    expect(autoMaintainSources(adzuna, now, { force: true })).toEqual({ ran: false, added: [], skipped: [] });
    expect(listSources()).toEqual([]);
    expect(automationStatus(adzuna)).toMatchObject({ autoSources: false, lastRunAt: null, adzuna: { ready: true }, usajobs: { ready: false } });
  });
});
