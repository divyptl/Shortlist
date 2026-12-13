import { companyKey } from "../../shared/company-key";
import { platforms } from "./platforms";

// Job boards that list other companies' jobs. Their links lead to the board's own page (Adzuna's must, by its API
// terms), so a listing found there also gets a link to the company's own careers site.
const boardDomains = ["remotive.com", "arbeitnow.com", "remoteok.com", "indeed.com", "glassdoor.com", "glassdoor.co.in", "ziprecruiter.com",
  "foundit.in", "instahyre.com", "cutshort.io", "hirist.tech", "hirist.com", "iimjobs.com", ...platforms.flatMap(platform => platform.domains)];

// Careers searches checked in a browser on 13 December 2026: Google and Microsoft honor the keywords and a city,
// Amazon, Apple and Meta only the keywords.
type Careers = { search: string; query: string; location?: string };
const careers: Record<string, Careers> = {
  google: { search: "https://www.google.com/about/careers/applications/jobs/results/", query: "q", location: "location" },
  microsoft: { search: "https://apply.careers.microsoft.com/careers", query: "query", location: "location" },
  amazon: { search: "https://www.amazon.jobs/en/search", query: "base_query" },
  apple: { search: "https://jobs.apple.com/en-us/search", query: "search" },
  meta: { search: "https://www.metacareers.com/jobsearch/", query: "q" },
};
const unnamed = new Set(["unknown company", "company not listed"]);

/** True when a listing's link goes to a job board rather than the company's own site or applicant tracking system. */
export function onJobBoard(url: string | null): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return /(?:^|\.)adzuna\.(?:com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/.test(host) || boardDomains.some(domain => host === domain || host.endsWith("." + domain));
  } catch { return false; }
}

/** The role without the season, year, city or bracketed notes boards add, so a careers search still finds it. */
export function searchTitle(title: string, city?: string | null): string {
  let value = title.replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\b(?:summer|winter|spring|fall|autumn)\s*(?:of\s*)?(?:20\d\d)?\b/gi, " ").replace(/\b20\d\d(?:\s*[-/]\s*(?:20)?\d\d)?\b/g, " ");
  if (city) value = value.replace(new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), " ");
  // Removing words can leave "Intern - , Hyderabad" or a dangling dash: keep one separator and trim the ends.
  value = value.replace(/\s+/g, " ").replace(/([-–—|,])(?:\s*[-–—|,])+/g, "$1").replace(/^[\s\-–—|,]+|[\s\-–—|,]+$/g, "").replace(/\s+,/g, ",");
  return value || title.trim();
}

/** A link to the company's own careers search for this role, or a web search for it, when the listing came from a job board. */
export function companySiteLink(listing: { url: string | null; company: string; title: string; location: string | null }): { href: string; label: string } | null {
  if (!onJobBoard(listing.url)) return null;
  const key = companyKey(listing.company);
  if (!key || unnamed.has(listing.company.trim().toLowerCase())) return null;
  const city = listing.location?.split(",")[0]?.trim() || null;
  const role = searchTitle(listing.title, city);
  const site = careers[key];
  if (site) {
    const url = new URL(site.search);
    url.searchParams.set(site.query, role);
    if (site.location && city) url.searchParams.set(site.location, city);
    return { href: url.href, label: `${listing.company} careers` };
  }
  const url = new URL("https://www.google.com/search");
  url.searchParams.set("q", `"${listing.company}" careers ${role}`);
  return { href: url.href, label: "Find on company site" };
}
