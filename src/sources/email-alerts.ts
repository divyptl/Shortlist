import { createHash } from "node:crypto";
import type { AlertMessage } from "../contracts/types";

/** A job link found in an alert email. The link is parsed only; it is never requested. */
export type AlertLink = { externalId: string; title: string; company: string; url: string; postedAt: string | null };

type Rule = {
  /** Registrable domain(s); subdomains match too. */
  domain: string | readonly string[]; path: RegExp; keep?: string; canonicalPath?: string;
  /** The board's own subdomain names the company (acme.recruitee.com), so a bare or www host is not a job page. */
  tenant?: true;
  /** Builds the canonical URL from the path match so different link forms of one job merge. */
  canonical?: (match: RegExpExecArray, url: URL) => string; company?: (url: URL) => string | null;
};
const pretty = (slug: string | undefined) => slug ? slug.replace(/[-_]+/g, " ").trim().replace(/\b\p{L}/gu, letter => letter.toUpperCase()) || null : null;
const slugCompany = (index: number) => (url: URL) => pretty(url.pathname.split("/").filter(Boolean)[index]);
const tenantCompany = (url: URL) => pretty(url.hostname.split(".")[0]);
const named = (company: string) => () => company;
const notTenants = new Set(["www", "apply", "jobs", "careers", "app"]);
// Indeed and Glassdoor also run country domains (indeed.co.in); LinkedIn uses country subdomains (in.linkedin.com).
const indeed = ["indeed.com", "indeed.co.in", "indeed.co.uk", "indeed.ca", "indeed.com.au", "indeed.com.sg", "indeed.ae", "indeed.co.za", "indeed.de", "indeed.fr", "indeed.nl", "indeed.ie"];
const glassdoor = ["glassdoor.com", "glassdoor.co.in", "glassdoor.co.uk", "glassdoor.ca", "glassdoor.com.au", "glassdoor.sg", "glassdoor.de", "glassdoor.fr", "glassdoor.nl", "glassdoor.ie"];

