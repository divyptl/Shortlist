import { countryCodes } from "../shared/countries";
import { z } from "zod";

export const Stage = z.enum(["Saved", "Applied", "Online Assessment", "Interviewing", "Offer", "Accepted", "Rejected", "Ghosted", "Withdrawn"]);
export const Opportunity = z.enum(["internship", "full-time", "part-time", "co-op", "research", "freelance"]);
export const Experience = z.enum(["student", "entry", "mid", "senior", "lead"]);
export const Provider = z.enum(["greenhouse", "lever", "ashby", "remotive", "adzuna", "arbeitnow", "remoteok", "usajobs", "email-alerts", "smartrecruiters", "workable", "recruitee", "program"]);
export const Id = z.uuid();
export const Instant = z.iso.datetime({ precision: 3 });
const label = z.string().trim().min(1).max(240);
const labels = z.array(label).max(100);
export const WebUrl = z.url({ protocol: /^https?$/, hostname: z.regexes.domain }).max(4096);
export const Money = z.strictObject({
  amount: z.number().nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  period: z.enum(["hour", "month", "year", "total"]),
});
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const zone = z.string().max(100).refine(value => {
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; }
  catch { return false; }
}, "Choose a valid time zone.");
export const Preferences = z.strictObject({
  email: z.email().nullable(),
  frequency: z.enum(["instant", "daily", "weekly"]),
  timezone: zone,
  quietHours: z.strictObject({ start: clock, end: clock }).refine(q => q.start !== q.end).nullable(),
  ghostAfterDays: z.int().min(1).max(365).nullable(),
  followUpDays: z.int().min(1).max(365),
  /** Applications to submit per week, shown on the dashboard and Today. Null hides the goal. */
  weeklyGoal: z.int().min(1).max(100).nullable().default(null),
  /** Email when a posting you saved but have not applied to stops appearing on its job boards. */
  notifyClosed: z.boolean().default(true),
  /** Email the top new matches once a day at the digest time, even when frequency is instant or weekly. */
  dailyTopMatches: z.boolean().default(false),
  /** Job emails only for titles naming one of these roles, with synonyms ("SDE" covers Software Engineer). Empty: any title. */
  alertTitles: z.array(label).max(20).default([]),
  /** Job emails never for titles containing one of these words or phrases, such as Senior. Wins over alertTitles. */
  alertExclude: z.array(label).max(20).default([]),
  /** Lowest match score that sends a job email. */
  alertMinScore: z.int().min(50).max(100).default(70),
  /** Most jobs listed in one digest email, best match first. */
  alertMaxItems: z.int().min(5).max(100).default(25),
  /** Companies to hear about as soon as they post a matching job. */
  watchCompanies: labels.default([]),
  /** Activity report email: weekly is the original weekly summary; monthly replaces it with a monthly report. */
  reportFrequency: z.enum(["monthly", "weekly", "off"]).default("monthly"),
});
export const Country = z.string().regex(/^[A-Z]{2}$/).refine(code => countryCodes.includes(code), "Choose an ISO country code.");
/** The hiring season a search targets, such as Summer 2027. Postings that name another season or year rank lower. */
export const Season = z.strictObject({ term: z.enum(["spring", "summer", "fall", "winter"]), year: z.int().min(2000).max(2200) });
/** The uploaded resume. Only the file name and the skills found in it are kept; the file and its text are discarded. */
export const Resume = z.strictObject({ fileName: label, uploadedAt: Instant, skills: labels });
export const ProfileInput = z.strictObject({
  name: label, opportunities: z.array(Opportunity).min(1).max(6).refine(v => new Set(v).size === v.length),
  roles: labels, keywords: labels, locations: labels, countries: z.array(Country).max(countryCodes.length).refine(codes => new Set(codes).size === codes.length).default([]), remoteOnly: z.boolean(),
  experience: z.array(Experience).max(5), companies: labels, skills: labels.default([]), graduationYear: z.int().min(1900).max(2200).nullable().default(null),
  /** The degree you are pursuing or hold, checked against what a posting asks for. */
  degree: z.enum(["bachelor", "master", "phd"]).nullable().default(null), minimumPay: Money.nullable(),
  preferences: Preferences,
  season: Season.nullable().default(null),
  resume: Resume.nullable().default(null),
});
export const Profile = ProfileInput.extend({ id: Id, createdAt: Instant });
/** autoSources: keep recommended sources in step with the active profile without pressing Add recommended. */
/** combineEmails: profiles sending to the same address on the same schedule (time zone, frequency, quiet hours) share one email per slot. */
export const Workspace = z.strictObject({ activeProfileId: Id.nullable(), autoSources: z.boolean().default(true), combineEmails: z.boolean().default(true),
  pruneFailing: z.boolean().default(true) });
