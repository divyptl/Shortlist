import { z } from "zod";
import { AddApplication, AlertPreviewQuery, EditApplication, EventInput, Id, ListingFilters, ListingInput, MoveStage, ProfileInput, ProgramDeadline, RemovedSource, SourceConfig, SourcePatch, WatchInput, WebUrl, WorkspacePatch } from "../../contracts/types";
import { calendarFeed, enableDiscoveryDefaults, mailStatusFor, rotateCalendar, session, syncSource, testEmail } from "../integration/actions";
import { handleExport, handleImport } from "../integration/portability";
import { autoMaintainSources, automationStatus } from "../integration/discovery";
import { recentlyRemovedSources } from "../integration/prune";
import { assertNewProgram, listPrograms, setProgramDeadline } from "./programs";
import { capturePage, capturePreflight, captureTokenStatus, revokeCaptureToken, rotateCaptureToken } from "../integration/capture";
import { addEvent, applicationDetail, createApplication, deleteEvent, editApplication, editEvent, listApplications, moveApplication } from "./applications";
import { data, endpoint, parse } from "./http";
import { alertImportStatus, alertPreview } from "../../notifications";
import { getDb } from "../../db/client";
import { failure } from "../integration/http";
import { createListing, listingCountries, listMatches, lookupListing } from "./listings";
import { dashboard } from "./metrics";
import { findDuplicates, markFollowedUp, todayFor } from "./today";
import { uploadResume } from "../integration/resume";
import { createSource, deleteSource, enableSource, setResume, setWatch, setWeeklyGoal, getProfile, getWorkspaceSettings, listProfiles, listSources, saveProfile, selectProfile, setWorkspaceSettings } from "./profiles";

