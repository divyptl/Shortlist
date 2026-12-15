import type { z } from "zod";
import type { Opportunity, SourceConfig } from "../../contracts/types";

type Config = z.infer<typeof SourceConfig>;
export type BoardProvider = "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "workable" | "recruitee";
export type BoardConfig = Extract<Config, { provider: BoardProvider }>;
export const boardProviders: Array<{ value: BoardProvider; label: string; field: string; hint: string }> = [
  { value: "greenhouse", label: "Greenhouse", field: "Board name", hint: "The name after job-boards.greenhouse.io/." },
  { value: "lever", label: "Lever", field: "Company site", hint: "The name after jobs.lever.co/." },
  { value: "ashby", label: "Ashby", field: "Board name", hint: "The name after jobs.ashbyhq.com/." },
  { value: "smartrecruiters", label: "SmartRecruiters", field: "Company identifier", hint: "The name after careers.smartrecruiters.com/, such as Freshworks. Keep its capitals." },
  { value: "workable", label: "Workable", field: "Account name", hint: "The name after apply.workable.com/." },
  { value: "recruitee", label: "Recruitee", field: "Subdomain", hint: "The name before .recruitee.com: letters, digits and hyphens only." },
];
export const isBoardProvider = (provider: string): provider is BoardProvider => boardProviders.some(p => p.value === provider);
export const isBoardConfig = (config: Config): config is BoardConfig => isBoardProvider(config.provider);

const slugPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;
const hostLabel = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const pageHosts: Record<string, { provider: BoardProvider; region?: "eu" }> = {
  "boards.greenhouse.io": { provider: "greenhouse" }, "job-boards.greenhouse.io": { provider: "greenhouse" },
  "job-boards.eu.greenhouse.io": { provider: "greenhouse" }, "boards.eu.greenhouse.io": { provider: "greenhouse" },
  "jobs.lever.co": { provider: "lever" }, "jobs.eu.lever.co": { provider: "lever", region: "eu" },
  "jobs.ashbyhq.com": { provider: "ashby" },
  "jobs.smartrecruiters.com": { provider: "smartrecruiters" }, "careers.smartrecruiters.com": { provider: "smartrecruiters" },
  "apply.workable.com": { provider: "workable" },
};
// Subdomains these providers use for their own sites rather than for a company's board.
const reserved = new Set(["www", "app", "api", "apply", "blog", "careers", "docs", "help", "jobs", "resources", "status", "support"]);

function board(provider: BoardProvider, slug: string | undefined | null, region: "global" | "eu" = "global"): BoardConfig | null {
  if (!slug || !slugPattern.test(slug) || (provider === "recruitee" && !hostLabel.test(slug))) return null;
  return provider === "lever" ? { provider, slug, region } : { provider, slug };
}

/** Reads a careers URL locally. It never contacts the provider. */
export function detectBoard(value: string): BoardConfig | null {
  const text = value.trim();
  if (!text) return null;
  let url: URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : "https://" + text); }
  catch { return null; }
  if (!["https:", "http:"].includes(url.protocol)) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  const page = pageHosts[host];
  if (page) {
    if (page.provider === "greenhouse" && parts[0] === "embed") return board("greenhouse", url.searchParams.get("for"));
    if (page.provider === "workable" && parts[0] === "j") return null;
    if (page.provider === "workable" && parts[0] === "api") return board("workable", parts[1] === "v1" && parts[2] === "widget" ? parts[4] : parts[3]);
    return board(page.provider, parts[0], page.region ?? "global");
  }
  if (host === "boards-api.greenhouse.io" && parts[0] === "v1" && parts[1] === "boards") return board("greenhouse", parts[2]);
  if ((host === "api.lever.co" || host === "api.eu.lever.co") && parts[0] === "v0" && parts[1] === "postings") {
    return board("lever", parts[2], host === "api.eu.lever.co" ? "eu" : "global");
  }
  if (host === "api.ashbyhq.com" && parts[0] === "posting-api" && parts[1] === "job-board") return board("ashby", parts[2]);
  if (host === "api.smartrecruiters.com" && parts[0] === "v1" && parts[1] === "companies") return board("smartrecruiters", parts[2]);
  const sub = /^([a-z0-9-]+)\.(workable|recruitee)\.com$/.exec(host);
  if (sub && !reserved.has(sub[1]!)) return board(sub[2] as "workable" | "recruitee", sub[1]);
  return null;
}

export function boardKey(config: BoardConfig) {
  return [config.provider, config.slug.toLowerCase(), config.provider === "lever" ? config.region : ""].join(":");
}