export const WorkspacePatch = z.strictObject({ autoSources: z.boolean().optional(), combineEmails: z.boolean().optional(), pruneFailing: z.boolean().optional() })
  .refine(patch => Object.values(patch).some(value => value !== undefined), "Change at least one setting.");
const slug = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/);
export const SourceConfig = z.discriminatedUnion("provider", [
  z.strictObject({ provider: z.literal("greenhouse"), slug }),
  z.strictObject({ provider: z.literal("ashby"), slug }),
  z.strictObject({ provider: z.literal("lever"), slug, region: z.enum(["global", "eu"]) }),
  z.strictObject({ provider: z.literal("remotive") }),
  z.strictObject({ provider: z.literal("arbeitnow") }),
  z.strictObject({ provider: z.literal("adzuna"), country: z.string().regex(/^[a-z]{2}$/), query: label }),
  z.strictObject({ provider: z.literal("remoteok") }),
  z.strictObject({ provider: z.literal("usajobs"), query: label, location: label.nullable().default(null) }),
  z.strictObject({ provider: z.literal("email-alerts"), mailbox: label }),
  z.strictObject({ provider: z.literal("smartrecruiters"), slug }),
  z.strictObject({ provider: z.literal("workable"), slug }),
  // Recruitee boards live on a subdomain, so the name must also be a valid DNS label.
  z.strictObject({ provider: z.literal("recruitee"), slug: slug.regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/) }),
  // A research program's official page, watched for new text about applications and dates.
  z.strictObject({ provider: z.literal("program"), url: WebUrl.max(2000), name: z.string().trim().min(1).max(160), institute: z.string().trim().min(1).max(120),
    country: Country.nullable().default(null) }),
]);
export const ListingInput = z.strictObject({
  title: label, company: label, location: label.nullable(), country: Country.nullable().default(null), remote: z.boolean().nullable(),
  opportunity: Opportunity.nullable(), experience: Experience.nullable(), requirements: labels.default([]),
  description: z.string().max(100000), url: WebUrl.nullable(), pay: Money.nullable(),
  postedAt: Instant.nullable(),
});
export const Candidate = ListingInput.extend({ externalId: label, url: WebUrl });
export const Listing = ListingInput.extend({
  id: Id, firstSeenAt: Instant, lastSeenAt: Instant, closedAt: Instant.nullable(),
});
export const SkillFit = z.strictObject({ met: labels.default([]), missing: labels.default([]), total: z.int().nonnegative().default(0) });
export const Match = z.strictObject({ score: z.int().min(0).max(100), reasons: labels, fit: SkillFit.default({ met: [], missing: [], total: 0 }) });
const count = z.int().nonnegative();
export const SourcePatch = z.strictObject({ enabled: z.boolean() });
const SourceRecord = SourcePatch.extend({ id: Id, config: SourceConfig });
export const SourceStatus = SourceRecord.extend({
  nextPollAt: Instant, lastAttemptAt: Instant.nullable(), lastSuccessAt: Instant.nullable(),
  consecutiveFailures: count, backoffUntil: Instant.nullable(), lastError: z.string().nullable(),
  /** When the current run of failed syncs began; null while healthy. */
  failingSince: Instant.nullable().default(null),
  /** Research programs only: the application deadline you set, as a calendar date. */
  deadline: z.iso.date().nullable().default(null),
});
/** Sets or clears a research program's application deadline. */
export const ProgramDeadline = z.strictObject({ deadline: z.iso.date().nullable() });
/** A watched research program: its source, and the listing that stands for it once the page was read. */
export const ProgramStatus = z.strictObject({
  source: SourceStatus,
  listingId: Id.nullable(),
  /** When Shortlist last noticed new text about applications or dates; the first successful read until then. */
  changedAt: Instant.nullable(),
  /** The new lines found on that change, newest change only. */
  changes: z.array(z.string().max(500)).max(20),
});
/** A source Shortlist removed on its own because it kept failing. */
export const RemovedSource = z.strictObject({ config: SourceConfig, removedAt: Instant, reason: z.string() });
/** Discovery filters. Every field is optional; an absent field does not filter. */
export const ListingFilters = z.strictObject({
  q: z.string().trim().max(240).optional(),
  type: Opportunity.optional(),
  season: z.enum(["profile", "any"]).optional(),
  remote: z.enum(["remote", "onsite"]).optional(),
  country: z.string().regex(/^[A-Z]{2}$/).optional(),
  postedWithinDays: z.coerce.number().int().min(1).max(365).optional(),
  minScore: z.coerce.number().int().min(0).max(100).optional(),
  skills: z.enum(["most", "all"]).optional(),
  hideTracked: z.enum(["true", "false"]).transform(value => value === "true").optional(),
  /** Only listings first seen after this instant (the Jobs page "new since your last visit"). */
  firstSeenAfter: Instant.optional(),
});
const Origin = z.strictObject({ sourceId: Id, externalId: label, listingId: Id, url: WebUrl });
export const ListingView = z.strictObject({
  listing: Listing, match: Match.extend({ matchedAt: Instant, sortAt: Instant }),
  origins: z.array(Origin.extend({ provider: Provider })),
  /** People in the address book at the listing's company (same companyKey). Sent by /api/listings. */
  contactCount: z.int().nonnegative().optional(),
});
export class SourceError extends Error {
  readonly name = "SourceError";
  constructor(message: string, readonly retryAfterMs?: number) {
    super(message);
  }
}
/** This computer could not reach the network at all (no DNS, no route), so the provider is not at fault. */
export class OfflineError extends SourceError {
  constructor(readonly code: string) { super(`Network unreachable (${code})`); }
}
const OFFLINE_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "ENETDOWN", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
/** The network error code behind a failed fetch or DNS lookup, when it means there is no connection; otherwise null. */
export function offlineCode(error: unknown): string | null {
  for (let value: unknown = error, depth = 0; value && typeof value === "object" && depth < 4; value = (value as { cause?: unknown }).cause, depth++) {
    const code = (value as { code?: unknown }).code;
    if (typeof code === "string" && OFFLINE_CODES.has(code)) return code;
    const inner = (value as { errors?: unknown }).errors;
    if (Array.isArray(inner)) for (const item of inner) { const found = offlineCode(item); if (found) return found; }
  }
  return null;
}
/** One alert email as read from a mailbox. Only these fields reach an adapter. */
export type AlertMessage = Readonly<{ from: string; subject: string; html: string; text: string; receivedAt: string | null }>;
export interface AdapterContext {
  fetch: typeof fetch;
  signal: AbortSignal;
  /** Adzuna: app ID and key. USAJOBS: registered email (appId) and API key (appKey). */
  credentials?: Readonly<{ appId: string; appKey: string }>;
  /** Email alert import: reads recent messages from the named mailbox. Never fetches links. */
  readMailbox?: (mailbox: string, signal: AbortSignal) => AsyncIterable<AlertMessage>;
  /** Research programs: resolves a host name to its addresses, so private networks are refused. Tests pass their own. */
  resolveHost?: (hostname: string) => Promise<string[]>;
}
/** Page details sent by the browser extension. JSON-LD is the page's own schema.org JobPosting, if any. */
export const CaptureInput = z.strictObject({
  url: WebUrl, title: z.string().trim().max(1000).default(""),
  jobPosting: z.array(z.record(z.string(), z.unknown())).max(5).default([]),
});
export interface SourceAdapter {
  provider: z.infer<typeof Provider>;
  fetch(config: z.infer<typeof SourceConfig>, context: AdapterContext): AsyncIterable<z.infer<typeof Candidate>>;
}
/** A person noted on one application. Not to be confused with Contact, the workspace address book. */
export const ApplicationContact = z.strictObject({ name: label, email: z.email().nullable(), referral: z.boolean() });
export const Details = z.strictObject({
  notes: z.string().max(100000), contacts: z.array(ApplicationContact).max(100), resumeVersion: label.nullable(),
  pay: Money.nullable(), links: z.array(WebUrl).max(50),
});
export const AddApplication = z.strictObject({
  profileId: Id, listing: z.union([Id, ListingInput]), stage: Stage.default("Saved"),
});
export const MoveStage = z.strictObject({ stage: Stage, expectedVersion: z.int().nonnegative() });
export const EditApplication = z.strictObject({ details: Details, expectedVersion: z.int().nonnegative() });
export const Application = z.strictObject({
  id: Id, profileId: Id, listingId: Id, stage: Stage, version: z.int().nonnegative(),
  createdAt: Instant, movedAt: Instant, details: Details,
  /** Last time you followed up. Resets the follow-up reminder without changing the stage. */
  followedUpAt: Instant.nullable().default(null),
});
export const Transition = z.strictObject({
  id: Id, applicationId: Id, from: Stage.nullable(), to: Stage,
  actor: z.enum(["user", "scheduler", "import"]), at: Instant,
}).refine(t => t.from !== t.to, "A transition must change the stage.");
export const EventInput = z.strictObject({
  kind: z.enum(["deadline", "interview", "assessment"]), title: label, startsAt: Instant,
  endsAt: Instant.nullable(),
}).refine(e => !e.endsAt || Date.parse(e.endsAt) > Date.parse(e.startsAt), "End must follow start.");
export const CalendarEvent = EventInput.safeExtend({ id: Id, applicationId: Id });
export const ApplicationDetail = z.strictObject({
  application: Application, listing: Listing, match: Match.optional(), events: z.array(CalendarEvent), history: z.array(Transition),
});
export const Dashboard = z.strictObject({
  funnel: z.array(z.strictObject({ stage: Stage, count })).max(Stage.options.length),
  response: z.strictObject({ responded: count, submitted: count }).refine(r => r.responded <= r.submitted),
  weeks: z.array(z.strictObject({ weekStart: z.iso.date(), applications: count })).length(12),
  goal: z.strictObject({ target: z.int().min(1).max(100).nullable(), done: count, weeksMet: count }),
});
/** Another tracked application with the same company and role, in this or another profile. */
export const Duplicate = z.strictObject({
  applicationId: Id, profileId: Id, profileName: label, stage: Stage, title: label, company: label, sameProfile: z.boolean(),
});
const TodayApp = z.strictObject({ applicationId: Id, title: label, company: label, stage: Stage, version: z.int().nonnegative(), url: WebUrl.nullable() });
export const Today = z.strictObject({
  events: z.array(TodayApp.extend({ eventId: Id, kind: z.enum(["deadline", "interview", "assessment"]), eventTitle: label, startsAt: Instant })),
  followUps: z.array(TodayApp.extend({ since: Instant, days: count })),
  closed: z.array(TodayApp.extend({ closedAt: Instant })),
  matches: z.array(z.strictObject({ listingId: Id, title: label, company: label, location: label.nullable(), url: WebUrl.nullable(),
    score: z.int().min(70).max(100), matchedAt: Instant, trackedIn: z.array(label).default([]) })),
  goal: z.strictObject({ target: z.int().min(1).max(100).nullable(), done: count }),
});
/** Email filters to try before saving them. Absent values use the defaults. */
export const AlertPreviewQuery = z.strictObject({
  titles: Preferences.shape.alertTitles, exclude: Preferences.shape.alertExclude,
  minScore: z.coerce.number().int().min(50).max(100).default(70),
});
/** Of the open listings first seen in the last `days` days scoring 50% or more (`matching`), how many the filters would email. */
export const AlertPreview = z.strictObject({ days: count, matching: count, emailed: count, examples: z.array(label).max(5) });
export const ImportPreview = z.strictObject({
  format: z.enum(["csv", "json"]), toInsert: count, unchanged: count, issueCount: count,
  issues: z.array(z.strictObject({
    collection: label, row: z.int().positive().nullable(), message: z.string(),
  })).max(100),
});
export const TestEmailResult = z.strictObject({
  status: z.literal("accepted"), transport: z.enum(["smtp", "resend"]),
  provider: z.string().min(1).max(240).default("the mail provider"),
  recipient: z.email(), messageId: z.string().min(1), acceptedAt: Instant,
});
export const MailFailureReason = z.enum(["no_recipient", "not_configured", "auth_rejected", "unreachable", "tls_mismatch", "provider_rejected"]);
export const MailTestOutcome = z.strictObject({
  status: z.enum(["accepted", "failed"]), at: Instant, provider: z.string().max(240).nullable(),
  reason: MailFailureReason.nullable(), message: z.string().max(500),
});
export const MailStatus = z.strictObject({
  transport: z.enum(["smtp", "resend"]).nullable(), provider: z.string().max(240).nullable(), configured: z.boolean(),
  missing: z.array(z.string().regex(/^[A-Z][A-Z0-9_]*$/)).max(10), recipientSet: z.boolean(),
  lastTest: MailTestOutcome.nullable().default(null),
});
export const DiscoveryDefaults = z.strictObject({
  sources: z.array(SourceStatus), skipped: z.array(z.strictObject({ provider: Provider, reason: z.string() })).default([]),
});
/** Body of the hide routes and other requests naming only a profile. */
export const ProfileRef = z.strictObject({ profileId: Id });
export const HideCompanyInput = z.strictObject({ profileId: Id, company: label });
/** Watch or stop watching one company, for the Jobs page star. */
export const WatchInput = z.strictObject({ company: label, watch: z.boolean() });
/** A company hidden for one profile. companyKey (see shared/company-key) is what listings are compared on. */
export const HiddenCompany = z.strictObject({ company: label, companyKey: z.string().min(1).max(2000), hiddenAt: Instant });
const HiddenListing = z.strictObject({ profileId: Id, listingId: Id, hiddenAt: Instant });
const nullableText = z.string().trim().max(240).transform(value => value || null).nullable().default(null);
/** A person in the address book, added by hand or imported from a LinkedIn connections export. connectedOn is YYYY-MM-DD. */
export const ContactInput = z.strictObject({
  name: label, company: label, position: nullableText, url: WebUrl.nullable().default(null),
  email: z.email().max(320).nullable().default(null), connectedOn: z.iso.date().nullable().default(null),
});
export const Contact = z.strictObject({
  id: Id, name: label, company: label, position: label.nullable(), url: WebUrl.nullable(), email: z.email().max(320).nullable(),
  connectedOn: z.iso.date().nullable(), source: z.enum(["linkedin", "manual"]),
});
/** exact: same companyKey as the asked-for company; prefix: one name extends the other, such as Google and Google Cloud. */
export const ContactMatch = Contact.extend({ match: z.enum(["exact", "prefix"]) });
export const ContactImportResult = z.strictObject({
  added: count, updated: count, skipped: count,
  issues: z.array(z.strictObject({ row: z.int().positive(), message: z.string().max(500) })).max(100),
});
export const MessageTemplateInput = z.strictObject({
  name: label, channel: z.enum(["email", "linkedin"]), subject: nullableText, body: z.string().trim().min(1).max(5000),
});
export const MessageTemplate = MessageTemplateInput.extend({
  id: Id, subject: label.nullable(), createdAt: Instant, updatedAt: Instant,
});
/** A calendar month, YYYY-MM. */
/** Years 1970 to 9998: report bounds are computed for the month and the one after it, which dates outside this range cannot hold. */
export const Month = z.string().regex(/^(19[7-9]\d|[2-9]\d{3})-(0[1-9]|1[0-2])$/, "Use a month such as 2027-03.")
  .refine(month => !month.startsWith("9999"), "Use a month such as 2027-03.");
