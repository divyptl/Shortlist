import { countryOptions, locationCountries, locationCountry, structuredCountry } from "../shared/countries";
import { Candidate, ListingInput, OfflineError, offlineCode, Profile, SourceAdapter, SourceConfig, SourceError } from "../contracts/types";
import { canonicalSkill, extractRequirements, softSkills } from "./skill-taxonomy";
import { alertLinks } from "./email-alerts";
import { readProgramPage } from "./programs";
import { seasonLabel, seasonMatch } from "./season";
import { starters } from "../features/settings/boards";
import { titleMatches } from "../shared/titles";
import { degreeLabels, eligibility, graduationLabel, YEARS_LIMIT } from "./eligibility";

type Config = typeof SourceConfig._output;
type ProfileData = typeof Profile._output;
type ListingData = typeof ListingInput._output;
type CandidateData = typeof Candidate._output;
type Context = Parameters<SourceAdapter["fetch"]>[1];
type Obj = Record<string, unknown>;
const UA = "Shortlist/1.0 (+self-hosted opportunity discovery)";
const MAX_PAGES = 10;
/** Adzuna counts every page as a call, and evaluation keys have small limits: at most 3 pages (150 newest results) per sync. */
export const ADZUNA_PAGES = 3;
const TIMEOUT_MS = 15_000;
/** Largest provider response read into memory. Larger bodies fail the sync instead of exhausting memory. */
export const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
const obj = (value: unknown): Obj => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Obj : {};
const get = (value: unknown, key: string): unknown => obj(value)[key];
const text = (value: unknown): string => typeof value === "string" ? value.trim() : "";
const scalar = (value: unknown): string => typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
const plain = (value: unknown): string => text(value).replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/\s+/g, " ").trim();
const instant = (value: unknown, seconds = false): string | null => {
  const raw = typeof value === "number" ? (seconds ? value * 1000 : value) : text(value);
  if (raw === "") return null;
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};
const absolute = (value: unknown, origin: string): string | null => {
  const raw = text(value);
  if (!raw) return null;
  try { const url = new URL(raw, origin); return /^https?:$/.test(url.protocol) ? url.toString() : null; }
  catch { return null; }
};
function money(min: unknown, max: unknown, currency: unknown, period: unknown): ListingData["pay"] {
  const amount = typeof min === "number" && typeof max === "number" ? (min + max) / 2 : typeof min === "number" ? min : typeof max === "number" ? max : null;
  const code = text(currency).toUpperCase();
  const rawPeriod = text(period).toLowerCase();
  const normalizedPeriod = ["hour", "month", "year", "total"].includes(rawPeriod) ? rawPeriod : "year";
  return amount !== null && /^[A-Z]{3}$/.test(code) ? { amount, currency: code, period: normalizedPeriod as "hour" | "month" | "year" | "total" } : null;
}
/** Lower case words separated by single spaces, so the patterns below match whole words only ("intern" never matches "International"). */
const levelWords = (value: unknown) => text(value).toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const words = (source: string, flags = "") => new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, "u" + flags);
const INTERN = words("interns?|internships?");
const CO_OP = words("co ?ops?|co ?operative education");
/**
 * Research positions. A PhD alone is a degree requirement ("Software Engineer, PhD" is a full-time job for PhD
 * graduates); it means research only as a doctoral position, fellowship or studentship.
 */
const RESEARCH = words("research|researchers?|postdocs?|postdoctoral|post doctoral|fellowships?|studentships?|ph ?d (?:fellows?|positions?|candidates?|students?|programs?|programmes?|scholarships?|projects?)");
/** Before SCORING_VERSION 4 any "PhD" made a title research. */
const RESEARCH_BEFORE_4 = words("research|researchers?|ph ?d|postdocs?|postdoctoral|post doctoral");
const PHD = words("ph ?d");
const FREELANCE = words("freelance|freelancers?|contractors?|self employed");
const PART_TIME = words("part ?time");
const FULL_TIME = words("full ?time|permanent");
/** Bare employment-type values. Inside a title "regular" and "contract" are ordinary words ("Contracts Manager"). */
const TYPE_ONLY: Record<string, NonNullable<ListingData["opportunity"]>> = { regular: "full-time", "regular employee": "full-time", contract: "freelance", "contract to hire": "freelance" };
/** Singular "lead" only: "Leads" is a noun in titles ("Sales Leads Specialist", "Engineer, Leads Platform"). */
const LEAD = words("lead|principal|directors?|head of");
const LEAD_GENERATION = words("lead generation", "g");
/** "Staff" is a level only before a technical role: "Staff Engineer" is senior; "Staff Accountant" and "Medical Staff" are not. */
const SENIOR = words("senior|sr|expert|staff(?: [\\p{L}\\p{N}]+){0,3} (?:engineers?|developers?|scientists?|architects?|designers?|researchers?|product managers?|sre)");
const STUDENT = words("students?|interns?|internships?|(?:post ?|under)?graduates?|new grads?|entry level|junior|jr|early careers?");
const MID = words("mid ?level|intermediate");
/** Level fields that name experience without a level. Inside a title "experience" is a subject ("Customer Experience Manager"). */
const ENTRY = /^(?:experienced?(?: (?:hire|level|professional))?|professional)$/;
const level = (value: string): "lead" | "senior" | null => LEAD.test(value.replace(LEAD_GENERATION, " ")) ? "lead" : SENIOR.test(value) ? "senior" : null;
/**
 * The opportunity type named by an employment-type field or a title. A title that names a level ("Senior Manager,
 * Intern Programs") is a job about interns, not an internship, so the level wins over "intern" and "co-op".
 */
