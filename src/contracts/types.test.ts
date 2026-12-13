import { describe, expect, it } from "vitest";
import { ApiError, Instant } from "./types";
import { defaultPreferences } from "../shared/preferences";
import { AddApplication, AlertPreviewQuery, Backup, CalendarEvent, Money, MoveStage, Preferences, SourceConfig, Stage, WebUrl, Workspace } from "./types";

const id = "1a000000-0000-4000-8000-000000000001";
describe("tracker contracts", () => {
  it("requires three fractional digits on wire timestamps", () => {
    expect(Instant.safeParse("2027-03-01T11:00:00.000Z").success).toBe(true);
    for (const fraction of ["", ".00", ".0000"]) {
      expect(Instant.safeParse(`2027-03-01T11:00:00${fraction}Z`).success).toBe(false);
    }
  });
  it("requires a retry interval only on rate-limit errors", () => {
    const error = { code: "rate_limited", message: "Try again in one minute." };
    expect(ApiError.safeParse({ error }).success).toBe(false);
    expect(ApiError.safeParse({ error: { ...error, retryAfterSeconds: 60 } }).success).toBe(true);
    expect(ApiError.safeParse({ error: { code: "payload_too_large", message: "Import exceeds the limit." } }).success).toBe(true);
  });
  it("creates valid defaults for the supplied time zone", () => {
    expect(defaultPreferences("Asia/Kolkata")).toEqual({ timezone: "Asia/Kolkata", email: null,
      frequency: "instant", quietHours: null, ghostAfterDays: 30, followUpDays: 14, weeklyGoal: null, notifyClosed: true, dailyTopMatches: false,
      alertTitles: [], alertExclude: [], alertMinScore: 70, alertMaxItems: 25 });
    expect(() => defaultPreferences("Invalid/Zone")).toThrow();
  });
  it("starts a saved application and permits each pipeline destination", () => {
    expect(AddApplication.parse({ profileId: id, listing: id }).stage).toBe("Saved");
    for (const stage of Stage.options) {
      expect(MoveStage.parse({ stage, expectedVersion: 0 }).stage).toBe(stage);
    }
    expect(MoveStage.safeParse({ stage: "Offer" }).success).toBe(false);
  });
  it("accepts overnight quiet hours and rejects ambiguous preferences", () => {
    const p = { email: null, frequency: "daily", timezone: "Asia/Kolkata",
      quietHours: { start: "22:00", end: "07:00" }, ghostAfterDays: null, followUpDays: 14 };
    expect(Preferences.safeParse(p).success).toBe(true);
    expect(Preferences.safeParse({ ...p, timezone: "Local" }).success).toBe(false);
    expect(Preferences.safeParse({ ...p, quietHours: { start: "22:00", end: "22:00" } }).success).toBe(false);
  });
  it("bounds the email filters", () => {
    const p = defaultPreferences("UTC");
    const ok = (changes: object) => Preferences.safeParse({ ...p, ...changes }).success;
    expect(ok({ alertTitles: ["SDE", "Software Engineer"], alertExclude: ["Senior"], alertMinScore: 50, alertMaxItems: 100 })).toBe(true);
    expect(Preferences.parse({ ...p, alertTitles: ["  SDE  "] }).alertTitles).toEqual(["SDE"]);
    for (const changes of [{ alertTitles: Array(21).fill("SDE") }, { alertExclude: [""] }, { alertMinScore: 49 }, { alertMinScore: 101 },
      { alertMinScore: 70.5 }, { alertMaxItems: 4 }, { alertMaxItems: 101 }, { alertTitles: null }]) expect(ok(changes), JSON.stringify(changes)).toBe(false);
    expect(AlertPreviewQuery.parse({ titles: [], exclude: [] })).toEqual({ titles: [], exclude: [], minScore: 70 });
    expect(AlertPreviewQuery.parse({ titles: ["SDE"], exclude: [], minScore: "85" }).minScore).toBe(85);
    expect(AlertPreviewQuery.safeParse({ titles: [], exclude: [], minScore: "abc" }).success).toBe(false);
    expect(AlertPreviewQuery.safeParse({ titles: [], exclude: [], extra: 1 }).success).toBe(false);
  });
  it("requires comparable units for monetary values", () => {
    expect(Money.safeParse({ amount: 0, currency: "INR", period: "month" }).success).toBe(true);
    expect(Money.safeParse({ amount: 1, currency: "USD" }).success).toBe(false);
  });
  it("accepts board names and public web links", () => {
    expect(SourceConfig.safeParse({ provider: "lever", slug: "acme", region: "eu" }).success).toBe(true);
    expect(SourceConfig.safeParse({ provider: "ashby", slug: "../acme" }).success).toBe(false);
    for (const provider of ["smartrecruiters", "workable", "recruitee"]) {
      expect(SourceConfig.safeParse({ provider, slug: "Freshworks" }).success).toBe(true);
      expect(SourceConfig.safeParse({ provider, slug: "a/b" }).success).toBe(false);
    }
    expect(SourceConfig.safeParse({ provider: "recruitee", slug: "my_co" }).success).toBe(false);
    expect(WebUrl.safeParse("javascript:alert(1)").success).toBe(false);
  });
  it("validates event ordering on records as well as input", () => {
    const event = { id, applicationId: id, title: "Systems interview", kind: "interview",
      startsAt: "2027-03-01T11:00:00.000Z", endsAt: null };
    expect(CalendarEvent.safeParse(event).success).toBe(true);
    expect(CalendarEvent.safeParse({ ...event, endsAt: event.startsAt }).success).toBe(false);
  });
  it("reads stored preferences and backups written before newer fields existed", () => {
    const p = { email: null, frequency: "weekly", timezone: "Asia/Kolkata", quietHours: null, ghostAfterDays: null, followUpDays: 14 };
    expect(Preferences.parse(p)).toMatchObject({ dailyTopMatches: false, notifyClosed: true,
      alertTitles: [], alertExclude: [], alertMinScore: 70, alertMaxItems: 25 });
    expect(Workspace.parse({ activeProfileId: null }).autoSources).toBe(true);
    const backup = { formatVersion: 1, profiles: [], activeProfileId: null, listings: [], applications: [], transitions: [], events: [], origins: [],
      sources: [{ id, enabled: true, config: { provider: "greenhouse", slug: "acme" } }] };
    expect(Backup.safeParse(backup).success).toBe(true);
    expect(Backup.safeParse({ ...backup, sources: [{ id, enabled: true, config: { provider: "workable", slug: "acme" } }] }).success).toBe(true);
  });
});
