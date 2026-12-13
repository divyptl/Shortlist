import { locationCountry, structuredCountry } from "../shared/countries";
import { Candidate, ListingInput, Profile, SourceAdapter, SourceConfig, SourceError } from "../contracts/types";
import { canonicalSkill, extractRequirements, softSkills } from "./skill-taxonomy";
import { alertLinks } from "./email-alerts";
import { seasonLabel, seasonMatch } from "./season";
import { starters } from "../features/settings/boards";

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
function opportunity(value: unknown): ListingData["opportunity"] {
  const normalized = text(value).toLowerCase();
  if (/intern/.test(normalized)) return "internship";
  if (/co.?op|cooperative/.test(normalized)) return "co-op";
  if (/research|phd|postdoc/.test(normalized)) return "research";
  if (/freelance|contractor|self.employ/.test(normalized)) return "freelance";
  if (/part.?time/.test(normalized)) return "part-time";
  if (/full.?time|permanent|regular/.test(normalized)) return "full-time";
  return null;
}
function experience(value: unknown): ListingData["experience"] {
  const normalized = text(value).toLowerCase();
  if (!normalized) return null;
  if (/student|intern|graduate|entry|junior|early career/.test(normalized)) return "student";
  if (/lead|principal|director|head of/.test(normalized)) return "lead";
  if (/senior|staff|expert/.test(normalized)) return "senior";
  if (/mid.?level|intermediate/.test(normalized)) return "mid";
  if (/experience|professional/.test(normalized)) return "entry";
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
  const kind = opportunity(input.commitment ?? input.employmentType ?? input.employment_type ?? input.type ?? input.contract_time ?? input.job_type ?? input.title);
  const level = input.level !== undefined ? input.level as ListingData["experience"] : experience(input.experience ?? input.seniority ?? input.seniorityLevel ?? input.seniority_level ?? input.title);
  const country = [input.countryCode, input.country_code, input.country, get(rawLocation, "countryCode"),
    get(rawLocation, "country"), get(get(input.address, "postalAddress"), "addressCountry")]
    .map(structuredCountry).find(Boolean) ?? locationCountry(location);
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
      if (candidate) { candidate.location = plain(categories.location) || null; candidate.opportunity = opportunity(categories.commitment); yield* emit(candidate); }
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
    const comp = obj(row.compensation); const candidate = normalize(row, "ashby", company, row.jobUrl, row.publishedAt);
    if (candidate) { candidate.pay = money(comp.minValue ?? comp.min, comp.maxValue ?? comp.max, comp.currencyCode ?? comp.currency, comp.interval ?? comp.period); yield* emit(candidate); }
  }
});
const remotive = adapter("remotive", async function* (_config, context) {
  const result = obj(await request(context, new URL("https://remotive.com/api/remote-jobs")));
  for (const item of Array.isArray(result.jobs) ? result.jobs : []) {
    const row = obj(item); const candidate = normalize(row, "remotive", text(row.company_name) || "Unknown company", row.url, row.publication_date, "year");
    if (candidate) { candidate.remote = true; candidate.opportunity = opportunity(row.job_type); yield* emit(candidate); }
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
    candidate.opportunity = opportunity(tags.join(" ")) ?? opportunity(candidate.title);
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
      candidate.opportunity = opportunity(schedule) ?? opportunity(candidate.title);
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

const registry: Record<SourceAdapter["provider"], SourceAdapter> = { greenhouse, lever, ashby, remotive, adzuna, arbeitnow, remoteok, usajobs, "email-alerts": emailAlerts, smartrecruiters, workable, recruitee };
export function getAdapter(provider: SourceAdapter["provider"]): SourceAdapter { return registry[provider]; }
export function canonicalKey(listing: Partial<ListingData> & {url?: string | null}): string {
  if (!listing.url) return `manual:${crypto.randomUUID()}`;
  try { const url = new URL(listing.url); url.hash = ""; for (const key of [...url.searchParams.keys()]) if (/^utm_/i.test(key) || ["source", "ref", "referrer", "campaign", "gh_src", "lever-source"].includes(key.toLowerCase())) url.searchParams.delete(key); url.searchParams.sort(); return url.toString().replace(/\/$/, ""); }
  catch { return `manual:${crypto.randomUUID()}`; }
}
export function scoreListing(profile: ProfileData, listing: ListingData): {score:number; reasons:string[]; fit:{met:string[];missing:string[];total:number}} {
  const hasCountries = profile.countries.length > 0;
  const countryMatch = listing.country ? profile.countries.includes(listing.country) : null;
  const remoteAllowed = listing.remote === true;
  const outsideCountry = hasCountries && countryMatch === false && !remoteAllowed;
  const localMatch = profile.locations.length ? phraseMatch(profile.locations, listing.location ?? "") : false;
  let locationResult: boolean | null;
  if (hasCountries) {
    if (!listing.country) locationResult = null;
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
  const checks: Array<[string, number, boolean | null]> = [
    ["role", profile.roles.length ? 30 : 0, profile.roles.length ? phraseMatch(profile.roles, listing.title) : null],
    ["opportunity type", 20, listing.opportunity === null ? null : profile.opportunities.includes(listing.opportunity)],
    ["keywords", profile.keywords.length ? 15 : 0, profile.keywords.length ? phraseMatch(profile.keywords, `${listing.title} ${listing.description}`) : null],
    ["location or remote", profile.remoteOnly || profile.locations.length || hasCountries ? 15 : 0, locationResult],
    ["experience", profile.experience.length ? 10 : 0, listing.experience === null ? null : profile.experience.includes(listing.experience)],
    ["company", profile.companies.length ? 5 : 0, profile.companies.length ? phraseMatch(profile.companies, listing.company) : null],
    ["pay", profile.minimumPay ? 5 : 0, payMatch(profile.minimumPay, listing.pay)],
  ];
  const profileSkills = new Set([...profile.skills, ...(profile.resume?.skills ?? [])].map(canonicalSkill));
  const requirements = [...new Set(listing.requirements.map(canonicalSkill))].filter(skill => !softSkills.has(skill));
  const met = requirements.filter(skill => profileSkills.has(skill));
  const missing = requirements.filter(skill => !profileSkills.has(skill));
  const season = profile.season ? seasonMatch(profile.season, listing.title, listing.description) : null;
  if (profile.season) checks.push(["season", 20, season]);
  // Skills from the profile and resume count once the posting names at least one recognized skill.
  if (profileSkills.size) checks.push(["resume skills", 15, requirements.length ? met.length * 2 >= requirements.length : null]);
  const active = checks.filter(([, weight]) => weight > 0); const total = active.reduce((sum, [, weight]) => sum + weight, 0);
  let earned = 0; let capped = outsideCountry || (profile.remoteOnly && listing.remote === false); const reasons: string[] = [];
  if (hasCountries) {
    if (!listing.country) reasons.push(locationResult === null ? "country: unknown; half credit" : "country: unknown");
    else if (outsideCountry) reasons.push(`country: ${listing.country} outside preference; score capped at 49`);
    else reasons.push(`country: ${listing.country} ${countryMatch ? "matched" : "outside preference; remote allowed"}`);
  }
  for (const [name, weight, match] of active) {
    if (match === null) { earned += weight / 2; reasons.push(`${name}: unknown; half credit`); }
    else if (match) { earned += weight; reasons.push(`${name}: matched`); }
    else { reasons.push(`${name}: no match`); if (name === "opportunity type" || (name === "location or remote" && profile.remoteOnly && listing.remote === false) || name === "pay" || name === "season") capped = true; }
  }
  if (profile.season) {
    const index = reasons.findIndex(reason => reason.startsWith("season: "));
    const label = seasonLabel(profile.season);
    reasons[index] = season === true ? `season: matched ${label}` : season === false ? `season: not ${label}; score capped at 49` : `season: ${label} not stated; half credit`;
  }
  if (profileSkills.size && requirements.length) {
    const index = reasons.findIndex(reason => reason.startsWith("resume skills: "));
    reasons[index] = `resume skills: ${met.length} of ${requirements.length} matched`;
  }
  let score = total ? Math.round(earned / total * 100) : 0; if (capped) score = Math.min(score, 49);
  const fit = { met, missing, total: requirements.length };
  return { score, reasons, fit };
}
function phraseMatch(wanted: string[], actual: string): boolean { const textValue = ` ${actual.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `; return wanted.some(value => { const phrase = ` ${value.toLocaleLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, " ")} `; return phrase.length > 2 && textValue.includes(phrase); }); }
function payMatch(minimum: ProfileData["minimumPay"], actual: ListingData["pay"]): boolean | null { if (!minimum || !actual || minimum.currency !== actual.currency || minimum.period !== actual.period) return null; return actual.amount >= minimum.amount; }