export function boardUrl(config: BoardConfig) {
  if (config.provider === "greenhouse") return "https://job-boards.greenhouse.io/" + config.slug;
  if (config.provider === "lever") return `https://jobs${config.region === "eu" ? ".eu" : ""}.lever.co/` + config.slug;
  if (config.provider === "ashby") return "https://jobs.ashbyhq.com/" + config.slug;
  if (config.provider === "smartrecruiters") return "https://careers.smartrecruiters.com/" + config.slug;
  if (config.provider === "workable") return "https://apply.workable.com/" + config.slug + "/";
  return `https://${config.slug.toLowerCase()}.recruitee.com/`;
}

export type BulkRow =
  | { line: number; input: string; status: "new" | "configured" | "duplicate"; config: BoardConfig }
  | { line: number; input: string; status: "invalid"; config: null; message: string };

export const bulkLimit = 100;
const prefixed = /^(greenhouse|lever|lever-eu|ashby|smartrecruiters|workable|recruitee)\s*[:/]\s*(.+)$/i;
export const unsupportedUrl = "Not a Greenhouse, Lever, Ashby, SmartRecruiters, Workable or Recruitee board URL.";

/**
 * Parses one URL, provider:slug pair or bare slug per line. Bare slugs use the fallback provider.
 * Blank lines and lines starting with # are ignored.
 */
export function parseBulk(text: string, fallback: BoardProvider, region: "global" | "eu", existing: Iterable<BoardConfig> = []): BulkRow[] {
  const known = new Set([...existing].map(boardKey));
  const seen = new Set<string>();
  const rows: BulkRow[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const input = raw.trim();
    if (!input || input.startsWith("#")) return;
    const line = index + 1;
    if (rows.length >= bulkLimit) {
      rows.push({ line, input, status: "invalid", config: null, message: `Add up to ${bulkLimit} boards at a time.` });
      return;
    }
    let config: BoardConfig | null = null;
    const pair = prefixed.exec(input);
    if (pair) {
      const name = pair[1]!.toLowerCase();
      config = board(name.startsWith("lever") ? "lever" : name as BoardProvider, pair[2]!.trim(), name === "lever-eu" ? "eu" : region);
    } else if (/[./]/.test(input)) config = detectBoard(input);
    else config = board(fallback, input, region);
    if (!config) {
      const message = /[./]/.test(input) ? unsupportedUrl : "Board names use letters, numbers, hyphens and underscores.";
      rows.push({ line, input, status: "invalid", config: null, message });
      return;
    }
    const key = boardKey(config);
    rows.push({ line, input, config, status: seen.has(key) ? "duplicate" : known.has(key) ? "configured" : "new" });
    seen.add(key);
  });
  return rows;
}

export type StarterRegion = "north-america" | "europe" | "india" | "asia-pacific" | "remote";
type OpportunityType = z.infer<typeof Opportunity>;
export type Starter = { name: string; board: BoardConfig; opportunities: OpportunityType[]; regions: StarterRegion[] };

const gh = (slug: string): BoardConfig => ({ provider: "greenhouse", slug });
const lv = (slug: string): BoardConfig => ({ provider: "lever", slug, region: "global" });
const ab = (slug: string): BoardConfig => ({ provider: "ashby", slug });
const sr = (slug: string): BoardConfig => ({ provider: "smartrecruiters", slug });
const rc = (slug: string): BoardConfig => ({ provider: "recruitee", slug });
const intern: OpportunityType[] = ["internship", "co-op", "full-time"];
const fullTime: OpportunityType[] = ["full-time"];
const research: OpportunityType[] = ["research", "full-time"];

/**
 * Public boards confirmed on 2026-12-12 through each provider's documented job board API, keeping
 * only boards that returned open postings. Re-check with `npm run check:starters`.
 * "intern" boards listed internship, co-op or student roles at review.
 */