export function opportunity(value: unknown): ListingData["opportunity"] {
  return readOpportunity(value, false);
}
/** The type the reader before SCORING_VERSION 4 gave, so stored values it produced can be read again. */
export function opportunityBefore4(value: unknown): ListingData["opportunity"] {
  return readOpportunity(value, true);
}
function readOpportunity(value: unknown, before4: boolean): ListingData["opportunity"] {
  const normalized = levelWords(value);
  if (!normalized) return null;
  const leveled = level(normalized) !== null;
  if (!leveled && INTERN.test(normalized)) return "internship";
  if (!leveled && CO_OP.test(normalized)) return "co-op";
  if ((before4 ? RESEARCH_BEFORE_4 : RESEARCH).test(normalized)) return "research";
  if (FREELANCE.test(normalized)) return "freelance";
  if (PART_TIME.test(normalized)) return "part-time";
  if (FULL_TIME.test(normalized)) return "full-time";
  // A job asking for a PhD that names no other type is a full-time role for graduates.
  if (!before4 && PHD.test(normalized)) return "full-time";
  return TYPE_ONLY[normalized] ?? null;
}
const STAFF = "managers?|coordinators?|recruiters?|mentors?|supervisors?|advis[eo]rs?|administrators?|directors?";
/** A job running interns or their program ("Internship Program Manager", "Coordinator, Intern Programs"), which is not an internship. */
const ABOUT_INTERNS = words(`(?:interns?|internships?|co ?ops?) (?:(?:program|programme)s? )?(?:${STAFF})|(?:${STAFF})(?: [\\p{L}\\p{N}]+){0,2} (?:interns?|internships?|co ?ops?) (?:program|programme)s?`);
/**
 * The type for a posting whose board gave `kind`. Boards often fill that field with working hours ("full_time" on
 * "Software Development Intern"), so a title naming an internship or co-op wins over any other type.
 */
export function titledOpportunity(title: string, kind: ListingData["opportunity"]): ListingData["opportunity"] {
  if (kind === "internship" || kind === "co-op") return kind;
  const named = opportunity(title);
  return (named === "internship" || named === "co-op") && !ABOUT_INTERNS.test(levelWords(title)) ? named : kind;
}
/** The experience level named by a level field or a title. An explicit level ("Lead Recruiter, Early Careers") wins over student words. */
export function experience(value: unknown): ListingData["experience"] {
  const normalized = levelWords(value);
  if (!normalized) return null;
  const named = level(normalized);
  if (named) return named;
  if (STUDENT.test(normalized)) return "student";
  if (MID.test(normalized)) return "mid";
  if (ENTRY.test(normalized)) return "entry";
  return null;
}
function normalize(input: Obj, provider: string, fallbackCompany: string, baseUrl?: unknown, posted?: unknown, period?: unknown, seconds = false): CandidateData | null {
  const title = plain(input.title ?? input.name ?? input.position);
  const rawUrl = baseUrl ?? input.absolute_url ?? input.hostedUrl ?? input.hosted_url ?? input.url ?? input.apply_url ?? input.redirect_url ?? input.job_url;
  const url = absolute(rawUrl, "https://invalid.local/");
  if (!title || !url || new URL(url).hostname === "invalid.local") return null;
  const rawLocation = input.location ?? input.locationName ?? input.location_name ?? input.candidate_required_location ?? input.city;
  const location = plain(typeof rawLocation === "string" ? rawLocation : get(rawLocation, "name") ?? get(rawLocation, "location") ?? get(rawLocation, "display_name")) || null;
  const description = plain(input.content ?? input.description ?? input.descriptionPlain ?? input.description_plain ?? input.jobDescription).slice(0, 100000);
  const rawRemote = input.remote ?? input.isRemote ?? input.is_remote;
  const remote = typeof rawRemote === "boolean" ? rawRemote : /\b(remote|anywhere)\b/i.test(`${location ?? ""} ${plain(input.workplace_type ?? input.workplaceType)}`) ? true : null;
  const comp = obj(input.compensation ?? input.salary ?? input.salaryRange ?? input.salary_range);
  const postedAt = instant(posted ?? input.updated_at ?? input.updatedAt ?? input.published_at ?? input.publication_date ?? input.created_at ?? input.createdAt, seconds);
  const rawId = scalar(input.id ?? input.requisition_id ?? input.shortcode ?? input.slug ?? url);
  const companyRaw = input.company_name ?? input.companyName ?? input.organization ?? input.company;
  const company = plain(typeof companyRaw === "object" ? get(companyRaw, "name") ?? get(companyRaw, "display_name") : companyRaw) || fallbackCompany;
  const normalizedPay = money(comp.min ?? comp.minimum ?? input.salary_min, comp.max ?? comp.maximum ?? input.salary_max, comp.currency ?? input.salary_currency ?? input.currency, comp.period ?? input.salary_period ?? period);
  const kind = titledOpportunity(title, opportunity(input.commitment ?? input.employmentType ?? input.employment_type ?? input.type ?? input.contract_time ?? input.job_type ?? input.title));
  const level = input.level !== undefined ? input.level as ListingData["experience"] : experience(input.experience ?? input.seniority ?? input.seniorityLevel ?? input.seniority_level ?? input.title);
  const country = [input.countryCode, input.country_code, input.country, get(rawLocation, "countryCode"),
    get(rawLocation, "country"), get(get(input.address, "postalAddress"), "addressCountry")]
    .map(structuredCountry).find(Boolean) ?? (locationCountries(location).length ? locationCountry(location) : locationCountry(title));
  const parsed = Candidate.safeParse(clipped({ country, externalId: `${provider}:${rawId}`, title, company, location, remote, opportunity: kind, experience: level, requirements: extractRequirements(`${title} ${description}`), description, url, pay: normalizedPay, postedAt }));
  return parsed.success ? parsed.data : null;
}
const clip = (value: string | null) => value && value.length > 240 ? value.slice(0, 239).trimEnd() + "…" : value;
/** Shortens over-long labels so one unusual posting fits the contract instead of failing its whole board. */
function clipped<T extends { title: string; company: string; location: string | null; externalId: string }>(candidate: T): T {
  return { ...candidate, title: clip(candidate.title)!, company: clip(candidate.company)!, location: clip(candidate.location), externalId: clip(candidate.externalId)! };
}
/** Yields a candidate that passes validation and skips one that doesn't, so a single bad posting never fails a sync. */
function* emit(candidate: CandidateData) {
  const parsed = Candidate.safeParse(clipped(candidate));
  if (parsed.success) yield parsed.data;
}

