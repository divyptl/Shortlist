import { describe, expect, it, vi } from "vitest";
import { getAdapter, canonicalKey, scoreListing, MAX_RESPONSE_BYTES, companyFromSlug, truncated } from "./index";
import { ListingInput, Profile } from "../contracts/types";

const signal = new AbortController().signal;
const context = (fetch: typeof globalThis.fetch) => ({ fetch, signal });
const response = (data: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
async function collect(provider: Parameters<typeof getAdapter>[0], config: Parameters<ReturnType<typeof getAdapter>["fetch"]>[0], fetch: typeof globalThis.fetch, credentials?: {appId:string;appKey:string}) {
  const rows = [];
  for await (const row of getAdapter(provider).fetch(config, { ...context(fetch), credentials })) rows.push(row);
  return rows;
}

describe("provider adapters", () => {
  it("maps Greenhouse jobs using its fixed API origin", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => { expect(String(input)).toBe("https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true"); return response({ jobs: [{ id: 17, title: "Software Engineer Intern", absolute_url: "https://boards.greenhouse.io/acme/jobs/17", company: { name: "Acme" }, location: { name: "Remote", countryCode: "US" }, content: "<p>Build with React, TypeScript and AWS</p>", updated_at: "2026-01-02T00:00:00Z" }] }); });
    const [row] = await collect("greenhouse", {provider:"greenhouse",slug:"acme"}, fetch);
    expect(row).toMatchObject({externalId:"greenhouse:17", opportunity:"internship", remote:true, country:"US", requirements:["AWS","React","TypeScript"], description:"Build with React, TypeScript and AWS", postedAt:"2026-01-02T00:00:00.000Z"});
  });
  it("shortens an over-long location and skips an invalid posting instead of failing the board", async () => {
    const long = Array.from({ length: 40 }, (_, i) => "City " + i).join("; ");
    const fetch = vi.fn(async () => response({ jobs: [
      { id: 1, title: "Intern", absolute_url: "https://boards.greenhouse.io/acme/jobs/1", location: { name: long } },
      { id: 2, title: "Intern", absolute_url: "https://boards.greenhouse.io/acme/jobs/2", updated_at: "2026-01-02T00:00:00Z", pay: null, opportunity: "astronaut" },
    ] }));
    const rows = await collect("greenhouse", { provider: "greenhouse", slug: "acme" }, fetch);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.location!.length).toBe(240);
    expect(rows[0]!.location!.endsWith("…")).toBe(true);
  });
  it("maps Lever commitment and follows bounded offset pagination", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.searchParams.get("skip") === "0") return response(Array.from({length:100}, (_, id) => ({id, text:"Research Associate", hostedUrl:`https://jobs.lever.co/acme/${id}`, categories:{location:"Berlin",commitment:"Full-time"}, createdAt:1735689600000})));
      return response([{id:"last", text:"Research Associate", hostedUrl:"https://jobs.lever.co/acme/last", categories:{location:"Berlin",commitment:"Full-time"}}]);
    });
    const rows = await collect("lever", {provider:"lever",slug:"acme",region:"global"}, fetch);
    expect(rows).toHaveLength(101); expect(rows[0]).toMatchObject({externalId:"lever:0",opportunity:"full-time",location:"Berlin"});
    expect(new URL(String(fetch.mock.calls[1]?.[0])).searchParams.get("skip")).toBe("100");
  });
  it("maps Ashby jobUrl, listed status, publication date, and compensation", async () => {
    const fetch = vi.fn(async () => response({jobs:[{id:"abc",title:"Senior Product Engineer",jobUrl:"https://jobs.ashbyhq.com/acme/abc",isListed:true,publishedAt:"2026-02-03T00:00:00Z",employmentType:"Full-time",compensation:{minValue:120000,maxValue:160000,currencyCode:"USD",interval:"Yearly"}},{id:"hidden",title:"Hidden",jobUrl:"https://jobs.ashbyhq.com/acme/hidden",isListed:false}]}));
    const [row] = await collect("ashby", {provider:"ashby",slug:"acme"}, fetch);
    expect(row).toMatchObject({externalId:"ashby:abc",experience:"senior",postedAt:"2026-02-03T00:00:00.000Z",pay:{amount:140000,currency:"USD",period:"year"}});
  });
  it("maps Remotive remote status, job type, and preserved URL", async () => {
    const fetch = vi.fn(async () => response({jobs:[{id:1,title:"Part Time Designer",company_name:"Studio",candidate_required_location:"Worldwide",job_type:"part_time",url:"https://remotive.com/remote-jobs/design/1",publication_date:"2026-04-01T00:00:00Z",salary:"$30 per hour"}]}));
    const [row] = await collect("remotive", {provider:"remotive"}, fetch);
    expect(row).toMatchObject({externalId:"remotive:1",remote:true,opportunity:"part-time",url:"https://remotive.com/remote-jobs/design/1"});
  });
  it("maps Adzuna redirect, currency, date, and credentials", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => { void input; return response({results:[{id:"x",title:"Engineer",redirect_url:"https://www.adzuna.com/land/ad/x",company:{display_name:"Co"},location:{display_name:"London"},salary_min:50000,salary_max:70000,created:"2026-01-01T00:00:00Z",contract_time:"full_time"}]}); });
    const [row] = await collect("adzuna", {provider:"adzuna",country:"gb",query:"engineer"}, fetch, {appId:"id",appKey:"secret"});
    expect(row).toMatchObject({externalId:"adzuna:x",country:"GB",pay:{amount:60000,currency:"GBP",period:"year"},postedAt:"2026-01-01T00:00:00.000Z"});
    const url = new URL(String(fetch.mock.calls[0]?.[0])); expect(url.origin).toBe("https://api.adzuna.com"); expect(url.searchParams.get("app_key")).toBe("secret"); expect(url.searchParams.get("sort_by")).toBe("date");
  });
  it("reads at most three Adzuna pages per sync", async () => {
    const page = (n: number) => Array.from({ length: 50 }, (_, i) => ({ id: `${n}-${i}`, title: "Engineer", redirect_url: `https://www.adzuna.in/land/ad/${n}-${i}`, company: { display_name: "Co" } }));
    const fetch = vi.fn(async (input: RequestInfo | URL) => response({ results: page(Number(new URL(String(input)).pathname.split("/").pop())) }));
    const rows = await collect("adzuna", {provider:"adzuna",country:"in",query:"engineer"}, fetch, {appId:"id",appKey:"secret"});
    expect(fetch).toHaveBeenCalledTimes(3); expect(rows).toHaveLength(150);
  });
  it("maps Arbeitnow epoch seconds and validates next-page origin", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => String(input).includes("page=2") ? response({data:[],links:{next:null}}) : response({data:[{slug:"a",title:"Research Assistant",company_name:"Lab",url:"https://www.arbeitnow.com/jobs/a",created_at:1735689600}],links:{next:"https://www.arbeitnow.com/api/job-board-api?page=2"}}));
    const rows = await collect("arbeitnow", {provider:"arbeitnow"}, fetch);
    expect(rows[0]).toMatchObject({externalId:"arbeitnow:a",postedAt:"2025-01-01T00:00:00.000Z",opportunity:"research"}); expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("rejects pagination URLs outside the fixed host", async () => {
    const fetch = vi.fn(async () => response({data:[],links:{next:"https://evil.example/page"}}));
    await expect(collect("arbeitnow", {provider:"arbeitnow"}, fetch)).rejects.toThrow("unsafe pagination");
  });
  it("honors Retry-After and external aborts", async () => {
    const rateLimited = vi.fn(async () => response({},429,{"retry-after":"12"}));
    await expect(collect("remotive", {provider:"remotive"}, rateLimited)).rejects.toMatchObject({retryAfterMs:12000});
    const controller = new AbortController(); controller.abort();
    const fetch = vi.fn(async () => response({jobs:[]}));
    await expect((async () => { for await (const row of getAdapter("remotive").fetch({provider:"remotive"},{fetch,signal:controller.signal})) { void row; } })()).rejects.toThrow("aborted");
  });
});

