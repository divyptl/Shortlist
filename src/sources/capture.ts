import type { z } from "zod";
import { CaptureInput, ListingInput } from "../contracts/types";
import { locationCountry, structuredCountry } from "../shared/countries";
import { titledOpportunity } from "./index";
import { extractRequirements } from "./skill-taxonomy";

type Obj = Record<string, unknown>;
type Listing = z.input<typeof ListingInput>;
const obj = (value: unknown): Obj => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Obj : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
const str = (value: unknown): string => typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
const plain = (html: string) => html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<br\s*\/?>|<\/(p|li|div|h\d)>/gi, "\n").replace(/<[^>]*>/g, " ")
  .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
  .replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
const clip = (value: string, max = 240) => value.length > max ? value.slice(0, max - 1).trimEnd() + "…" : value;

/** Finds the first schema.org JobPosting, including ones nested in @graph. */
export function findJobPosting(blocks: readonly Obj[]): Obj | null {
  const queue: unknown[] = [...blocks];
  for (let seen = 0; queue.length && seen < 200; seen++) {
    const item = queue.shift();
    if (Array.isArray(item)) { queue.push(...item); continue; }
    const node = obj(item);
    if (list(node["@type"]).some(type => str(type).replace(/^https?:\/\/schema\.org\//, "") === "JobPosting")) return node;
    if (node["@graph"]) queue.push(node["@graph"]);
  }
  return null;
}

function opportunity(types: string): Listing["opportunity"] {
  if (/intern/i.test(types)) return "internship";
  if (/part.?time/i.test(types)) return "part-time";
  if (/contract|temporary|per.?diem/i.test(types)) return "freelance";
  if (/full.?time/i.test(types)) return "full-time";
  return null;
}

function pay(value: unknown): Listing["pay"] {
  const salary = obj(value); const amount = obj(salary.value);
  const currency = str(salary.currency).toUpperCase();
  const min = Number(amount.minValue ?? amount.value ?? salary.value); const max = Number(amount.maxValue ?? amount.minValue ?? amount.value ?? salary.value);
  const unit = str(amount.unitText ?? salary.unitText).toUpperCase();
  const period = unit === "HOUR" ? "hour" : unit === "MONTH" ? "month" : unit === "YEAR" ? "year" : null;
  if (!/^[A-Z]{3}$/.test(currency) || !period || !Number.isFinite(min) || min <= 0) return null;
  return { amount: Number.isFinite(max) && max > 0 ? (min + max) / 2 : min, currency, period };
}

/** Builds a listing from what the extension read: the page URL and title, plus the page's own JobPosting data when present. */
export function captureListing(raw: z.input<typeof CaptureInput>): Listing {
  const input = CaptureInput.parse(raw);
  const job = findJobPosting(input.jobPosting);
  const host = new URL(input.url).hostname.replace(/^www\./, "");
  if (!job) {
    // Many job pages title themselves "Role at Company | Site".
    const match = /^(.+?)\s+at\s+(.+?)(?:\s+[|\-–—]\s+.*)?$/.exec(input.title);
    return { title: clip(match?.[1] ?? (input.title || host)), company: clip(match?.[2] ?? "Company not listed"), location: null, remote: null,
      opportunity: null, experience: null, description: "", url: input.url, pay: null, postedAt: null };
  }
  const organization = job.hiringOrganization;
  const company = typeof organization === "string" ? organization.trim() : str(obj(organization).name);
  const places = list(job.jobLocation).map(place => obj(obj(place).address));
  const first = places[0] ?? {};
  const location = clip([str(first.addressLocality), str(first.addressRegion), str(obj(first.addressCountry).name ?? first.addressCountry)].filter(Boolean).join(", ")) || null;
  const remote = list(job.jobLocationType).some(type => /telecommute/i.test(str(type))) ? true : null;
  const description = plain(str(job.description)).slice(0, 100000);
  const title = clip(plain(str(job.title)) || input.title || host);
  const posted = new Date(str(job.datePosted));
  const country = structuredCountry(obj(first.addressCountry).name ?? first.addressCountry) ?? locationCountry(location);
  return {
    title, company: clip(company || "Company not listed"), location, country, remote,
    opportunity: titledOpportunity(title, opportunity(list(job.employmentType).map(str).join(" ")) ?? opportunity(title) ?? null), experience: null,
    requirements: extractRequirements(`${title} ${str(list(job.skills).join(", "))} ${description}`),
    description, url: input.url, pay: pay(job.baseSalary), postedAt: Number.isFinite(posted.getTime()) ? posted.toISOString() : null,
  };
}