export const starters: Starter[] = [
  { name: "Stripe", board: gh("stripe"), opportunities: intern, regions: ["north-america", "europe", "asia-pacific"] },
  { name: "Robinhood", board: gh("robinhood"), opportunities: intern, regions: ["north-america"] },
  { name: "Coinbase", board: gh("coinbase"), opportunities: intern, regions: ["north-america", "remote"] },
  { name: "Databricks", board: gh("databricks"), opportunities: [...intern, "research"], regions: ["north-america", "europe", "india", "asia-pacific"] },
  { name: "Pinterest", board: gh("pinterest"), opportunities: intern, regions: ["north-america", "europe"] },
  { name: "Lyft", board: gh("lyft"), opportunities: intern, regions: ["north-america"] },
  { name: "Datadog", board: gh("datadog"), opportunities: intern, regions: ["north-america", "europe"] },
  { name: "Waymo", board: gh("waymo"), opportunities: intern, regions: ["north-america"] },
  { name: "Samsara", board: gh("samsara"), opportunities: intern, regions: ["north-america", "europe"] },
  { name: "Figma", board: gh("figma"), opportunities: intern, regions: ["north-america", "europe", "india"] },
  { name: "Cloudflare", board: gh("cloudflare"), opportunities: intern, regions: ["north-america", "europe", "asia-pacific", "remote"] },
  { name: "Airbnb", board: gh("airbnb"), opportunities: intern, regions: ["north-america", "europe", "asia-pacific"] },
  { name: "Palantir", board: lv("palantir"), opportunities: intern, regions: ["north-america", "europe", "asia-pacific"] },
  { name: "Ramp", board: ab("ramp"), opportunities: intern, regions: ["north-america"] },
  { name: "Notion", board: ab("notion"), opportunities: intern, regions: ["north-america", "europe", "asia-pacific"] },
  { name: "Celonis", board: gh("celonis"), opportunities: intern, regions: ["europe", "north-america"] },
  { name: "IMC Trading", board: gh("imc"), opportunities: intern, regions: ["europe", "north-america", "asia-pacific"] },
  { name: "Canonical", board: gh("canonical"), opportunities: intern, regions: ["remote", "europe"] },
  { name: "HelloFresh", board: gh("hellofresh"), opportunities: intern, regions: ["europe", "north-america"] },
  { name: "Deliveroo", board: gh("deliveroo"), opportunities: intern, regions: ["europe"] },
  { name: "Pigment", board: lv("pigment"), opportunities: intern, regions: ["europe", "north-america"] },
  { name: "Groww", board: gh("groww"), opportunities: intern, regions: ["india"] },
  { name: "Monzo", board: gh("monzo"), opportunities: fullTime, regions: ["europe"] },
  { name: "N26", board: gh("n26"), opportunities: fullTime, regions: ["europe"] },
  { name: "SumUp", board: gh("sumup"), opportunities: fullTime, regions: ["europe"] },
  { name: "n8n", board: ab("n8n"), opportunities: fullTime, regions: ["europe"] },
  { name: "Razorpay", board: gh("razorpaysoftwareprivatelimited"), opportunities: fullTime, regions: ["india"] },
  { name: "Meesho", board: lv("meesho"), opportunities: fullTime, regions: ["india"] },
  { name: "CRED", board: lv("cred"), opportunities: fullTime, regions: ["india"] },
  { name: "Druva", board: gh("druva"), opportunities: fullTime, regions: ["india", "north-america"] },
  { name: "Okta", board: gh("okta"), opportunities: fullTime, regions: ["india", "asia-pacific", "north-america"] },
  { name: "Nium", board: lv("nium"), opportunities: fullTime, regions: ["asia-pacific", "india"] },
  { name: "Jane Street", board: gh("janestreet"), opportunities: research, regions: ["north-america", "europe", "asia-pacific"] },
  { name: "MongoDB", board: gh("mongodb"), opportunities: intern, regions: ["north-america", "europe", "asia-pacific"] },
  { name: "GitLab", board: gh("gitlab"), opportunities: fullTime, regions: ["remote"] },
  { name: "PostHog", board: ab("posthog"), opportunities: fullTime, regions: ["remote"] },
  { name: "Supabase", board: ab("supabase"), opportunities: fullTime, regions: ["remote"] },
  { name: "Wikimedia Foundation", board: gh("wikimedia"), opportunities: fullTime, regions: ["remote"] },
  { name: "Anthropic", board: gh("anthropic"), opportunities: research, regions: ["north-america", "europe", "india"] },
  { name: "OpenAI", board: ab("openai"), opportunities: [...research, "internship"], regions: ["north-america", "europe"] },
  { name: "Cohere", board: ab("cohere"), opportunities: research, regions: ["north-america", "europe"] },
  // Added 2026-12-12: boards that listed at least three internship, co-op, new grad or student roles at review.
  { name: "Roblox", board: gh("roblox"), opportunities: intern, regions: ["north-america"] },
  { name: "Duolingo", board: gh("duolingo"), opportunities: intern, regions: ["north-america"] },
  { name: "Dropbox", board: gh("dropbox"), opportunities: intern, regions: ["north-america", "remote"] },
  { name: "Asana", board: gh("asana"), opportunities: intern, regions: ["north-america", "europe"] },
  { name: "Affirm", board: gh("affirm"), opportunities: intern, regions: ["north-america", "remote"] },
  { name: "Brex", board: gh("brex"), opportunities: intern, regions: ["north-america"] },
  { name: "Scale AI", board: gh("scaleai"), opportunities: intern, regions: ["north-america"] },
  { name: "Verkada", board: gh("verkada"), opportunities: intern, regions: ["north-america"] },
  { name: "DoorDash", board: gh("doordashusa"), opportunities: intern, regions: ["north-america"] },
  { name: "Flexport", board: gh("flexport"), opportunities: intern, regions: ["north-america", "europe", "asia-pacific"] },
  { name: "Toast", board: gh("toast"), opportunities: intern, regions: ["north-america", "europe", "india"] },
  { name: "Elastic", board: gh("elastic"), opportunities: intern, regions: ["remote", "north-america", "europe"] },
  { name: "Point72", board: gh("point72"), opportunities: intern, regions: ["north-america", "europe", "asia-pacific"] },
  { name: "Jump Trading", board: gh("jumptrading"), opportunities: intern, regions: ["north-america", "europe", "asia-pacific"] },
  { name: "DRW", board: gh("drweng"), opportunities: intern, regions: ["north-america", "europe"] },
  { name: "Sigma Computing", board: gh("sigmacomputing"), opportunities: intern, regions: ["north-america"] },
  { name: "Twitch", board: gh("twitch"), opportunities: intern, regions: ["north-america"] },
  { name: "Epic Games", board: gh("epicgames"), opportunities: intern, regions: ["north-america", "europe"] },
  { name: "Riot Games", board: gh("riotgames"), opportunities: intern, regions: ["north-america", "europe", "asia-pacific"] },
  { name: "Zoox", board: lv("zoox"), opportunities: intern, regions: ["north-america"] },
  { name: "Perplexity", board: ab("perplexity"), opportunities: intern, regions: ["north-america", "europe"] },
  { name: "Snowflake", board: ab("snowflake"), opportunities: intern, regions: ["north-america", "europe", "india"] },
  // Added 2026-12-13: boards with open roles in India, internships or machine learning at review.
  { name: "Rubrik", board: gh("rubrik"), opportunities: intern, regions: ["india", "north-america"] },
  { name: "Zscaler", board: gh("zscaler"), opportunities: intern, regions: ["india", "north-america"] },
  { name: "Glean", board: gh("gleanwork"), opportunities: intern, regions: ["india", "north-america"] },
  { name: "Together AI", board: gh("togetherai"), opportunities: [...intern, "research"], regions: ["north-america", "india"] },
  { name: "SambaNova", board: gh("sambanovasystems"), opportunities: [...intern, "research"], regions: ["north-america", "india"] },
  { name: "HackerRank", board: gh("hackerrank"), opportunities: intern, regions: ["india"] },
  { name: "Agoda", board: gh("agoda"), opportunities: intern, regions: ["asia-pacific", "india"] },
  { name: "InMobi", board: gh("inmobi"), opportunities: intern, regions: ["india"] },
  { name: "Netradyne", board: gh("netradyne"), opportunities: intern, regions: ["india", "north-america"] },
  { name: "Fivetran", board: gh("fivetran"), opportunities: intern, regions: ["india", "north-america", "europe"] },
  { name: "SingleStore", board: gh("singlestore"), opportunities: intern, regions: ["india", "north-america"] },
  { name: "WorldQuant", board: gh("worldquant"), opportunities: [...intern, "research"], regions: ["india", "north-america", "asia-pacific"] },
  { name: "Virtu Financial", board: gh("virtu"), opportunities: intern, regions: ["north-america", "europe"] },
  { name: "Sierra", board: ab("sierra"), opportunities: intern, regions: ["north-america"] },
  { name: "Harvey", board: ab("harvey"), opportunities: intern, regions: ["north-america", "europe", "india"] },
  { name: "Fireworks AI", board: ab("fireworks"), opportunities: [...intern, "research"], regions: ["north-america"] },
  { name: "Writer", board: ab("writer"), opportunities: intern, regions: ["north-america"] },
  { name: "Baseten", board: ab("baseten"), opportunities: intern, regions: ["north-america"] },
  { name: "Modal", board: ab("modal"), opportunities: intern, regions: ["north-america"] },
  { name: "Deepgram", board: ab("deepgram"), opportunities: [...intern, "research"], regions: ["north-america", "remote"] },
  // Added 2026-12-12: SmartRecruiters and Recruitee boards that returned open postings, checked against each public API.
  { name: "Freshworks", board: sr("Freshworks"), opportunities: fullTime, regions: ["india", "north-america", "europe"] },
  { name: "Swiggy", board: sr("Swiggy"), opportunities: fullTime, regions: ["india"] },
  { name: "LinkedIn", board: sr("LinkedIn3"), opportunities: fullTime, regions: ["india", "north-america", "europe", "asia-pacific"] },
  { name: "Western Digital", board: sr("WesternDigital"), opportunities: intern, regions: ["north-america", "asia-pacific", "india"] },
  { name: "Ubisoft", board: sr("Ubisoft2"), opportunities: fullTime, regions: ["europe", "north-america"] },
  { name: "Delivery Hero", board: sr("DeliveryHero"), opportunities: intern, regions: ["europe", "asia-pacific"] },
  // Hardware, chips and robotics, and more employers in India, confirmed on 2026-12-15.
  { name: "Samsung Semiconductor", board: gh("samsungsemiconductor"), opportunities: intern, regions: ["north-america"] },
  { name: "Lightmatter", board: gh("lightmatter"), opportunities: intern, regions: ["north-america"] },
  { name: "Tenstorrent", board: gh("tenstorrent"), opportunities: fullTime, regions: ["north-america", "europe", "asia-pacific", "india"] },
  { name: "Graphcore", board: gh("graphcore"), opportunities: intern, regions: ["europe", "india"] },
  { name: "Astera Labs", board: gh("asteralabs"), opportunities: intern, regions: ["north-america", "india"] },
  { name: "Etched", board: ab("etched"), opportunities: intern, regions: ["north-america"] },
  { name: "d-Matrix", board: ab("d-matrix"), opportunities: fullTime, regions: ["north-america", "india"] },
  { name: "PsiQuantum", board: gh("psiquantum"), opportunities: intern, regions: ["north-america"] },
  { name: "Astranis", board: gh("astranis"), opportunities: intern, regions: ["north-america"] },
  { name: "Lucid Motors", board: gh("lucidmotors"), opportunities: intern, regions: ["north-america"] },
  { name: "Skydio", board: ab("skydio"), opportunities: intern, regions: ["north-america"] },
  { name: "Figure", board: gh("figureai"), opportunities: intern, regions: ["north-america"] },
  { name: "Formlabs", board: gh("formlabs"), opportunities: intern, regions: ["north-america", "europe"] },
  { name: "Neuralink", board: gh("neuralink"), opportunities: intern, regions: ["north-america"] },
  { name: "Pure Storage", board: gh("purestorage"), opportunities: intern, regions: ["north-america", "india"] },
  { name: "Paytm", board: lv("paytm"), opportunities: intern, regions: ["india"] },
  { name: "Atlys", board: ab("atlys"), opportunities: intern, regions: ["india"] },
  { name: "Sarvam AI", board: ab("sarvam"), opportunities: fullTime, regions: ["india"] },
  { name: "Mindtickle", board: lv("mindtickle"), opportunities: fullTime, regions: ["india"] },
  { name: "bunq", board: rc("bunq"), opportunities: fullTime, regions: ["europe"] },
  { name: "Channable", board: rc("channable"), opportunities: fullTime, regions: ["europe"] },
  { name: "Vandebron", board: rc("vandebron"), opportunities: fullTime, regions: ["europe"] },
];

