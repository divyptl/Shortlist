import { afterEach, describe, expect, it, vi } from "vitest";
import { SourceConfig } from "../../contracts/types";
import { boardKey, boardUrl, bulkLimit, detectBoard, filterStarters, parseBulk, profileRegions, starters } from "./boards";

afterEach(() => vi.unstubAllGlobals());

describe("careers URL detection", () => {
  it("reads every supported page and API URL form without contacting the provider", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const cases: Array<[string, unknown]> = [
      ["https://boards.greenhouse.io/cloudflare", { provider: "greenhouse", slug: "cloudflare" }],
      ["https://job-boards.greenhouse.io/stripe/jobs/123?gh_src=x", { provider: "greenhouse", slug: "stripe" }],
      ["https://job-boards.eu.greenhouse.io/monzo", { provider: "greenhouse", slug: "monzo" }],
      ["https://boards.greenhouse.io/embed/job_board?for=figma", { provider: "greenhouse", slug: "figma" }],
      ["https://boards-api.greenhouse.io/v1/boards/airbnb/jobs", { provider: "greenhouse", slug: "airbnb" }],
      ["jobs.lever.co/palantir", { provider: "lever", slug: "palantir", region: "global" }],
      ["https://jobs.eu.lever.co/example/job-id", { provider: "lever", slug: "example", region: "eu" }],
      ["https://api.eu.lever.co/v0/postings/example?mode=json", { provider: "lever", slug: "example", region: "eu" }],
      ["https://jobs.ashbyhq.com/linear/abc", { provider: "ashby", slug: "linear" }],
      ["https://api.ashbyhq.com/posting-api/job-board/ramp", { provider: "ashby", slug: "ramp" }],
    ];
    for (const [url, expected] of cases) {
      expect(detectBoard(url), url).toEqual(expected);
      expect(SourceConfig.safeParse(expected).success).toBe(true);
    }
    expect(fetch).not.toHaveBeenCalled();
  });
  it("rejects lookalike hosts, other schemes and missing names", () => {
    for (const url of ["https://jobs.lever.co.example.com/acme", "https://jobs.lever.co/", "ftp://jobs.lever.co/acme",
      "https://boards.greenhouse.io/embed/job_board", "https://example.com/careers", "not a url", "https://jobs.ashbyhq.com/bad%20name"]) {
      expect(detectBoard(url), url).toBeNull();
    }
  });
  it("round-trips the board page URL", () => {
    for (const { board } of starters) expect(detectBoard(boardUrl(board))).toEqual(board);
  });
});

describe("bulk board entry", () => {
  it("previews URLs, prefixed names and bare names with duplicates and configured boards", () => {
    const text = [
      "https://jobs.lever.co/palantir", "", "# comment", "ashby: linear", "stripe", "Stripe",
      "lever-eu:example", "https://example.com/jobs", "bad name!",
    ].join("\n");
    const rows = parseBulk(text, "greenhouse", "global", [{ provider: "ashby", slug: "linear" }]);
    expect(rows.map(row => [row.line, row.status])).toEqual([
      [1, "new"], [4, "configured"], [5, "new"], [6, "duplicate"], [7, "new"], [8, "invalid"], [9, "invalid"],
    ]);
    expect(rows[4]!.config).toEqual({ provider: "lever", slug: "example", region: "eu" });
    expect(rows[5]).toMatchObject({ message: "Not a Greenhouse, Lever or Ashby board URL." });
  });
  it("uses the selected provider and region for bare names", () => {
    expect(parseBulk("acme", "lever", "eu")[0]!.config).toEqual({ provider: "lever", slug: "acme", region: "eu" });
  });
  it("caps one batch", () => {
    const rows = parseBulk(Array.from({ length: bulkLimit + 2 }, (_, i) => "board" + i).join("\n"), "ashby", "global");
    expect(rows.filter(row => row.status === "new")).toHaveLength(bulkLimit);
    expect(rows.at(-1)).toMatchObject({ status: "invalid" });
  });
});

describe("starter pack", () => {
  it("contains unique valid boards", () => {
    const keys = starters.map(starter => boardKey(starter.board));
    expect(new Set(keys).size).toBe(keys.length);
    for (const { board } of starters) expect(SourceConfig.safeParse(board).success).toBe(true);
  });
  it("filters by opportunity type and the profile's region", () => {
    expect(profileRegions(["IN", "DE"], true)).toEqual(["india", "europe", "remote"]);
    expect(profileRegions([], false)).toEqual([]);
    const indianInternships = filterStarters(["internship"], ["india"]);
    expect(indianInternships.map(s => s.name)).toContain("Groww");
    expect(indianInternships.every(s => s.opportunities.includes("internship") && s.regions.includes("india"))).toBe(true);
    expect(filterStarters([], [])).toHaveLength(starters.length);
  });
});