describe("canonical keys and ranking", () => {
  it("drops campaign parameters but preserves requisition query IDs", () => { expect(canonicalKey({url:"https://example.com/jobs/3?utm_source=x&id=3#top"})).toBe("https://example.com/jobs/3?id=3"); });
  it("caps a known type conflict and enforces required remote status", () => {
    const profile = Profile.parse({id:"00000000-0000-4000-8000-000000000001",createdAt:"2026-01-01T00:00:00.000Z",name:"test",opportunities:["internship"],roles:["engineer"],keywords:[],locations:["Berlin"],remoteOnly:true,experience:[],companies:[],minimumPay:null,preferences:{email:null,frequency:"daily",timezone:"UTC",quietHours:null,ghostAfterDays:30,followUpDays:14}});
    const listing = ListingInput.parse({title:"Engineer",company:"Acme",opportunity:"full-time",location:"Berlin",remote:false,description:"",experience:null,pay:null,url:"https://example.com/job",postedAt:null});
    const result = scoreListing(profile, listing); expect(result.score).toBeLessThanOrEqual(49); expect(result.reasons).toContain("location or remote: no match");
  });
  it("caps outside-country listings unless the listing allows remote work", () => {
    const profile = Profile.parse({id:"00000000-0000-4000-8000-000000000002",createdAt:"2026-01-01T00:00:00.000Z",name:"India",opportunities:["full-time"],roles:["engineer"],keywords:[],locations:[],countries:["IN"],remoteOnly:false,experience:[],companies:[],minimumPay:null,preferences:{email:null,frequency:"daily",timezone:"UTC",quietHours:null,ghostAfterDays:30,followUpDays:14}});
    const base = {title:"Engineer",company:"Acme",opportunity:"full-time",location:"Austin",country:"US",description:"",experience:null,pay:null,url:"https://example.com/job",postedAt:null} as const;
    const onsite = scoreListing(profile, ListingInput.parse({...base, remote:false}));
    expect(onsite.score).toBe(49); expect(onsite.reasons).toContain("country: US outside preference; score capped at 49");
    const remote = scoreListing(profile, ListingInput.parse({...base, remote:true}));
    expect(remote.score).toBe(100); expect(remote.reasons).toContain("country: US outside preference; remote allowed");
    const unknown = scoreListing(profile, ListingInput.parse({...base, location:null, country:null, remote:null}));
    expect(unknown.reasons).toContain("country: unknown; half credit"); expect(unknown.score).toBe(88);
    const read = scoreListing(profile, ListingInput.parse({...base, country:null, remote:null}));
    expect(read.score).toBe(49); expect(read.reasons).toContain("country: United States outside preference; score capped at 49");
    const several = scoreListing(profile, ListingInput.parse({...base, location:"London; Bengaluru", country:null, remote:null}));
    expect(several.score).toBe(100);
  });
  it("keeps unrelated work below capped matches and flags work authorization", () => {
    const profile = Profile.parse({id:"00000000-0000-4000-8000-000000000003",createdAt:"2026-01-01T00:00:00.000Z",name:"HW",opportunities:["internship"],roles:["Hardware Engineer Intern"],keywords:[],locations:[],countries:["IN"],remoteOnly:false,experience:["student"],companies:[],skills:["Verilog"],minimumPay:null,preferences:{email:null,frequency:"daily",timezone:"UTC",quietHours:null,ghostAfterDays:30,followUpDays:14}});
    const job = (title: string, description = "", remote: boolean | null = null) => scoreListing(profile, ListingInput.parse({title, company:"Acme", opportunity:"internship", location:"Irvine, CA", country:"US", remote, description, experience:"student", pay:null, url:null, postedAt:null}));
    const sales = job("Intern - Sales & Marketing", "", true), hardware = job("Summer 2027 Intern - Hardware Engineering");
    expect(hardware.reasons).toContain("role: matched"); expect(hardware.score).toBe(49);
    expect(sales.score).toBe(45);
    const closed = job("Hardware Engineer Intern", "<p>Applicants must be authorized to work in the U.S.</p>", true);
    expect(closed.score).toBe(49); expect(closed.reasons).toContain("work authorization: asks for an existing right to work there; score capped at 49");
    expect(job("Hardware Engineer Intern", "<p>We sponsor visas. Will you require sponsorship?</p>", true).score).toBeGreaterThan(49);
  });
});