async function request(context: Context, url: URL, headers: Record<string, string> = {}): Promise<unknown> {
  if (context.signal.aborted) throw new SourceError("Source request aborted");
  const controller = new AbortController();
  const abort = () => controller.abort(context.signal.reason);
  context.signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error("Source request timed out")), TIMEOUT_MS);
  try {
    const response = await context.fetch(url, { signal: controller.signal, redirect: "error", headers: { "User-Agent": UA, Accept: "application/json", ...headers } });
    if (!response.ok) {
      const retryAfter = response.headers.get("retry-after");
      const retryMs = retryAfter ? (/^\d+(\.\d+)?$/.test(retryAfter) ? Number(retryAfter) * 1000 : Math.max(0, Date.parse(retryAfter) - Date.now())) : 0;
      throw new SourceError(`Provider returned HTTP ${response.status}`, retryMs > 0 ? retryMs : undefined);
    }
    return JSON.parse(await boundedText(response)) as unknown;
  } catch (error) {
    if (error instanceof SourceError) throw error;
    if (context.signal.aborted) throw new SourceError("Source request aborted");
    const offline = offlineCode(error);
    if (offline) throw new OfflineError(offline);
    throw new SourceError(error instanceof Error ? error.message : "Source request failed");
  } finally { clearTimeout(timer); context.signal.removeEventListener("abort", abort); }
}
async function boundedText(response: Response): Promise<string> {
  if (Number(response.headers.get("content-length")) > MAX_RESPONSE_BYTES) throw new SourceError("Provider response is too large");
  if (!response.body) return await response.text();
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new SourceError("Provider response is too large"); }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks, total));
}
/** Syncs that stopped at MAX_PAGES with postings left over. A partial list is no evidence that a missing posting closed. */
const partialRuns = new WeakSet<AbortSignal>();
export const truncated = (signal: AbortSignal) => partialRuns.has(signal);
/** A readable company name for a board slug that carries none: "acme-labs" becomes "Acme Labs"; mixed case is kept. */
export function companyFromSlug(slug: string): string {
  const words = slug.split(/[-_]+/).filter(Boolean);
  if (/[a-z]/.test(slug) && /[A-Z]/.test(slug)) return words.join(" ");
  return words.map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(" ") || slug;
}
const starterName = (provider: string, slug: string) => starters.find(({ board }) => board.provider === provider && board.slug.toLowerCase() === slug.toLowerCase())?.name;
/** Curated starter names win over the slug, so Lever's "zoox" reads "Zoox" and Greenhouse's long legal names stay short. */
function boardCompany(provider: string, slug: string): string {
  return starterName(provider, slug) ?? companyFromSlug(slug);
}
/** Curated starter names also win over the name a board reports, so Swiggy's board reading "SWIGGY" shows as "Swiggy". */
const reportedCompany = (provider: string, slug: string, reported: unknown) => starterName(provider, slug) ?? (text(reported) || companyFromSlug(slug));
type Level = NonNullable<ListingData["experience"]>;
/** Board level codes are coarse, so a level named in the title wins. Unknown codes leave the title to decide. */
const boardLevel = (title: unknown, code: unknown, levels: Record<string, Level>) => experience(title) ?? levels[text(code)] ?? null;
const SR_LEVELS: Record<string, Level> = { internship: "student", entry_level: "entry", associate: "entry", mid_senior_level: "mid", director: "lead", executive: "lead" };
const RECRUITEE_LEVELS: Record<string, Level> = { student_college: "student", student_school: "student", entry_level: "entry", mid_level: "mid",
  manager: "lead", senior_manager: "lead", executive: "lead" };

function adapter(provider: SourceAdapter["provider"], run: (config: Config, context: Context) => AsyncIterable<CandidateData>): SourceAdapter {
  return { provider, async *fetch(config, context) { if (config.provider !== provider) throw new SourceError("Source configuration does not match adapter"); yield* run(config, context); } };
}