/** Job pages accepted from alert emails. Anything else, including tracking redirects, is ignored. */
export const alertRules: readonly Rule[] = [
  { domain: "linkedin.com", path: /^\/(?:comm\/)?jobs\/view\/\d+/ },
  { domain: indeed, path: /^\/(?:viewjob|rc\/clk|pagead\/clk)$/, keep: "jk", canonicalPath: "/viewjob" },
  { domain: glassdoor, path: /^\/job-listing\// },
  { domain: glassdoor, path: /^\/partner\/jobListing\.htm$/, keep: "jobListingId" },
  { domain: "ziprecruiter.com", path: /^\/(?:jobs|c|k)\// },
  { domain: "greenhouse.io", path: /^\/[^/]+\/jobs\/\d+/, company: slugCompany(0) },
  { domain: "lever.co", path: /^\/[^/]+\/[0-9a-f-]{36}/i, company: slugCompany(0) },
  { domain: "ashbyhq.com", path: /^\/[^/]+\/[0-9a-f-]{36}/i, company: slugCompany(0) },
  { domain: "smartrecruiters.com", path: /^\/([^/]+)\/(\d{10,})(?:-[^/]*)?\/?$/, company: slugCompany(0),
    canonical: match => `https://jobs.smartrecruiters.com/${match[1]}/${match[2]}` },
  { domain: "apply.workable.com", path: /^\/([a-z0-9-]+)\/j\/([0-9a-f]{10})(?:\/(?:apply\/?)?)?$/i, company: slugCompany(0),
    canonical: match => `https://apply.workable.com/${match[1]}/j/${match[2]!.toUpperCase()}` },
  // Older Workable links put the company in the subdomain: acme.workable.com/j/ABC.
  { domain: "workable.com", tenant: true, path: /^\/j\/([0-9a-f]{10})(?:\/(?:apply\/?)?)?$/i, company: slugCompany(0),
    canonical: (match, url) => `https://apply.workable.com/${url.hostname.split(".")[0]}/j/${match[1]!.toUpperCase()}` },
  { domain: "recruitee.com", tenant: true, path: /^\/o\/[a-z0-9-]+\/?$/i, company: tenantCompany },
  // tenant.wd5.myworkdayjobs.com/en-US/Site/job/Location/Title_R123: the requisition ID ends the last segment.
  { domain: "myworkdayjobs.com", tenant: true, path: /^\/(?:[a-z]{2}-[a-z]{2}\/)?[^/]+\/(?:job\/(?:[^/]+\/)?|details\/)[^/]+_[a-z0-9-]+\/?$/i, company: tenantCompany },
  { domain: "amazon.jobs", path: /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?jobs\/(\d+)(?:\/|$)/i, company: named("Amazon"),
    canonical: match => `https://www.amazon.jobs/en/jobs/${match[1]}` },
  { domain: "careers.google.com", path: /^\/jobs\/results\/(\d+)(?:-[^/]*)?\/?$/, company: named("Google"),
    canonical: match => `https://www.google.com/about/careers/applications/jobs/results/${match[1]}` },
  { domain: "google.com", path: /^\/about\/careers\/applications\/jobs\/results\/(\d+)(?:-[^/]*)?\/?$/, company: named("Google"),
    canonical: match => `https://www.google.com/about/careers/applications/jobs/results/${match[1]}` },
  { domain: "apply.careers.microsoft.com", path: /^\/careers\/job\/(\d+)\/?$/, company: named("Microsoft"),
    canonical: match => `https://apply.careers.microsoft.com/careers/job/${match[1]}` },
  // jobs.careers.microsoft.com/global/en/job/1577325/Title and careers.microsoft.com/students/us/en/job/1143119/Title.
  { domain: "careers.microsoft.com", path: /^(\/(?:[a-z]+\/){1,2}[a-z]{2}(?:-[a-z]{2})?\/job\/\d+)(?:\/[^/]*)?\/?$/i, company: named("Microsoft"),
    canonical: (match, url) => `https://${url.hostname}${match[1]}` },
  { domain: "wellfound.com", path: /^\/jobs\/\d+/ },
  { domain: "wellfound.com", path: /^\/company\/[^/]+\/jobs\/\d+[a-z0-9-]*\/?$/i, company: slugCompany(1) },
  { domain: "builtin.com", path: /^\/job\// },
  { domain: "simplify.jobs", path: /^\/p\// },
  { domain: "workatastartup.com", path: /^\/jobs\/\d+/ },
  { domain: "joinhandshake.com", path: /\/(?:jobs|postings)\/\d+/ },
  { domain: "internshala.com", path: /^\/(?:internship|job)\/detail\/[a-z0-9-]+\d+\/?$/i },
  { domain: "unstop.com", path: /^\/(?:internships|jobs)\/[a-z0-9-]+-\d+\/?$/i },
  { domain: "naukri.com", path: /^\/job-listings-[a-z0-9-]+-\d+\/?$/i },
  { domain: "foundit.in", path: /^\/job\/[a-z0-9-]+-\d+\/?$/i },
  { domain: "instahyre.com", path: /^\/job-\d+-[a-z0-9-]+\/?$/i },
  { domain: "cutshort.io", path: /^\/job\/[a-z0-9-]+-[a-z0-9]{8}\/?$/i },
  { domain: ["hirist.tech", "hirist.com", "iimjobs.com"], path: /^\/j\/[a-z0-9-]+-\d+\/?$/i },
  { domain: "usajobs.gov", path: /^\/(?:job|GetJob\/ViewDetails)\/\d+/i },
];
const generic = /^(?:view|see|apply|show|open|more|details|learn more|view (?:job|details|all|more)|see (?:job|all|more)(?: jobs)?|apply now|unsubscribe|manage alerts?)\b/i;
const MAX_LINKS_PER_MESSAGE = 50;

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
const decode = (value: string) => value.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/gi, (match, name: string) => {
  if (name[0] === "#") { const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1)); return Number.isFinite(code) ? String.fromCodePoint(code) : match; }
  return entities[name.toLowerCase()] ?? match;
});
const plain = (html: string) => decode(html.replace(/<style\b[\s\S]*?<\/style\s*>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

const onDomain = (host: string, domain: Rule["domain"]) =>
  (typeof domain === "string" ? [domain] : domain).some(entry => host === entry || host.endsWith(`.${entry}`));

/** Returns the canonical job URL when the link is an allow-listed job page, otherwise null. */
export function allowedJobUrl(raw: string): { url: string; rule: Rule } | null {
  let url: URL;
  try { url = new URL(decode(raw.trim())); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  for (const rule of alertRules) {
    if (!onDomain(host, rule.domain)) continue;
    if (rule.tenant && (host.split(".").length < 3 || notTenants.has(host.split(".")[0]!))) continue;
    const match = rule.path.exec(url.pathname);
    if (!match) continue;
    const clean = new URL(rule.canonical?.(match, url) ?? `https://${host}${rule.canonicalPath ?? url.pathname.replace(/^\/comm\//, "/").replace(/\/+$/, "")}`);
    if (rule.keep) {
      // The job ID lives in this query parameter; without it the link is not a single job.
      const value = url.searchParams.get(rule.keep);
      if (!value) return null;
      clean.searchParams.set(rule.keep, value);
    }
    return { url: clean.toString(), rule };
  }
  return null;
}

function anchors(message: AlertMessage): Array<{ href: string; label: string }> {
  if (message.html) {
    const found: Array<{ href: string; label: string }> = [];
    for (const match of message.html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi)) {
      found.push({ href: match[1] ?? match[2] ?? "", label: plain(match[3] ?? "") });
    }
    return found;
  }
  // Plain-text alerts put the title on the line before the link.
  const lines = message.text.split(/\r?\n/).map(line => line.trim());
  return lines.flatMap((line, index) => [...line.matchAll(/https?:\/\/[^\s<>"')\]]+/g)].map(match => {
    const before = line.slice(0, match.index).replace(/[:\-–—|]+\s*$/, "").trim();
    return { href: match[0], label: before || [...lines.slice(0, index)].reverse().find(Boolean) || "" };
  }));
}

/** Extracts allow-listed job links and their titles from one alert email. */
export function alertLinks(message: AlertMessage): AlertLink[] {
  const byUrl = new Map<string, AlertLink>();
  for (const { href, label } of anchors(message)) {
    const allowed = allowedJobUrl(href);
    if (!allowed) continue;
    const title = label.slice(0, 240);
    const usable = title.length >= 3 && !generic.test(title) && !/^https?:\/\//i.test(title);
    const existing = byUrl.get(allowed.url);
    if (existing) { if (usable && existing.title === "") existing.title = title; continue; }
    if (byUrl.size >= MAX_LINKS_PER_MESSAGE) break;
    const id = createHash("sha256").update(allowed.url).digest("hex").slice(0, 32);
    byUrl.set(allowed.url, { externalId: `email-alerts:${id}`, title: usable ? title : "", url: allowed.url,
      company: allowed.rule.company?.(new URL(allowed.url)) ?? "Company not listed", postedAt: message.receivedAt });
  }
  return [...byUrl.values()].filter(link => link.title);
}