const regionCountries: Record<Exclude<StarterRegion, "remote">, string[]> = {
  "north-america": ["US", "CA", "MX", "PR"],
  europe: "AD AT BE BG CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MC MT NL NO PL PT RO SE SI SK UA RS".split(" "),
  india: ["IN"],
  "asia-pacific": "AU NZ SG JP KR HK TW MY ID PH TH VN".split(" "),
};
export const starterRegions: Array<{ value: StarterRegion; label: string }> = [
  { value: "north-america", label: "North America" }, { value: "europe", label: "Europe" }, { value: "india", label: "India" },
  { value: "asia-pacific", label: "Asia-Pacific" }, { value: "remote", label: "Remote-first" },
];

/** Regions suggested by the profile's countries and remote preference. */
export function profileRegions(countries: readonly string[], remoteOnly: boolean): StarterRegion[] {
  const regions = new Set<StarterRegion>();
  for (const code of countries) for (const [region, codes] of Object.entries(regionCountries)) if (codes.includes(code)) regions.add(region as StarterRegion);
  if (remoteOnly) regions.add("remote");
  return [...regions];
}

/** Starters for any of the chosen types and regions. An empty filter matches everything. */
export function filterStarters(types: readonly OpportunityType[], regions: readonly StarterRegion[]) {
  return starters.filter(starter => (!types.length || starter.opportunities.some(type => types.includes(type)))
    && (!regions.length || starter.regions.some(region => regions.includes(region))));
}