describe("workplace type", () => {
  it("does not read Ashby's hybrid jobs as remote", async () => {
    const job = (id: string, workplaceType: string | null) => ({ id, title: "Engineer", location: "San Mateo", jobUrl: `https://jobs.ashbyhq.com/acme/${id}`, isRemote: true, workplaceType });
    const rows = await collect("ashby", { provider: "ashby", slug: "acme" }, vi.fn(async () => response({ jobs: [job("a", "Hybrid"), job("b", "Remote"), job("c", null)] })));
    expect(rows.map(row => row.remote)).toEqual([false, true, true]);
  });
});

describe("added public sources", () => {
  it("maps Remote OK rows after the legal notice and keeps the Remote OK link", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => { expect(String(input)).toBe("https://remoteok.com/api"); return response([
      { last_updated: 1, legal: "Link back to Remote OK" },
      { id: "1093", position: "Junior Python Developer", company: "Acme", location: "Worldwide", url: "https://remoteok.com/remote-jobs/1093", date: "2026-12-10T10:00:00+00:00",
        tags: ["python", "django"], description: "<p>Work with PostgreSQL</p>", salary_min: 50000, salary_max: 70000 },
      { id: "x", company: "No title" },
    ]); });
    const rows = await collect("remoteok", { provider: "remoteok" }, fetch);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ externalId: "remoteok:1093", url: "https://remoteok.com/remote-jobs/1093", remote: true, company: "Acme",
      pay: { amount: 60000, currency: "USD", period: "year" }, postedAt: "2026-12-10T10:00:00.000Z" });
    expect(rows[0]!.requirements).toEqual(expect.arrayContaining(["Python", "Django", "PostgreSQL"]));
  });

  it("reads an internship title over the board's working hours on every board that states them", async () => {
    const title = "Software Development Intern", url = "https://example.com/1";
    const feeds: Array<[Parameters<typeof collect>[0], Parameters<typeof collect>[1], unknown]> = [
      ["adzuna", { provider: "adzuna", country: "in", query: "sde" }, { results: [{ id: 1, title, redirect_url: url, contract_time: "full_time" }] }],
      ["ashby", { provider: "ashby", slug: "acme" }, { jobs: [{ id: "1", title, jobUrl: url, employmentType: "FullTime" }] }],
      ["lever", { provider: "lever", slug: "acme", region: "global" }, [{ id: "1", text: title, hostedUrl: url, categories: { commitment: "Full-time" } }]],
      ["remotive", { provider: "remotive" }, { jobs: [{ id: 1, title, url, job_type: "full_time" }] }],
      ["remoteok", { provider: "remoteok" }, [{}, { id: "1", position: title, url, tags: ["full time"] }]],
      ["usajobs", { provider: "usajobs", query: "x", location: null }, { SearchResult: { SearchResultItems: [{ MatchedObjectId: "1", MatchedObjectDescriptor: { PositionTitle: title, PositionURI: url, PositionSchedule: [{ Name: "Full-time" }] } }] } }],
    ];
    for (const [provider, config, body] of feeds) {
      const rows = await collect(provider, config, vi.fn(async () => response(body)), { appId: "id", appKey: "key" });
      expect(rows.map(row => row.opportunity), provider).toEqual(["internship"]);
    }
  });
  it("sends the USAJOBS headers, maps federal postings and stops on the last page", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input)); const headers = new Headers(init?.headers);
      expect(url.origin + url.pathname).toBe("https://data.usajobs.gov/api/search");
      expect([url.searchParams.get("Keyword"), url.searchParams.get("LocationName"), url.searchParams.get("Page")]).toEqual(["data scientist", "Denver, Colorado", "1"]);
      expect([headers.get("user-agent"), headers.get("authorization-key")]).toEqual(["me@example.com", "key"]);
      return response({ SearchResult: { UserArea: { NumberOfPages: "1" }, SearchResultItems: [{ MatchedObjectId: "801", MatchedObjectDescriptor: {
        PositionTitle: "Data Scientist", OrganizationName: "Census Bureau", PositionLocationDisplay: "Denver, Colorado", PositionURI: "https://www.usajobs.gov/job/801",
        PublicationStartDate: "2026-12-01", PositionLocation: [{ CountryCode: "United States" }], PositionSchedule: [{ Name: "Full-time" }],
        PositionRemuneration: [{ MinimumRange: "90000", MaximumRange: "110000", RateIntervalCode: "PA" }], UserArea: { Details: { JobSummary: "Use Python and SQL." } } } }] } });
    });
    const rows = await collect("usajobs", { provider: "usajobs", query: "data scientist", location: "Denver, Colorado" }, fetch, { appId: "me@example.com", appKey: "key" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(rows[0]).toMatchObject({ externalId: "usajobs:801", company: "Census Bureau", country: "US", opportunity: "full-time",
      pay: { amount: 100000, currency: "USD", period: "year" }, requirements: ["Python", "SQL"] });
    await expect(collect("usajobs", { provider: "usajobs", query: "x", location: null }, fetch)).rejects.toThrow("USAJOBS credentials are not configured");
  });

  it("rejects responses over the byte cap before parsing them", async () => {
    const fetch = vi.fn(async () => new Response("[]", { headers: { "content-length": String(MAX_RESPONSE_BYTES + 1) } }));
    await expect(collect("remoteok", { provider: "remoteok" }, fetch)).rejects.toThrow("too large");
    const streamed = vi.fn(async () => new Response("[" + " ".repeat(MAX_RESPONSE_BYTES) + "]"));
    await expect(collect("remoteok", { provider: "remoteok" }, streamed)).rejects.toThrow("too large");
  });

  it("imports alert links from an injected mailbox and never calls fetch", async () => {
    const fetch = vi.fn();
    const readMailbox = vi.fn(async function* (mailbox: string) {
      expect(mailbox).toBe("Job alerts");
      yield { from: "jobs@linkedin.com", subject: "New jobs", receivedAt: "2026-12-11T08:00:00.000Z", text: "",
        html: '<a href="https://www.linkedin.com/comm/jobs/view/4242/?trk=eml">Data Analyst Intern</a><a href="https://www.linkedin.com/comm/jobs/view/4242/">View job</a><a href="https://evil.example/jobs/1">Phish</a>' };
    });
    const rows = [];
    for await (const row of getAdapter("email-alerts").fetch({ provider: "email-alerts", mailbox: "Job alerts" }, { fetch, signal, readMailbox })) rows.push(row);
    expect(fetch).not.toHaveBeenCalled();
    expect(rows).toEqual([expect.objectContaining({ title: "Data Analyst Intern", url: "https://www.linkedin.com/jobs/view/4242", opportunity: "internship", postedAt: "2026-12-11T08:00:00.000Z" })]);
    await expect((async () => { for await (const row of getAdapter("email-alerts").fetch({ provider: "email-alerts", mailbox: "x" }, { fetch, signal })) void row; })()).rejects.toThrow("turned off");
  });
});

