import { describe, expect, it } from "vitest";
import { ApiError, Instant } from "./types";
import { defaultPreferences } from "../shared/preferences";
import { AddApplication, AlertPreviewQuery, Application, ApplyResult, Backup, CalendarEvent, Contact, ContactImportResult, ContactInput, ContactMatch, HiddenCompany,
  HideCompanyInput, MessageTemplate, MessageTemplateInput, Money, Month, MonthlyReport, MoveStage, Preferences, ProfileRef, SourceConfig, Stage, WebUrl, Workspace, WorkspacePatch } from "./types";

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
      alertTitles: [], alertExclude: [], alertMinScore: 60, alertMaxItems: 25, watchCompanies: [], reportFrequency: "monthly" });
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
      alertTitles: [], alertExclude: [], alertMinScore: 70, alertMaxItems: 25, watchCompanies: [], reportFrequency: "monthly" });
    expect(Workspace.parse({ activeProfileId: null })).toEqual({ activeProfileId: null, autoSources: true, combineEmails: true, pruneFailing: true });
    const backup = { formatVersion: 1, profiles: [], activeProfileId: null, listings: [], applications: [], transitions: [], events: [], origins: [],
      sources: [{ id, enabled: true, config: { provider: "greenhouse", slug: "acme" } }] };
    expect(Backup.safeParse(backup).success).toBe(true);
    expect(Backup.safeParse({ ...backup, sources: [{ id, enabled: true, config: { provider: "workable", slug: "acme" } }] }).success).toBe(true);
    expect(Backup.parse(backup)).toMatchObject({ contacts: [], templates: [], hiddenListings: [], hiddenCompanies: [] });
  });
  it("bounds the watch list and the activity report choice", () => {
    const p = defaultPreferences("UTC");
    const ok = (changes: object) => Preferences.safeParse({ ...p, ...changes }).success;
    expect(Preferences.parse({ ...p, watchCompanies: ["  Stripe "] }).watchCompanies).toEqual(["Stripe"]);
    for (const reportFrequency of ["monthly", "weekly", "off"]) expect(ok({ reportFrequency })).toBe(true);
    for (const changes of [{ watchCompanies: Array(101).fill("Acme") }, { watchCompanies: [""] }, { watchCompanies: null },
      { reportFrequency: "daily" }, { reportFrequency: null }]) expect(ok(changes), JSON.stringify(changes)).toBe(false);
    expect(ok({ watchCompanies: Array(100).fill("Acme") })).toBe(true);
  });
  it("patches workspace settings one or more at a time", () => {
    expect(WorkspacePatch.parse({ combineEmails: false })).toEqual({ combineEmails: false });
    expect(WorkspacePatch.parse({ autoSources: true })).toEqual({ autoSources: true });
    expect(WorkspacePatch.parse({ autoSources: false, combineEmails: true })).toEqual({ autoSources: false, combineEmails: true });
    for (const patch of [{}, { autoSources: undefined }, { combineEmails: "yes" }, { other: true }]) expect(WorkspacePatch.safeParse(patch).success).toBe(false);
  });
  it("validates hide requests and hidden companies", () => {
    expect(ProfileRef.safeParse({ profileId: id }).success).toBe(true);
    expect(ProfileRef.safeParse({ profileId: "p" }).success).toBe(false);
    expect(HideCompanyInput.parse({ profileId: id, company: " Acme " }).company).toBe("Acme");
    expect(HideCompanyInput.safeParse({ profileId: id, company: " " }).success).toBe(false);
    expect(HiddenCompany.safeParse({ company: "Acme Inc.", companyKey: "acme", hiddenAt: "2027-01-01T00:00:00.000Z" }).success).toBe(true);
    expect(HiddenCompany.safeParse({ company: "Acme Inc.", companyKey: "", hiddenAt: "2027-01-01T00:00:00.000Z" }).success).toBe(false);
  });
  it("fills absent contact details with null and rejects malformed ones", () => {
    expect(ContactInput.parse({ name: "Ada Lovelace", company: "Acme" }))
      .toEqual({ name: "Ada Lovelace", company: "Acme", position: null, url: null, email: null, connectedOn: null });
    expect(ContactInput.parse({ name: "Ada", company: "Acme", position: "  " }).position).toBeNull();
    const full = { name: "Ada", company: "Acme", position: "Engineer", url: "https://www.linkedin.com/in/ada", email: "ada@example.com", connectedOn: "2024-03-15" };
    expect(ContactInput.parse(full)).toEqual(full);
    for (const changes of [{ name: "" }, { company: "" }, { url: "javascript:alert(1)" }, { email: "ada" }, { connectedOn: "15 Mar 2024" }, { source: "manual" }]) {
      expect(ContactInput.safeParse({ ...full, ...changes }).success, JSON.stringify(changes)).toBe(false);
    }
    const contact = { ...full, id, source: "linkedin" };
    expect(Contact.safeParse(contact).success).toBe(true);
    expect(Contact.safeParse({ ...contact, source: "email" }).success).toBe(false);
    expect(ContactMatch.safeParse({ ...contact, match: "prefix" }).success).toBe(true);
    expect(ContactMatch.safeParse({ ...contact, match: "none" }).success).toBe(false);
    expect(ContactImportResult.safeParse({ added: 1, updated: 0, skipped: 2, issues: [{ row: 3, message: "No company." }] }).success).toBe(true);
    expect(ContactImportResult.safeParse({ added: 0, updated: 0, skipped: 0, issues: [{ row: 0, message: "x" }] }).success).toBe(false);
    expect(ContactImportResult.safeParse({ added: 0, updated: 0, skipped: 0, issues: Array(101).fill({ row: 1, message: "x" }) }).success).toBe(false);
  });
  it("keeps message templates within their channel and size", () => {
    expect(MessageTemplateInput.parse({ name: "Referral", channel: "linkedin", body: " Hi {name} " }))
      .toEqual({ name: "Referral", channel: "linkedin", subject: null, body: "Hi {name}" });
    expect(MessageTemplateInput.parse({ name: "Thanks", channel: "email", subject: "", body: "Hi" }).subject).toBeNull();
    for (const changes of [{ channel: "sms" }, { body: " " }, { body: "x".repeat(5001) }, { name: "" }]) {
      expect(MessageTemplateInput.safeParse({ name: "Referral", channel: "email", body: "Hi", ...changes }).success, JSON.stringify(changes)).toBe(false);
    }
    expect(MessageTemplateInput.safeParse({ name: "Referral", channel: "email", body: "x".repeat(5000) }).success).toBe(true);
    const at = "2027-01-01T00:00:00.000Z";
    expect(MessageTemplate.safeParse({ id, name: "Referral", channel: "email", subject: "Hello", body: "Hi", createdAt: at, updatedAt: at }).success).toBe(true);
  });
  it("describes one month of applications", () => {
    for (const month of ["2027-01", "2026-12", "1970-01", "9998-12"]) expect(Month.safeParse(month).success).toBe(true);
    for (const month of ["2027-13", "2027-00", "2027-1", "27-01", "2027-01-01", "0000-01", "0099-12", "1000-01", "1969-12", "9999-12"]) expect(Month.safeParse(month).success, month).toBe(false);
    const report = { month: "2027-01", applications: 4, responses: 1, responseRate: 0.25, interviews: 1, offers: 0, medianDaysToResponse: 6.5,
      byStage: [{ stage: "Applied", count: 3 }, { stage: "Interviewing", count: 1 }],
      bySource: [{ provider: "greenhouse", label: "Greenhouse", applications: 3, responses: 1, strongMatches: 2 },
        { provider: "manual", label: "Added by hand", applications: 1, responses: 0, strongMatches: 0 }],
      topCompanies: [{ company: "Acme", applications: 2 }] };
    expect(MonthlyReport.safeParse(report).success).toBe(true);
    expect(MonthlyReport.safeParse({ ...report, applications: 0, responses: 0, responseRate: null, medianDaysToResponse: null }).success).toBe(true);
    for (const changes of [{ responseRate: 1.5 }, { month: "2027-1" }, { topCompanies: Array(11).fill({ company: "Acme", applications: 1 }) },
      { bySource: [{ provider: "linkedin", label: "LinkedIn", applications: 1, responses: 0, strongMatches: 0 }] }]) {
      expect(MonthlyReport.safeParse({ ...report, ...changes }).success, JSON.stringify(changes)).toBe(false);
    }
  });
  it("reports whether applying created or moved an application", () => {
    const at = "2027-01-01T00:00:00.000Z";
    const application = Application.parse({ id, profileId: id, listingId: id, stage: "Applied", version: 1, createdAt: at, movedAt: at,
      details: { notes: "", contacts: [], resumeVersion: null, pay: null, links: [] } });
    expect(ApplyResult.safeParse({ application, created: true, previousStage: null }).success).toBe(true);
    expect(ApplyResult.safeParse({ application, created: false, previousStage: "Saved" }).success).toBe(true);
    expect(ApplyResult.safeParse({ application, created: false }).success).toBe(false);
  });
});
