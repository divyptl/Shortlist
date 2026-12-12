import { createHash } from "node:crypto";
import type { AlertMessage } from "../contracts/types";

/** A job link found in an alert email. The link is parsed only; it is never requested. */
export type AlertLink = { externalId: string; title: string; company: string; url: string; postedAt: string | null };

type Rule = { domain: string; path: RegExp; keep?: string; canonicalPath?: string; company?: (url: URL) => string | null };
const slugCompany = (index: number) => (url: URL) => {
  const slug = url.pathname.split("/").filter(Boolean)[index];
  return slug ? slug.replace(/[-_]+/g, " ").replace(/\b\p{L}/gu, letter => letter.toUpperCase()) : null;
};

/** Job pages accepted from alert emails. Anything else, including tracking redirects, is ignored. */
export const alertRules: readonly Rule[] = [
  { domain: "linkedin.com", path: /^\/(?:comm\/)?jobs\/view\/\d+/ },
  { domain: "indeed.com", path: /^\/(?:viewjob|rc\/clk|pagead\/clk)$/, keep: "jk", canonicalPath: "/viewjob" },
  { domain: "glassdoor.com", path: /^\/job-listing\// },
  { domain: "glassdoor.com", path: /^\/partner\/jobListing\.htm$/, keep: "jobListingId" },
  { domain: "ziprecruiter.com", path: /^\/(?:jobs|c|k)\// },
  { domain: "greenhouse.io", path: /^\/[^/]+\/jobs\/\d+/, company: slugCompany(0) },
  { domain: "lever.co", path: /^\/[^/]+\/[0-9a-f-]{36}/i, company: slugCompany(0) },
  { domain: "ashbyhq.com", path: /^\/[^/]+\/[0-9a-f-]{36}/i, company: slugCompany(0) },
  { domain: "wellfound.com", path: /^\/jobs\/\d+/ },
  { domain: "builtin.com", path: /^\/job\// },
  { domain: "simplify.jobs", path: /^\/p\// },
  { domain: "workatastartup.com", path: /^\/jobs\/\d+/ },
  { domain: "joinhandshake.com", path: /\/(?:jobs|postings)\/\d+/ },
  { domain: "internshala.com", path: /^\/(?:internship|job)\/detail\/[a-z0-9-]+\d+\/?$/i },
  { domain: "unstop.com", path: /^\/(?:internships|jobs)\/[a-z0-9-]+-\d+\/?$/i },
  { domain: "naukri.com", path: /^\/job-listings-[a-z0-9-]+-\d+\/?$/i },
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

/** Returns the canonical job URL when the link is an allow-listed job page, otherwise null. */
export function allowedJobUrl(raw: string): { url: string; rule: Rule } | null {
  let url: URL;
  try { url = new URL(decode(raw.trim())); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  const rule = alertRules.find(entry => (host === entry.domain || host.endsWith(`.${entry.domain}`)) && entry.path.test(url.pathname));
  if (!rule) return null;
  const clean = new URL(`https://${host}${rule.canonicalPath ?? url.pathname.replace(/^\/comm\//, "/").replace(/\/+$/, "")}`);
  if (rule.keep) {
    // The job ID lives in this query parameter; without it the link is not a single job.
    const value = url.searchParams.get(rule.keep);
    if (!value) return null;
    clean.searchParams.set(rule.keep, value);
  }
  return { url: clean.toString(), rule };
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