describe("company boards added for India and Europe", () => {
  async function run(config: Parameters<ReturnType<typeof getAdapter>["fetch"]>[0], fetch: typeof globalThis.fetch) {
    const own = new AbortController().signal; const rows = [];
    for await (const row of getAdapter(config.provider).fetch(config, { fetch, signal: own })) rows.push(row);
    return { rows, truncated: truncated(own) };
  }
  // Shapes follow api.smartrecruiters.com/v1/companies/Freshworks/postings and its per-posting detail.
  const srPosting = (id: string, name = "Software Engineer Intern") => ({ id, name, uuid: "u-" + id, refNumber: "P1", company: { identifier: "Freshworks", name: "Freshworks" },
    releasedDate: "2026-12-11T21:24:42.340Z", location: { city: "Chennai", region: "TN", country: "in", remote: false, hybrid: true, fullLocation: "Chennai, TN, India" },
    typeOfEmployment: { id: "intern", label: "Internship" }, experienceLevel: { id: "entry_level", label: "Entry Level" }, visibility: "PUBLIC",
    ref: "https://api.smartrecruiters.com/v1/companies/Freshworks/postings/" + id });

  it("maps SmartRecruiters postings, pages by offset and adds descriptions from detail requests", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("https://api.smartrecruiters.com");
      if (url.pathname.endsWith("/postings/744000001")) return response({ id: "744000001", jobAd: { sections: {
        companyDescription: { title: "Company", text: "<p>We sell software.</p>" }, jobDescription: { title: "Job", text: "<p>Build services in Java and Kubernetes.</p>" },
        qualifications: { title: "Q", text: "<ul><li>SQL</li></ul>" }, additionalInformation: { title: "A", text: "" } } } });
      if (url.pathname.includes("/postings/")) return response({}, 500);
      const offset = Number(url.searchParams.get("offset"));
      expect(url.pathname).toBe("/v1/companies/freshworks/postings"); expect(url.searchParams.get("limit")).toBe("100");
      return response({ offset, limit: 100, totalFound: 101, content: offset === 0 ? Array.from({ length: 100 }, (_, i) => srPosting(String(744000001 + i))) : [srPosting("744000999", "Senior Data Engineer")] });
    });
    const { rows, truncated: partial } = await run({ provider: "smartrecruiters", slug: "freshworks" }, fetch);
    expect(rows).toHaveLength(101); expect(partial).toBe(false);
    expect(rows[0]).toMatchObject({ externalId: "smartrecruiters:744000001", company: "Freshworks", location: "Chennai, TN, India", country: "IN", remote: false,
      opportunity: "internship", experience: "student", url: "https://jobs.smartrecruiters.com/Freshworks/744000001", postedAt: "2026-12-11T21:24:42.340Z" });
    expect(rows[0]!.description).toBe("Build services in Java and Kubernetes. SQL");
    expect(rows[0]!.requirements).toEqual(expect.arrayContaining(["Java", "Kubernetes", "SQL"]));
    // A failed detail request stops further detail requests without failing the board.
    expect(rows[1]!.description).toBe("");
    const detailCalls = fetch.mock.calls.filter(([input]) => new URL(String(input)).pathname.includes("/postings/"));
    expect(detailCalls.length).toBeLessThanOrEqual(10);
    expect(rows[100]).toMatchObject({ title: "Senior Data Engineer", description: "" });
  });

  it("reads SmartRecruiters level ids, lets the title decide unknown ones, and prefers the curated starter name", async () => {
    const posting = (id: string, name: string, level: string) => ({ ...srPosting(id, name), company: { identifier: "Swiggy", name: "SWIGGY" },
      experienceLevel: { id: level, label: "Not Applicable" } });
    const fetch = vi.fn(async (input: RequestInfo | URL) => new URL(String(input)).pathname.includes("/postings/") ? response({}) : response({ totalFound: 4, content: [
      posting("1", "Senior Software Engineer", "not_applicable"), posting("2", "Software Engineer", "entry_level"),
      posting("3", "Engineering Manager", "director"), posting("4", "Software Engineer", "something_new")] }));
    const { rows } = await run({ provider: "smartrecruiters", slug: "Swiggy" }, fetch);
    expect(rows.map(row => [row.company, row.experience])).toEqual([["Swiggy", "senior"], ["Swiggy", "entry"], ["Swiggy", "lead"], ["Swiggy", null]]);
  });

  it("marks a SmartRecruiters sync truncated when postings remain after the page limit", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.includes("/postings/")) return response({ jobAd: { sections: {} } });
      const offset = Number(url.searchParams.get("offset"));
      return response({ offset, limit: 100, totalFound: 5059, content: Array.from({ length: 100 }, (_, i) => srPosting(String(offset + i))) });
    });
    const { rows, truncated: partial } = await run({ provider: "smartrecruiters", slug: "BoschGroup" }, fetch);
    expect(rows).toHaveLength(1000); expect(partial).toBe(true);
  });

  it("maps a Workable widget account with its company name, location and description", async () => {
    // Shape follows apply.workable.com/api/v1/widget/accounts/huggingface?details=true.
    const fetch = vi.fn(async (input: RequestInfo | URL) => { expect(String(input)).toBe("https://apply.workable.com/api/v1/widget/accounts/huggingface?details=true"); return response({
      name: "Hugging Face", description: "About us", jobs: [
        { title: "Open-Source Machine Learning Engineer - EMEA Remote", shortcode: "81B46579FE", code: "", employment_type: "Full-time", telecommuting: true, department: "Open Source",
          url: "https://apply.workable.com/j/81B46579FE", published_on: "2026-05-29", created_at: "2026-05-29", country: "France", city: "Paris", state: "Île-de-France",
          education: "", experience: "", function: "Engineering", locations: [{ country: "France", countryCode: "FR", city: "Paris", region: "Île-de-France", hidden: false }],
          description: "<p>Work on Python and PyTorch libraries.</p>" },
        { title: "No shortcode", url: "https://apply.workable.com/j/x" },
      ] }); });
    const { rows, truncated: partial } = await run({ provider: "workable", slug: "huggingface" }, fetch);
    expect(rows).toHaveLength(1); expect(partial).toBe(false);
    expect(rows[0]).toMatchObject({ externalId: "workable:81B46579FE", company: "Hugging Face", location: "Paris, Île-de-France, France", country: "FR", remote: true,
      opportunity: "full-time", url: "https://apply.workable.com/huggingface/j/81B46579FE/", postedAt: "2026-05-29T00:00:00.000Z" });
    expect(rows[0]!.requirements).toEqual(expect.arrayContaining(["Python", "PyTorch"]));
  });

  it("maps Recruitee offers from the company subdomain, including string salaries", async () => {
    // Shape follows bunq.recruitee.com/api/offers/ and channable.recruitee.com/api/offers/.
    const offer = { id: 2861327, guid: "cpbnl", slug: "finance-analyst", status: "published", title: "Finance AI & Automation Analyst", company_name: "bunq",
      careers_url: "https://careers.bunq.com/o/finance-analyst", location: "Amsterdam, Noord-Holland, Netherlands", country_code: "NL", remote: false, hybrid: true,
      employment_type_code: "fulltime_permanent", experience_code: "mid_level", published_at: "2026-12-09 10:27:30 UTC",
      description: "<p>Model rates in Python.</p>", requirements: "<ul><li>Strong SQL</li></ul>", salary: { min: "3750", max: "5250", period: "month", currency: "EUR" } };
    const fetch = vi.fn(async (input: RequestInfo | URL) => { expect(String(input)).toBe("https://bunq.recruitee.com/api/offers/"); return response({ offers: [
      offer, { ...offer, id: 2, title: "Intern", employment_type_code: "internship", salary: { min: "0", max: "0", period: "month", currency: "DKK" } },
      { ...offer, id: 3, status: "draft" },
    ] }); });
    const { rows, truncated: partial } = await run({ provider: "recruitee", slug: "Bunq" }, fetch);
    expect(rows).toHaveLength(2); expect(partial).toBe(false);
    expect(rows[0]).toMatchObject({ externalId: "recruitee:2861327", company: "bunq", country: "NL", remote: false, opportunity: "full-time", experience: "mid",
      url: "https://careers.bunq.com/o/finance-analyst", postedAt: "2026-12-09T10:27:30.000Z", pay: { amount: 4500, currency: "EUR", period: "month" } });
    expect(rows[0]!.requirements).toEqual(expect.arrayContaining(["Python", "SQL"]));
    expect(rows[1]).toMatchObject({ opportunity: "internship", pay: null });
  });

  it("maps Recruitee experience codes, reading the title for experienced and unknown codes", async () => {
    const offer = (id: number, title: string, code: string) => ({ id, title, experience_code: code, company_name: "Acme", careers_url: "https://acme.recruitee.com/o/" + id });
    const fetch = vi.fn(async () => response({ offers: [offer(1, "Head of Security", "experienced"), offer(2, "Engineering Team Lead", "something_new"),
      offer(3, "Backend Engineer", "experienced"), offer(4, "Backend Engineer", "manager"), offer(5, "Backend Engineer", "entry_level"), offer(6, "Analyst", "student_college")] }));
    const { rows } = await run({ provider: "recruitee", slug: "acme" }, fetch);
    expect(rows.map(row => row.experience)).toEqual(["lead", "lead", null, "lead", "entry", "student"]);
  });

  it("refuses a Recruitee slug that is not a hostname label", async () => {
    const fetch = vi.fn();
    await expect(run({ provider: "recruitee", slug: "acme_labs" }, fetch)).rejects.toThrow("letters, digits and hyphens");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("marks a Lever sync truncated when every page is full", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => { const skip = Number(new URL(String(input)).searchParams.get("skip"));
      return response(Array.from({ length: 100 }, (_, i) => ({ id: String(skip + i), text: "Engineer", hostedUrl: `https://jobs.lever.co/zoox/${skip + i}`, categories: {} }))); });
    const { rows, truncated: partial } = await run({ provider: "lever", slug: "zoox", region: "global" }, fetch);
    expect(rows).toHaveLength(1000); expect(partial).toBe(true); expect(rows[0]!.company).toBe("Zoox");
  });
});

