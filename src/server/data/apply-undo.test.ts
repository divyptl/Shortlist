import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../../db/client";
import { defaultPreferences } from "../../shared/preferences";
import { applicationDetail, applyToListing, createApplication, editApplication, moveApplication, undoApply } from "./applications";
import { listingApplyDelete } from "./job-handlers";
import { createListing } from "./listings";
import { dashboard } from "./metrics";
import { saveProfile } from "./profiles";
import { monthlyReport } from "./reports";

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb> };
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; });
const db = () => state.shortlistDatabase!;
const savedAt = "2026-12-01T10:00:00.000Z", appliedAt = "2026-12-10T12:00:00.000Z", now = "2026-12-11T12:00:00.000Z";

function profile() {
  return saveProfile({ name: "Search", preferences: { ...defaultPreferences("UTC"), weeklyGoal: 3 }, opportunities: ["internship"], roles: [],
    keywords: [], locations: [], companies: [], experience: [], minimumPay: null, remoteOnly: false }).id;
}
const listing = (company = "Acme") => createListing({ title: "Analyst Intern", company, location: null, url: `https://example.org/jobs/${randomUUID()}`,
  remote: null, opportunity: "internship", experience: null, description: "", pay: null, postedAt: null }).id;
/** A Saved application with a known save time. */
function saved(pid: string, lid: string) {
  const app = createApplication({ profileId: pid, listing: lid, stage: "Saved" });
  db().prepare("UPDATE applications SET moved_at=?,created_at=? WHERE id=?").run(savedAt, savedAt, app.id);
  db().prepare("UPDATE transitions SET at=? WHERE application_id=?").run(savedAt, app.id);
  return app.id;
}
const totals = (pid: string) => ({ dashboard: dashboard(pid, now), report: monthlyReport(pid, "2026-12", "UTC") });
const del = (lid: string, query: Record<string, string>) => listingApplyDelete(
  new Request(`http://127.0.0.1:3000/api/listings/${lid}/apply?${new URLSearchParams(query)}`, { method: "DELETE" }), { params: Promise.resolve({ id: lid }) });

describe("undoing a one-click apply", () => {
  it("leaves no trace: Saved again with its old stage time, and the dashboard and monthly report as before", () => {
    const pid = profile(), lid = listing(), id = saved(pid, lid);
    const before = totals(pid);
    const applied = applyToListing(pid, lid, appliedAt).application;
    expect(totals(pid).dashboard.goal.done).toBe(1);
    expect(totals(pid).report.applications).toBe(1);
    const undone = undoApply(id, lid, applied.version);
    expect(undone).toMatchObject({ id, stage: "Saved", movedAt: savedAt, version: applied.version + 1 });
    expect(applicationDetail(id).history.map(t => [t.from, t.to, t.at])).toEqual([[null, "Saved", savedAt]]);
    expect(totals(pid)).toEqual(before);
    expect(before.dashboard.goal.done).toBe(0);
    expect(before.dashboard.response.submitted).toBe(0);
    expect(before.dashboard.funnel.find(f => f.stage === "Applied")!.count).toBe(0);
    expect(before.report.applications).toBe(0);
    // Applying for real later counts in that later week and month only.
    applyToListing(pid, lid, "2027-01-05T12:00:00.000Z");
    expect(monthlyReport(pid, "2026-12", "UTC").applications).toBe(0);
    expect(monthlyReport(pid, "2027-01", "UTC").applications).toBe(1);
  });

  it("restores the time of an earlier move back to Saved", () => {
    const pid = profile(), lid = listing(), id = saved(pid, lid);
    const later = "2026-12-05T08:00:00.000Z";
    const moved = moveApplication(id, { stage: "Withdrawn", expectedVersion: 0 }, "user", "2026-12-03T08:00:00.000Z");
    moveApplication(id, { stage: "Saved", expectedVersion: moved.version }, "user", later);
    const applied = applyToListing(pid, lid, appliedAt).application;
    expect(undoApply(id, lid, applied.version)).toMatchObject({ stage: "Saved", movedAt: later });
    expect(applicationDetail(id).history.map(t => t.to)).toEqual(["Saved", "Withdrawn", "Saved"]);
  });

  it("refuses when the application changed, is not at Applied from Saved, or belongs to another listing", () => {
    const pid = profile(), lid = listing(), id = saved(pid, lid);
    const applied = applyToListing(pid, lid, appliedAt).application;
    expect(() => undoApply(id, lid, applied.version + 1)).toThrow(/changed/);
    expect(() => undoApply(id, listing("Beta"), applied.version)).toThrow(/not found/);
    expect(() => undoApply(randomUUID(), lid, 0)).toThrow(/not found/);
    // A notes edit bumps the version, so an old Undo no longer applies.
    const edited = editApplication(id, { expectedVersion: applied.version, details: { notes: "x", contacts: [], links: [], resumeVersion: null, pay: null } });
    expect(() => undoApply(id, lid, applied.version)).toThrow(/changed/);
    const interviewing = moveApplication(id, { stage: "Interviewing", expectedVersion: edited.version });
    expect(() => undoApply(id, lid, interviewing.version)).toThrow(/changed/);
    // Created straight at Applied: there is no Saved stage to return to.
    const other = listing("Gamma"), created = applyToListing(pid, other, appliedAt).application;
    expect(() => undoApply(created.id, other, created.version)).toThrow(/changed/);
    expect(applicationDetail(created.id).application.stage).toBe("Applied");
  });

  it("answers the Jobs Undo request with the restored application and validates the query", async () => {
    const pid = profile(), lid = listing(), id = saved(pid, lid);
    const applied = applyToListing(pid, lid, appliedAt).application;
    expect((await del(lid, { applicationId: id, expectedVersion: "x" })).status).toBe(400);
    expect((await del(lid, { applicationId: "nope", expectedVersion: "1" })).status).toBe(400);
    expect((await del(lid, { applicationId: id })).status).toBe(400);
    expect((await del(lid, { applicationId: id, expectedVersion: String(applied.version + 1) })).status).toBe(409);
    const response = await del(lid, { applicationId: id, expectedVersion: String(applied.version) });
    expect(response.status).toBe(200);
    expect((await response.json()).data).toMatchObject({ id, stage: "Saved", movedAt: savedAt });
    expect((await del(lid, { applicationId: id, expectedVersion: String(applied.version) })).status).toBe(409);
  });
});