const greenhouse = adapter("greenhouse", async function* (config, context) {
  const slug = (config as Extract<Config, {provider:"greenhouse"}>).slug;
  const result = obj(await request(context, new URL(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`)));
  const company = boardCompany("greenhouse", slug);
  for (const item of Array.isArray(result.jobs) ? result.jobs : []) { const row = obj(item); const candidate = normalize(row, "greenhouse", company, row.absolute_url, row.updated_at); if (candidate) yield candidate; }
});
const lever = adapter("lever", async function* (config, context) {
  const value = config as Extract<Config, {provider:"lever"}>;
  const host = value.region === "eu" ? "https://api.eu.lever.co" : "https://api.lever.co";
  const company = boardCompany("lever", value.slug); let offset = 0;
  for (let page = 0; ; page++) {
    if (page === MAX_PAGES) { partialRuns.add(context.signal); break; }
    const url = new URL(`/v0/postings/${encodeURIComponent(value.slug)}`, host);
    url.searchParams.set("mode", "json"); url.searchParams.set("skip", String(offset)); url.searchParams.set("limit", "100");
    const data = await request(context, url);
    const rows = Array.isArray(data) ? data : [];
    for (const item of rows) {
      const row = obj(item); const categories = obj(row.categories);
      const candidate = normalize({ ...row, title: row.text, location: categories.location, country: row.country ?? categories.country }, "lever", company, row.hostedUrl, row.createdAt ?? row.updatedAt);
      if (candidate) { candidate.location = plain(categories.location) || null; candidate.opportunity = titledOpportunity(candidate.title, opportunity(categories.commitment)); yield* emit(candidate); }
    }
    if (rows.length < 100) break;
    offset += rows.length;
  }
});
const ashby = adapter("ashby", async function* (config, context) {
  const slug = (config as Extract<Config, {provider:"ashby"}>).slug;
  const result = obj(await request(context, new URL(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`)));
  const company = boardCompany("ashby", slug);
  for (const item of Array.isArray(result.jobs) ? result.jobs : []) {
    const row = obj(item); if (row.isListed === false) continue;
    const comp = obj(row.compensation); // Ashby marks hybrid jobs as remote too; only its workplace type tells them apart.
    const hybrid = /^(?:hybrid|onsite)$/i.test(text(row.workplaceType));
    const candidate = normalize(hybrid ? { ...row, isRemote: false } : row, "ashby", company, row.jobUrl, row.publishedAt);
    if (candidate) { candidate.pay = money(comp.minValue ?? comp.min, comp.maxValue ?? comp.max, comp.currencyCode ?? comp.currency, comp.interval ?? comp.period); yield* emit(candidate); }
  }
});
const remotive = adapter("remotive", async function* (_config, context) {
  const result = obj(await request(context, new URL("https://remotive.com/api/remote-jobs")));
  for (const item of Array.isArray(result.jobs) ? result.jobs : []) {
    const row = obj(item); const candidate = normalize(row, "remotive", text(row.company_name) || "Unknown company", row.url, row.publication_date, "year");
    if (candidate) { candidate.remote = true; candidate.opportunity = titledOpportunity(candidate.title, opportunity(row.job_type)); yield* emit(candidate); }
  }
});
const adzuna = adapter("adzuna", async function* (config, context) {
  const value = config as Extract<Config, {provider:"adzuna"}>; const credentials = context.credentials;
  if (!credentials?.appId || !credentials.appKey) throw new SourceError("Adzuna credentials are not configured");
  const currency: Record<string, string> = { au:"AUD", at:"EUR", be:"EUR", br:"BRL", ca:"CAD", ch:"CHF", de:"EUR", es:"EUR", fr:"EUR", gb:"GBP", in:"INR", it:"EUR", nl:"EUR", nz:"NZD", pl:"PLN", sg:"SGD", us:"USD", za:"ZAR" };
  for (let page = 1; page <= ADZUNA_PAGES; page++) {
    const url = new URL(`/v1/api/jobs/${encodeURIComponent(value.country)}/search/${page}`, "https://api.adzuna.com");
    url.searchParams.set("app_id", credentials.appId); url.searchParams.set("app_key", credentials.appKey); url.searchParams.set("what", value.query); url.searchParams.set("results_per_page", "50"); url.searchParams.set("sort_by", "date");
    const result = obj(await request(context, url)); const rows = Array.isArray(result.results) ? result.results : [];
    for (const item of rows) {
      const row = obj(item); const company = obj(row.company); const location = obj(row.location);
      const candidate = normalize(row, "adzuna", text(company.display_name) || "Unknown company", row.redirect_url, row.created, row.contract_time === "part_time" ? "hour" : "year");
      if (candidate) { candidate.location = text(location.display_name) || null; candidate.country = value.country.toUpperCase(); candidate.pay = money(row.salary_min, row.salary_max, currency[value.country] ?? row.salary_currency, row.contract_time === "part_time" ? "hour" : "year"); yield* emit(candidate); }
    }
    if (rows.length < 50) break;
  }
});
const arbeitnow = adapter("arbeitnow", async function* (_config, context) {
  let url: URL | null = new URL("https://www.arbeitnow.com/api/job-board-api");
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const result = obj(await request(context, url));
    for (const item of Array.isArray(result.data) ? result.data : []) { const row = obj(item); const candidate = normalize(row, "arbeitnow", text(row.company_name) || "Unknown company", row.url, row.created_at ?? row.createdAt, undefined, true); if (candidate) yield candidate; }
    const next = absolute(get(result.links, "next"), "https://www.arbeitnow.com/");
    if (!next || next === url.href) url = null;
    else { const nextUrl: URL = new URL(next); if (nextUrl.origin !== "https://www.arbeitnow.com") throw new SourceError("Provider returned an unsafe pagination URL"); url = nextUrl; }
  }
});