describe("company names for boards that return none", () => {
  it("prettifies a slug and keeps deliberate capitals", () => {
    expect(companyFromSlug("zoox")).toBe("Zoox");
    expect(companyFromSlug("acme-labs_inc")).toBe("Acme Labs Inc");
    expect(companyFromSlug("BoschGroup")).toBe("BoschGroup");
    expect(companyFromSlug("open-AI")).toBe("open AI");
  });
  it("uses the curated starter name, then the prettified slug, when postings carry no company", async () => {
    const ashby = vi.fn(async () => response({ jobs: [{ id: "a", title: "Engineer", jobUrl: "https://jobs.ashbyhq.com/notion/a" }] }));
    expect((await collect("ashby", { provider: "ashby", slug: "notion" }, ashby))[0]!.company).toBe("Notion");
    const greenhouse = vi.fn(async () => response({ jobs: [{ id: 1, title: "Engineer", absolute_url: "https://boards.greenhouse.io/acme-robotics/jobs/1" }] }));
    expect((await collect("greenhouse", { provider: "greenhouse", slug: "acme-robotics" }, greenhouse))[0]!.company).toBe("Acme Robotics");
    const named = vi.fn(async () => response({ jobs: [{ id: 1, title: "Engineer", company_name: "Razorpay Software Private Limited", absolute_url: "https://boards.greenhouse.io/x/jobs/1" }] }));
    expect((await collect("greenhouse", { provider: "greenhouse", slug: "unlisted" }, named))[0]!.company).toBe("Razorpay Software Private Limited");
  });
});