const ProfileRef = z.strictObject({ profileId: Id });
export const profilesGet = endpoint(() => data(listProfiles()));
/** Source upkeep after a profile change, so new roles get their searches. It never fails the save. */
function maintain<T>(saved: T) {
  try { autoMaintainSources(process.env, new Date(), { force: true }); }
  catch { console.error("Shortlist could not update recommended sources."); }
  return saved;
}
export const profilesPost = endpoint(async req => data(maintain(saveProfile(await parse(ProfileInput, req))), 201));
export const profileGet = endpoint((_, { id }) => data(getProfile(Id.parse(id))));
export const profilePut = endpoint(async (req, { id }) => data(maintain(saveProfile(await parse(ProfileInput, req), Id.parse(id)))));
export const workspaceGet = endpoint(() => data(getWorkspaceSettings()));
export const workspacePatch = endpoint(async req => {
  const patch = await parse(WorkspacePatch, req);
  const workspace = setWorkspaceSettings(patch);
  // Turning automation on adds the recommended sources now instead of at the next hourly check.
  return data(patch.autoSources ? maintain(workspace) : workspace);
});
export const automationGet = endpoint(() => data(automationStatus()));
export const automationRun = endpoint(() => {
  const { ran, added, skipped } = autoMaintainSources(process.env, new Date(), { force: true });
  return data({ ran, added: added.length, skipped });
});
export const activePut = endpoint(async req => data(selectProfile((await parse(ProfileRef, req)).profileId)));
export const sourcesGet = endpoint(() => data(listSources()));
export const sourcesRemovedGet = endpoint(() => data(recentlyRemovedSources().filter(entry => RemovedSource.safeParse(entry).success)));
export const sourcesPost = endpoint(async req => {
  const config = await parse(SourceConfig, req);
  if (config.provider === "email-alerts" && !alertImportStatus().enabled) {
    return failure("conflict", "Email alert import is experimental and off. Set ALERT_IMPORT_ENABLED=true in .env and restart Shortlist.");
  }
  if (config.provider === "program") assertNewProgram(config.url);
  return data(createSource(config), 201);
});
export const programsGet = endpoint(() => data(listPrograms()));
export const programPatch = endpoint(async (req, { id }) => data(setProgramDeadline(Id.parse(id), (await parse(ProgramDeadline, req)).deadline)));
export const sourcePatch = endpoint(async (req, { id }) => data(enableSource(Id.parse(id), (await parse(SourcePatch, req)).enabled)));
export const sourceDelete = endpoint((_, { id }) => {
  deleteSource(Id.parse(id));
  return new Response(null, { status: 204 });
});
export const resumePost = endpoint((req, { id }) => uploadResume(req, Id.parse(id)));
export const resumeDelete = endpoint((_, { id }) => data(setResume(Id.parse(id), null)));
export const sourceDefaults = endpoint(async req => data(enableDiscoveryDefaults((await parse(ProfileRef, req)).profileId)));
export const sourceSync = endpoint((_, { id }) => syncSource(Id.parse(id)));
export const listingsGet = endpoint((_, __, query) => {
  const profileId = Id.parse(query.get("profileId"));
  if (query.has("url")) return data(lookupListing(profileId, WebUrl.parse(query.get("url"))));
  const limit = z.coerce.number().int().min(1).max(200).parse(query.get("limit") ?? 50);
  const filters = ListingFilters.parse(Object.fromEntries(["q", "type", "season", "remote", "country", "postedWithinDays", "minScore", "skills", "hideTracked", "firstSeenAfter"]
    .flatMap(key => query.get(key) ? [[key, query.get(key)]] : [])));
  if (query.get("facet") === "countries") return data(listingCountries(profileId, filters));
  return Response.json(listMatches(profileId, query.get("cursor"), limit, { ...filters, fullyMeetsRequirements: query.get("fullyMeetsRequirements") === "true" }));
});
export const listingsPost = endpoint(async req => data(createListing(await parse(ListingInput, req)), 201));
export const appsGet = endpoint((_, __, q) => data(listApplications(Id.parse(q.get("profileId")))));
export const appsPost = endpoint(async req => data(createApplication(await parse(AddApplication, req)), 201));
export const appGet = endpoint((_, { id }) => data(applicationDetail(Id.parse(id))));
export const appPatch = endpoint(async (req, { id }) => data(editApplication(Id.parse(id), await parse(EditApplication, req))));
export const stagePost = endpoint(async (req, { id }) => data(moveApplication(Id.parse(id), await parse(MoveStage, req))));
export const eventsPost = endpoint(async (req, { id }) => data(addEvent(Id.parse(id), await parse(EventInput, req)), 201));
export const eventPut = endpoint(async (req, { id }) => data(editEvent(Id.parse(id), await parse(EventInput, req))));
export const eventDelete = endpoint((_, { id }) => {
  deleteEvent(Id.parse(id));
  return new Response(null, { status: 204 });
});
const GoalInput = z.strictObject({ weeklyGoal: z.int().min(1).max(100).nullable() });
export const goalPut = endpoint(async (req, { id }) => data(setWeeklyGoal(Id.parse(id), (await parse(GoalInput, req)).weeklyGoal)));
export const watchPut = endpoint(async (req, { id }) => {
  const { company, watch } = await parse(WatchInput, req);
  return data(setWatch(Id.parse(id), company, watch));
});
/** Repeated `titles` and `exclude` values, as the profile form would save them; blank values are ignored. */
export const alertPreviewGet = endpoint((_, { id }, q) => {
  const profileId = Id.parse(id);
  getProfile(profileId);
  const list = (key: string) => q.getAll(key).map(value => value.trim()).filter(Boolean);
  const { titles, exclude, minScore } = AlertPreviewQuery.parse({ titles: list("titles"), exclude: list("exclude"),
    ...q.get("minScore") ? { minScore: q.get("minScore") } : {} });
  return Response.json({ data: alertPreview(getDb(), profileId, { alertTitles: titles, alertExclude: exclude, alertMinScore: minScore }) },
    { headers: { "Cache-Control": "no-store" } });
});
export const todayGet = endpoint((_, __, q) => data(todayFor(Id.parse(q.get("profileId")))));
export const followUpPost = endpoint((_, { id }) => data(markFollowedUp(Id.parse(id))));
const DuplicateQuery = z.strictObject({ company: z.string().trim().min(1).max(240), title: z.string().trim().min(1).max(240),
  exclude: Id.optional(), profileId: Id.optional() });
export const duplicatesGet = endpoint((_, __, q) => {
  const { company, title, exclude, profileId } = DuplicateQuery.parse(Object.fromEntries(q));
  return data(findDuplicates(company, title, exclude, profileId));
});
export const metricsGet = endpoint((_, __, q) => data(dashboard(Id.parse(q.get("profileId")))));
export const emailTest = endpoint(async req => testEmail((await parse(ProfileRef, req)).profileId));
export const mailStatusGet = endpoint((_, __, q) => {
  const profileId = Id.parse(q.get("profileId"));
  getProfile(profileId);
  return mailStatusFor(profileId);
});
export const calendarRotate = endpoint(() => rotateCalendar());
export const calendarGet = endpoint((_, { token }) => calendarFeed(z.string().min(1).parse(token)), true);
export const exportGet = endpoint(req => handleExport(req));
export const importPost = endpoint(req => handleImport(req));
export const captureTokenGet = endpoint(() => captureTokenStatus());
export const captureTokenPost = endpoint(() => rotateCaptureToken());
export const captureTokenDelete = endpoint(() => revokeCaptureToken());
// Authenticated by the capture token instead of the session cookie, so the extension can call it from its own origin.
export const capturePost = endpoint(req => capturePage(req), true);
export const captureOptions = endpoint(req => capturePreflight(req), true);
export const sessionPost = endpoint(req => session(req), true);
export const sessionDelete = endpoint(req => session(req));
