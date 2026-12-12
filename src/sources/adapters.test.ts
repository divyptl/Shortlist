import { describe, expect, it, vi } from "vitest";
import { getAdapter, canonicalKey, scoreListing } from "./index";
import { ListingInput, Profile } from "../contracts/types";

const signal = new AbortController().signal;
const context = (fetch: typeof globalThis.fetch) => ({ fetch, signal });
const response = (data: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
async function collect(provider: "greenhouse" | "lever" | "ashby" | "remotive" | "adzuna" | "arbeitnow", config: Parameters<ReturnType<typeof getAdapter>["fetch"]>[0], fetch: typeof globalThis.fetch, credentials?: {appId:string;appKey:string}) {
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
});