// Remote OK requires a followed link back to the listing on Remote OK and naming Remote OK as the source.
const remoteok = adapter("remoteok", async function* (_config, context) {
  const rows = await request(context, new URL("https://remoteok.com/api"));
  for (const item of Array.isArray(rows) ? rows.slice(1) : []) {
    const row = obj(item); if (!text(row.position) || !row.id) continue;
    const tags = Array.isArray(row.tags) ? row.tags.map(text).filter(Boolean) : [];
    const candidate = normalize({ ...row, title: row.position, location: text(row.location) || null }, "remoteok", text(row.company) || "Unknown company", row.url, row.date);
    if (!candidate) continue;
    candidate.externalId = `remoteok:${scalar(row.id)}`; candidate.remote = true;
    candidate.pay = money(typeof row.salary_min === "number" && row.salary_min > 0 ? row.salary_min : null, typeof row.salary_max === "number" && row.salary_max > 0 ? row.salary_max : null, "USD", "year");
    candidate.requirements = extractRequirements(`${candidate.title} ${tags.join(", ")} ${candidate.description}`);
    candidate.opportunity = titledOpportunity(candidate.title, opportunity(tags.join(" ")) ?? opportunity(candidate.title));
    yield* emit(candidate);
  }
});
// USAJOBS public data may be reused; OPM asks that USAJOBS be named as the source without implying endorsement.
const usajobs = adapter("usajobs", async function* (config, context) {
  const value = config as Extract<Config, {provider:"usajobs"}>; const credentials = context.credentials;
  if (!credentials?.appId || !credentials.appKey) throw new SourceError("USAJOBS credentials are not configured");
  const period: Record<string, "hour" | "year" | "month"> = { PA: "year", PH: "hour", PM: "month" };
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = new URL("https://data.usajobs.gov/api/search");
    url.searchParams.set("Keyword", value.query); if (value.location) url.searchParams.set("LocationName", value.location);
    url.searchParams.set("ResultsPerPage", "100"); url.searchParams.set("Page", String(page));
    const result = obj(get(await request(context, url, { "User-Agent": credentials.appId, "Authorization-Key": credentials.appKey }), "SearchResult"));
    const rows = Array.isArray(result.SearchResultItems) ? result.SearchResultItems : [];
    for (const item of rows) {
      const job = obj(get(item, "MatchedObjectDescriptor")); const id = scalar(get(item, "MatchedObjectId")) || scalar(job.PositionID);
      const pay = obj(Array.isArray(job.PositionRemuneration) ? job.PositionRemuneration[0] : null);
      const schedule = Array.isArray(job.PositionSchedule) ? text(get(job.PositionSchedule[0], "Name")) : "";
      const place = Array.isArray(job.PositionLocation) ? obj(job.PositionLocation[0]) : {};
      const details = obj(get(job.UserArea, "Details"));
      const candidate = normalize({ title: job.PositionTitle, location: text(job.PositionLocationDisplay) || null, description: text(details.JobSummary) || text(job.QualificationSummary) },
        "usajobs", text(job.OrganizationName) || text(job.DepartmentName) || "US federal government", job.PositionURI, job.PublicationStartDate);
      if (!candidate || !id) continue;
      candidate.externalId = `usajobs:${id}`;
      candidate.country = structuredCountry(place.CountryCode) ?? locationCountry(candidate.location) ?? null;
      candidate.remote = /anywhere in the u\.?s\.?|remote/i.test(candidate.location ?? "") ? true : null;
      candidate.opportunity = titledOpportunity(candidate.title, opportunity(schedule) ?? opportunity(candidate.title));
      const interval = period[text(pay.RateIntervalCode)];
      candidate.pay = interval ? money(Number(pay.MinimumRange) || null, Number(pay.MaximumRange) || null, "USD", interval) : null;
      yield* emit(candidate);
    }
    const pages = Number(get(result.UserArea, "NumberOfPages"));
    if (rows.length < 100 || (Number.isFinite(pages) && page >= pages)) break;
  }
});
// Reads alert emails the user routed to one mailbox label. Links are parsed from the message and never requested.
const emailAlerts = adapter("email-alerts", async function* (config, context) {
  const value = config as Extract<Config, {provider:"email-alerts"}>;
  if (!context.readMailbox) throw new SourceError("Email alert import is turned off");
  const seen = new Set<string>();
  for await (const message of context.readMailbox(value.mailbox, context.signal)) {
    for (const link of alertLinks(message)) {
      if (seen.has(link.externalId)) continue;
      seen.add(link.externalId);
      const candidate = normalize({ title: link.title }, "email-alerts", link.company, link.url, link.postedAt);
      if (candidate) { candidate.externalId = link.externalId; yield* emit(candidate); }
    }
  }
});

