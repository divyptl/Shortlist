import { describe, expect, it, vi } from "vitest";
import { getAdapter, canonicalKey, scoreListing, MAX_RESPONSE_BYTES } from "./index";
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
    const url = new URL(String(fetch.mock.calls[0]?.[0])); expect(url.origin).toBe("https://api.adzuna.com"); expect(url.searchParams.get("app_key")).toBe("secret");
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
    const unknown = scoreListing(profile, ListingInput.parse({...base, country:null, remote:null}));
    expect(unknown.reasons).toContain("country: unknown; half credit"); expect(unknown.score).toBe(88);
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