/** One month of applications for a profile. Sources without a job board origin (added by hand or captured) are "manual". */
export const MonthlyReport = z.strictObject({
  month: Month, applications: count, responses: count, responseRate: z.number().min(0).max(1).nullable(),
  interviews: count, offers: count, medianDaysToResponse: z.number().nonnegative().nullable(),
  byStage: z.array(z.strictObject({ stage: Stage, count })).max(Stage.options.length),
  bySource: z.array(z.strictObject({ provider: z.union([Provider, z.literal("manual")]), label, applications: count, responses: count, strongMatches: count })).max(Provider.options.length + 1),
  topCompanies: z.array(z.strictObject({ company: label, applications: count })).max(10),
});
export const ApplyResult = z.strictObject({ application: Application, created: z.boolean(), previousStage: Stage.nullable() });
export const Backup = z.strictObject({
  formatVersion: z.literal(1), profiles: z.array(Profile).max(100), activeProfileId: Id.nullable(),
  listings: z.array(Listing).max(100000), applications: z.array(Application).max(25000),
  transitions: z.array(Transition).max(250000), events: z.array(CalendarEvent).max(100000),
  sources: z.array(SourceRecord).max(1000), origins: z.array(Origin).max(250000),
  // Added after format 1 shipped; older backups omit them.
  contacts: z.array(Contact.extend({ createdAt: Instant })).max(100000).default([]), templates: z.array(MessageTemplate).max(1000).default([]),
  hiddenListings: z.array(HiddenListing).max(250000).default([]), hiddenCompanies: z.array(HiddenCompany.extend({ profileId: Id })).max(100000).default([]),
});
const ErrorBody = z.strictObject({
  message: z.string(), fields: z.record(z.string(), z.string()).optional(),
});
export const ApiError = z.strictObject({ error: z.discriminatedUnion("code", [
  ErrorBody.extend({ code: z.enum(["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "unavailable", "payload_too_large"]) }),
  ErrorBody.extend({ code: z.literal("rate_limited"), retryAfterSeconds: count }),
]) });
export type ProfileData = z.infer<typeof Profile>;
export type ListingData = z.infer<typeof Listing>;
export type ApplicationData = z.infer<typeof Application>;