/** Descriptions cost one request per posting (about 0.7s each), so only the newest postings get one; the rest match on title and labels. */
const SR_DETAILS = 25; const SR_CONCURRENCY = 5;
const smartrecruiters = adapter("smartrecruiters", async function* (config, context) {
  const slug = (config as Extract<Config, {provider:"smartrecruiters"}>).slug;
  const api = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings`;
  const rows: Obj[] = [];
  for (let page = 0; ; page++) {
    if (page === MAX_PAGES) { partialRuns.add(context.signal); break; }
    const url = new URL(api); url.searchParams.set("limit", "100"); url.searchParams.set("offset", String(rows.length));
    const result = obj(await request(context, url)); const content = Array.isArray(result.content) ? result.content.map(obj) : [];
    rows.push(...content);
    if (content.length < 100 || rows.length >= Number(result.totalFound)) break;
  }
  // A failed description request stops the rest but never fails the sync; the list itself is complete.
  const descriptions = new Map<string, string>(); let details = true;
  const ids = rows.slice(0, SR_DETAILS).map(row => scalar(row.id)).filter(id => /^[\w-]{1,64}$/.test(id));
  for (let i = 0; i < ids.length && details; i += SR_CONCURRENCY) {
    await Promise.all(ids.slice(i, i + SR_CONCURRENCY).map(async id => {
      try {
        const sections = get(get(await request(context, new URL(`${api}/${id}`)), "jobAd"), "sections");
        descriptions.set(id, ["jobDescription", "qualifications", "additionalInformation"].map(key => text(get(get(sections, key), "text"))).join(" "));
      } catch { details = false; }
    }));
  }
  for (const row of rows) {
    const id = scalar(row.id); if (!id) continue;
    const place = obj(row.location); const identifier = text(get(row.company, "identifier")) || slug;
    const company = reportedCompany("smartrecruiters", slug, get(row.company, "name"));
    const candidate = normalize({ ...row, title: row.name, company, location: text(place.fullLocation) || [place.city, place.region, place.country].map(text).filter(Boolean).join(", ") || null,
      country: place.country, remote: place.remote, description: descriptions.get(id) ?? "",
      employmentType: get(row.typeOfEmployment, "label") ?? get(row.typeOfEmployment, "id"), experience: undefined, level: boardLevel(row.name, get(row.experienceLevel, "id"), SR_LEVELS) },
    "smartrecruiters", company, `https://jobs.smartrecruiters.com/${encodeURIComponent(identifier)}/${encodeURIComponent(id)}`, row.releasedDate);
    if (candidate) yield candidate;
  }
});
// The widget endpoint lists every published job in one response, with descriptions when asked for details.
const workable = adapter("workable", async function* (config, context) {
  const slug = (config as Extract<Config, {provider:"workable"}>).slug;
  const result = obj(await request(context, new URL(`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(slug)}?details=true`)));
  const company = reportedCompany("workable", slug, result.name);
  for (const item of Array.isArray(result.jobs) ? result.jobs : []) {
    const row = obj(item); const shortcode = scalar(row.shortcode); if (!shortcode) continue;
    const place = (Array.isArray(row.locations) ? row.locations.map(obj) : []).find(location => location.hidden !== true);
    const candidate = normalize({ ...row, id: shortcode, company, location: [row.city, row.state, row.country].map(text).filter(Boolean).join(", ") || null,
      country: get(place, "countryCode") ?? row.country, remote: typeof row.telecommuting === "boolean" ? row.telecommuting : null,
      employmentType: text(row.employment_type) || undefined, experience: text(row.experience) || undefined },
    "workable", company, `https://apply.workable.com/${encodeURIComponent(slug)}/j/${encodeURIComponent(shortcode)}/`, row.published_on ?? row.created_at);
    if (candidate) yield candidate;
  }
});
const recruitee = adapter("recruitee", async function* (config, context) {
  const slug = (config as Extract<Config, {provider:"recruitee"}>).slug.toLowerCase();
  // The slug becomes a subdomain, so only hostname characters may reach the URL.
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)) throw new SourceError("Recruitee company names use only letters, digits and hyphens");
  const result = obj(await request(context, new URL(`https://${slug}.recruitee.com/api/offers/`)));
  const amount = (value: unknown) => { const number = typeof value === "number" || typeof value === "string" && value.trim() ? Number(value) : NaN; return number > 0 ? number : null; };
  for (const item of Array.isArray(result.offers) ? result.offers : []) {
    const row = obj(item); if (row.status !== undefined && row.status !== "published") continue;
    const company = reportedCompany("recruitee", slug, row.company_name);
    const candidate = normalize({ ...row, company, company_name: undefined, salary: undefined, description: `${text(row.description)} ${text(row.requirements)}`,
      employmentType: text(row.employment_type_code).replace(/_/g, " ") || undefined, experience: undefined, level: boardLevel(row.title, row.experience_code, RECRUITEE_LEVELS) },
    "recruitee", company, row.careers_url, row.published_at);
    if (!candidate) continue;
    const salary = obj(row.salary); const period = text(salary.period).toLowerCase();
    candidate.pay = ["hour", "month", "year"].includes(period) ? money(amount(salary.min), amount(salary.max), salary.currency, period) : null;
    yield* emit(candidate);
  }
});

/**
 * One research program's official page, read as text. It always yields one listing standing for the program; sync
 * compares the text with what was stored to notice new lines about applications or dates.
 */
const program = adapter("program", async function* (config, context) {
  const value = config as Extract<Config, {provider:"program"}>;
  const description = await readProgramPage(value.url, context.fetch, context.signal, context.resolveHost);
  const parsed = Candidate.safeParse(clipped({ externalId: `program:${value.url}`, title: value.name, company: value.institute, location: null, country: value.country, remote: false,
    opportunity: opportunity(value.name) ?? "research", experience: "student", requirements: [], description, url: value.url, pay: null, postedAt: null }));
  // One listing stands for the program, so a page that can't be stored is an error rather than a silent skip.
  if (!parsed.success) throw new SourceError("This program's details could not be saved. Check its name and link.");
  yield parsed.data;
});

const registry: Record<SourceAdapter["provider"], SourceAdapter> = { greenhouse, lever, ashby, remotive, adzuna, arbeitnow, remoteok, usajobs, "email-alerts": emailAlerts, smartrecruiters, workable, recruitee, program };
export function getAdapter(provider: SourceAdapter["provider"]): SourceAdapter { return registry[provider]; }
export function canonicalKey(listing: Partial<ListingData> & {url?: string | null}): string {
  if (!listing.url) return `manual:${crypto.randomUUID()}`;
  try { const url = new URL(listing.url); url.hash = ""; for (const key of [...url.searchParams.keys()]) if (/^utm_/i.test(key) || ["source", "ref", "referrer", "campaign", "gh_src", "lever-source"].includes(key.toLowerCase())) url.searchParams.delete(key); url.searchParams.sort(); return url.toString().replace(/\/$/, ""); }
  catch { return `manual:${crypto.randomUUID()}`; }
}
/** Bump whenever scoreListing or the type and level readers change, so stored matches are rescored at startup (see rescoreMatches). */
export const SCORING_VERSION = 7;
/**
 * When a posting names three or more skills and the profile has skills, the share matched caps the score at
 * 50 + 50 × share: 2 of 10 stops at 60, half at 75, all of them leaves it uncapped. Role, type and place alone can't make a
 * posting look like a strong fit for someone who has few of its skills.
 */
const skillsCap = (met: number, total: number) => Math.round(50 + 50 * met / total);
/**
 * A profile with no roles, keywords or skills says nothing about the work itself, so type, place and level alone stop
 * at 89: still above the 70 alert line, never a "90%+" match that suggests the job itself fits.
 */
const NO_ROLE_CAP = 89;
/**
 * A title outside the profile's roles on a posting that names none of its skills gives no sign the work fits, so right
 * type, place and season alone stay below every posting held at 49.
 */
const UNRELATED_CAP = 45;
const LEVELS = ["student", "entry", "mid", "senior", "lead"] as const;
/**
 * A posting two or more levels above every level the profile asks for ("Staff Software Engineer" for a student) contradicts
 * the profile like a wrong job type, so it is capped at 49. One level up ("Mid-Level" for entry) is a plain mismatch.
 */
function aboveLevel(wanted: ProfileData["experience"], actual: ListingData["experience"]) {
  return !!wanted.length && actual !== null && LEVELS.indexOf(actual) > Math.max(...wanted.map(level => LEVELS.indexOf(level))) + 1;
}
/** Scores a posting for a profile. `program` marks a research program's page, which stands for every year's summer internships. */
export function scoreListing(profile: ProfileData, listing: ListingData, program = false): {score:number; reasons:string[]; fit:{met:string[];missing:string[];total:number}} {
  const hasCountries = profile.countries.length > 0;
  // A posting open in several places has no single country; it matches when any of them does.
  const named = listing.country ? [listing.country] : locationCountries(listing.location);
  // Some boards put "In-Office" in the location and the place in the title: "Software Engineer Intern - London, UK".
  const places = named.length ? named : locationCountries(listing.title);
  const placeNames = places.map(code => listing.country ? code : countryOptions.find(option => option.code === code)?.name ?? code).join(" or ");
  const countryMatch = places.length ? places.some(code => profile.countries.includes(code)) : null;
  const remoteAllowed = listing.remote === true;
  const outsideCountry = hasCountries && countryMatch === false && !remoteAllowed;
  const localMatch = profile.locations.length ? phraseMatch(profile.locations, listing.location ?? "") : false;
  let locationResult: boolean | null;
  if (hasCountries) {
    if (!places.length) locationResult = null;
    else if (remoteAllowed) locationResult = true;
    else if (outsideCountry) locationResult = false;
    else if (profile.remoteOnly && listing.remote === false) locationResult = false;
    else if (profile.remoteOnly && listing.remote === null) locationResult = null;
    else locationResult = countryMatch;
  } else if (profile.remoteOnly) {
    locationResult = listing.remote;
  } else {
    locationResult = listing.location === null ? null : localMatch;
  }
  const profileSkills = new Set([...profile.skills, ...(profile.resume?.skills ?? [])].map(canonicalSkill));
  const requirements = [...new Set(listing.requirements.map(canonicalSkill))].filter(skill => !softSkills.has(skill));
  const met = requirements.filter(skill => profileSkills.has(skill));
  const missing = requirements.filter(skill => !profileSkills.has(skill));
  const season = profile.season ? seasonMatch(profile.season, listing.title, listing.description, program) : null;
  const checks: Array<[string, number, boolean | null]> = [
    ["role", profile.roles.length ? 30 : 0, profile.roles.length ? titleMatches(profile.roles, listing.title) : null],
    ["opportunity type", 20, listing.opportunity === null ? null : profile.opportunities.includes(listing.opportunity)
      || program && profile.opportunities.some(type => type === "internship" || type === "research")],
    ["keywords", profile.keywords.length ? 15 : 0, profile.keywords.length ? phraseMatch(profile.keywords, `${listing.title} ${listing.description}`) : null],
    ["location or remote", profile.remoteOnly || profile.locations.length || hasCountries ? 15 : 0, locationResult],
    ["experience", profile.experience.length ? 10 : 0, listing.experience === null ? null : profile.experience.includes(listing.experience)],
    ["company", profile.companies.length ? 5 : 0, profile.companies.length ? phraseMatch(profile.companies, listing.company) : null],
    ["pay", profile.minimumPay ? 5 : 0, payMatch(profile.minimumPay, listing.pay)],
  ];
  if (profile.season) checks.push(["season", 20, season]);
  // A posting that names a recognized skill is always checked, so a profile without skills never reads as a full match.
  if (profileSkills.size || requirements.length) checks.push(["resume skills", 30, null]);
  const active = checks.filter(([, weight]) => weight > 0); const total = active.reduce((sum, [, weight]) => sum + weight, 0);
  const skillCap = profileSkills.size > 0 && requirements.length >= 3 && met.length < requirements.length ? skillsCap(met.length, requirements.length) : null;
  const overLevel = aboveLevel(profile.experience, listing.experience);
  const noRole = !profile.roles.length && !profile.keywords.length && !profileSkills.size;
  let earned = 0; let complete = true; let capped = outsideCountry || (profile.remoteOnly && listing.remote === false); const reasons: string[] = [];
  if (hasCountries) {
    if (!places.length) reasons.push(locationResult === null ? "country: unknown; half credit" : "country: unknown");
    else if (outsideCountry) reasons.push(`country: ${placeNames} outside preference; score capped at 49`);
    else reasons.push(`country: ${placeNames} ${countryMatch ? "matched" : "outside preference; remote allowed"}`);
  }
  for (const [name, weight, match] of active) {
    if (name === "resume skills" && requirements.length) {
      // Credit in proportion to the skills matched; without profile skills nothing can be compared, so half credit.
      const share = profileSkills.size ? met.length / requirements.length : 0.5;
      earned += weight * share; if (share < 1) complete = false;
      reasons.push(profileSkills.size ? `resume skills: ${met.length} of ${requirements.length} matched${skillCap !== null ? `; score capped at ${skillCap}` : ""}`
        : `resume skills: add skills or upload a resume to compare (${requirements.length} listed)`);
    }
    else if (match === null) { earned += weight / 2; complete = false; reasons.push(`${name}: unknown; half credit`); }
    else if (match) { earned += weight; reasons.push(`${name}: matched`); }
    else if (name === "experience" && overLevel) { complete = false; capped = true; reasons.push(`experience: ${listing.experience} level is above yours; score capped at 49`); }
    else { complete = false; reasons.push(`${name}: no match`); if (name === "opportunity type" || (name === "location or remote" && profile.remoteOnly && listing.remote === false) || name === "pay" || name === "season") capped = true; }
  }
  if (profile.season) {
    const index = reasons.findIndex(reason => reason.startsWith("season: "));
    const label = seasonLabel(profile.season);
    reasons[index] = season === true ? `season: matched ${label}` : season === false ? `season: not ${label}; score capped at 49` : `season: ${label} not stated; half credit`;
  }
  if (noRole) reasons.push(`role: not set; add roles or skills for sharper matches; score capped at ${NO_ROLE_CAP}`);
  // Minimum requirements the posting states. Not meeting one rules the posting out like a wrong job type; one the posting
  // doesn't state, or the profile can't be checked against, changes nothing.
  const needs = eligibility(listing);
  if (needs.graduation) {
    const range = graduationLabel(needs.graduation);
    if (profile.graduationYear === null) reasons.push(`graduation: asks for ${range}; add your graduation year to check`);
    else if (profile.graduationYear >= needs.graduation.from && profile.graduationYear <= needs.graduation.to) reasons.push(`graduation: matched ${range}`);
    else { capped = true; reasons.push(`graduation: asks for ${range}; you graduate ${profile.graduationYear}; score capped at 49`); }
  }
  if (needs.degrees) {
    const named = needs.degrees.map(degree => degreeLabels[degree]).join(" or ");
    if (profile.degree === null) reasons.push(`degree: asks for ${named}; add your degree to check`);
    else if (needs.degrees.includes(profile.degree)) reasons.push(`degree: matched ${degreeLabels[profile.degree]}`);
    else { capped = true; reasons.push(`degree: asks for ${named}; yours is ${degreeLabels[profile.degree]}; score capped at 49`); }
  }
  if (needs.years !== null && profile.experience.length) {
    const highest = LEVELS[Math.max(...profile.experience.map(level => LEVELS.indexOf(level)))]!;
    const limit = highest in YEARS_LIMIT ? YEARS_LIMIT[highest as keyof typeof YEARS_LIMIT] : Infinity;
    if (needs.years >= limit) { capped = true; reasons.push(`years of experience: asks for ${needs.years}+; score capped at 49`); }
  }
  // Outside the profile's countries this rules the job out; inside them it is only worth knowing.
  if (needs.authorization) {
    const abroad = hasCountries && countryMatch === false;
    if (abroad) capped = true;
    reasons.push(abroad ? "work authorization: asks for an existing right to work there; score capped at 49" : "work authorization: asks for an existing right to work there");
  }
  const unrelated = !program && profile.roles.length > 0 && profileSkills.size > 0 && !met.length && !titleMatches(profile.roles, listing.title)
    && !(profile.keywords.length && phraseMatch(profile.keywords, `${listing.title} ${listing.description}`));
  if (unrelated) reasons.push(`role: neither the title nor the skills match yours; score capped at ${UNRELATED_CAP}`);
  let score = total ? Math.round(earned / total * 100) : 0;
  // Rounding can lift 99.6 to 100; 100 means every active check fully matched.
  if (!complete) score = Math.min(score, 99);
  if (skillCap !== null) score = Math.min(score, skillCap);
  if (noRole) score = Math.min(score, NO_ROLE_CAP);
  if (capped) score = Math.min(score, 49);
  if (unrelated) score = Math.min(score, UNRELATED_CAP);
  const fit = { met, missing, total: requirements.length };
  return { score, reasons, fit };
}
function phraseMatch(wanted: string[], actual: string): boolean { const textValue = ` ${actual.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `; return wanted.some(value => { const phrase = ` ${value.toLocaleLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, " ")} `; return phrase.length > 2 && textValue.includes(phrase); }); }
function payMatch(minimum: ProfileData["minimumPay"], actual: ListingData["pay"]): boolean | null { if (!minimum || !actual || minimum.currency !== actual.currency || minimum.period !== actual.period) return null; return actual.amount >= minimum.amount; }
